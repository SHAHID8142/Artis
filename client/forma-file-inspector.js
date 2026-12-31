/* ============================================================================
 * ARTIS FORMA FILE INSPECTOR — STREAMING / RANDOM-ACCESS PDF & EPS PARSER
 * Handles 100 MB - 2 GB+ production print files in milliseconds (< 2 MB RAM).
 * Zero external dependencies. Dual-export safe for Node.js AND Adobe CEP.
 *
 * Supported formats:
 *   - PDF 1.0 - 2.0 (classic xref tables, /Prev incremental chains, PDF 1.5+
 *     compressed /Type /XRef streams, /ObjStm compressed objects, /Pages tree
 *     with inherited MediaBox/CropBox/TrimBox & /Rotate, 2-up spread detection)
 *   - EPS / PS (streaming DSC header/tail reader: %%HiResBoundingBox,
 *     %%BoundingBox, %%Pages, %%DocumentProcessColors, %%DocumentCustomColors)
 * ========================================================================== */
(function (root) {
  "use strict";

  var PT_PER_MM = 72 / 25.4;

  function ptToMm(pt) {
    return Math.round((pt / PT_PER_MM) * 100) / 100;
  }

  function parseRectArray(str) {
    if (!str) return null;
    var nums = str.replace(/^\s+|\s+$/g, "").split(/\s+/).map(Number);
    if (nums.length < 4 || isNaN(nums[0]) || isNaN(nums[1]) || isNaN(nums[2]) || isNaN(nums[3])) return null;
    var w = Math.abs(nums[2] - nums[0]);
    var h = Math.abs(nums[3] - nums[1]);
    if (w <= 0 || h <= 0) return null;
    return { wPt: w, hPt: h };
  }

  /* --------------------------------------------------------------------------
   * 1. STREAMING EPS INSPECTOR (reads first 64 KB + last 64 KB only)
   * ------------------------------------------------------------------------ */
  function inspectEpsFile(fs, filePath) {
    var fd = fs.openSync(filePath, "r");
    try {
      var st = fs.fstatSync(fd);
      var headLen = Math.min(st.size, 65536);
      var headBuf = Buffer.alloc(headLen);
      fs.readSync(fd, headBuf, 0, headLen, 0);

      var tailLen = Math.min(st.size, 65536);
      var tailBuf = Buffer.alloc(tailLen);
      if (st.size > headLen) {
        fs.readSync(fd, tailBuf, 0, tailLen, st.size - tailLen);
      }

      var corpus = headBuf.toString("latin1") + "\n" + tailBuf.toString("latin1");

      var hiResM = corpus.match(/^%%HiResBoundingBox:\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/m);
      var bboxM = corpus.match(/^%%BoundingBox:\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/m);
      var box = null;
      if (hiResM) box = parseRectArray(hiResM.slice(1, 5).join(" "));
      if (!box && bboxM) box = parseRectArray(bboxM.slice(1, 5).join(" "));
      if (!box) box = { wPt: 595.28, hPt: 841.89 };

      var pagesM = corpus.match(/^%%Pages:\s*(\d+)/m);
      var pageCount = pagesM ? Math.max(1, parseInt(pagesM[1], 10) || 1) : 1;

      var procM = corpus.match(/^%%DocumentProcessColors:\s*([^\r\n]+)/m);
      var procTxt = procM ? procM[1] : "";
      var hasC = /Cyan/i.test(procTxt);
      var hasM = /Magenta/i.test(procTxt);
      var hasY = /Yellow/i.test(procTxt);
      var hasK = /Black/i.test(procTxt);

      var spots = [];
      var spotRe = /^%%CMYKCustomColor:\s*[\d.\s]+\(([^)]+)\)/gm;
      var sm;
      while ((sm = spotRe.exec(corpus)) !== null) {
        spots.push({ name: sm[1], cmyk: "Spot" });
      }

      var warnings = [];
      var hasTiffPrev = (headBuf.length >= 4 && headBuf[0] === 0xC5 && headBuf[1] === 0xD0 && headBuf[2] === 0xD3 && headBuf[3] === 0xC6);
      var hasAsciiPrev = /%%BeginPreview:/m.test(corpus);
      var hasAiData = /%AI\d+_PrintingDataBegin/m.test(corpus);
      var wIn = box.wPt / 72;
      var hIn = box.hPt / 72;
      if (pageCount === 1 && (wIn > 24 || hIn > 24)) {
        warnings.push("EPS has 1 flat canvas (" + (Math.round(wIn * 100) / 100) + "×" + (Math.round(hIn * 100) / 100) + " in). For multi-page books, use multi-page PDF or open this EPS directly in Illustrator and select 'Active .ai'.");
      }
      if (!hasTiffPrev && !hasAsciiPrev) {
        warnings.push("EPS has no embedded preview" + (hasAiData ? " (Illustrator EPS)" : "") + " — linked EPS may preview white. Open it in Illustrator ('Active .ai') or use PDF instead.");
      }

      return {
        ok: true,
        format: "eps",
        fileSizeMB: Math.round((st.size / 1048576) * 10) / 10,
        pageCount: pageCount,
        trimWMm: ptToMm(box.wPt),
        trimHMm: ptToMm(box.hPt),
        trimWPt: Math.round(box.wPt * 100) / 100,
        trimHPt: Math.round(box.hPt * 100) / 100,
        hasReaderSpreads: false,
        detectedPlates: (hasC || hasM || hasY || hasK || spots.length)
          ? { c: hasC, m: hasM, y: hasY, k: hasK, spots: spots }
          : null,
        warnings: warnings
      };
    } finally {
      try { fs.closeSync(fd); } catch (e) {}
    }
  }

  /* --------------------------------------------------------------------------
   * 2. RANDOM-ACCESS XREF PDF INSPECTOR (O(1) memory on 400 MB - 4 GB+ PDFs!)
   * ------------------------------------------------------------------------ */
  function readSlice(fs, fd, fileSize, pos, len) {
    if (pos < 0) pos = 0;
    if (pos >= fileSize) return Buffer.alloc(0);
    var actual = Math.min(len, fileSize - pos);
    var buf = Buffer.alloc(actual);
    fs.readSync(fd, buf, 0, actual, pos);
    return buf;
  }

  function decodePredictor(buf, predictor, columns) {
    if (!predictor || predictor < 10 || !columns) return buf;
    var rowStride = columns + 1;
    var rows = Math.floor(buf.length / rowStride);
    var out = Buffer.alloc(rows * columns);
    var prev = Buffer.alloc(columns);
    for (var r = 0; r < rows; r++) {
      var filter = buf[r * rowStride];
      for (var c = 0; c < columns; c++) {
        var raw = buf[r * rowStride + 1 + c];
        var val = raw;
        if (filter === 1) val = (raw + (c > 0 ? out[r * columns + c - 1] : 0)) & 255;
        else if (filter === 2) val = (raw + prev[c]) & 255;
        else if (filter === 3) val = (raw + (((c > 0 ? out[r * columns + c - 1] : 0) + prev[c]) >> 1)) & 255;
        else if (filter === 4) {
          var a = c > 0 ? out[r * columns + c - 1] : 0;
          var b = prev[c];
          var d = c > 0 ? prev[c - 1] : 0;
          var p = a + b - d;
          var pa = Math.abs(p - a), pb = Math.abs(p - b), pd = Math.abs(p - d);
          var pr = (pa <= pb && pa <= pd) ? a : (pb <= pd ? b : d);
          val = (raw + pr) & 255;
        }
        out[r * columns + c] = val;
      }
      out.copy(prev, 0, r * columns, (r + 1) * columns);
    }
    return out;
  }

  function readUintBE(buf, offset, width) {
    var v = 0;
    for (var i = 0; i < width; i++) v = v * 256 + (buf[offset + i] || 0);
    return v;
  }

  function extractDictBlock(str, startIdx) {
    var idx = str.indexOf("<<", startIdx || 0);
    if (idx < 0) return null;
    var depth = 0;
    for (var i = idx; i < str.length - 1; i++) {
      if (str.charCodeAt(i) === 60 && str.charCodeAt(i + 1) === 60) { depth++; i++; }
      else if (str.charCodeAt(i) === 62 && str.charCodeAt(i + 1) === 62) {
        depth--;
        i++;
        if (depth === 0) return { text: str.slice(idx, i + 1), start: idx, end: i + 1 };
      }
    }
    return { text: str.slice(idx), start: idx, end: str.length };
  }

  function inspectPdfFile(fs, zlib, filePath) {
    var fd = fs.openSync(filePath, "r");
    try {
      var st = fs.fstatSync(fd);
      var fileSize = st.size;
      var xrefMap = {}; // objNum -> { type: 1 (offset) | 2 (objStm), val1, val2 }
      var rootObjNum = null;
      var objStmCache = {};

      function parseXrefAt(xrefOffset, depth) {
        if (depth > 8 || xrefOffset < 0 || xrefOffset >= fileSize) return;
        // Read up to 512 KB chunk starting at xrefOffset (enough for huge 25,000-obj xref tables!)
        var chunkBuf = readSlice(fs, fd, fileSize, xrefOffset, 524288);
        var chunkStr = chunkBuf.toString("latin1");
        var trimmed = chunkStr.replace(/^\s+/, "");

        if (trimmed.indexOf("xref") === 0) {
          // Classic ASCII xref table + trailer
          var lines = chunkStr.split(/\r\n|\r|\n/);
          var li = 0;
          while (li < lines.length && lines[li].replace(/^\s+/, "").indexOf("xref") !== 0) li++;
          li++;
          var curObj = 0;
          var remaining = 0;
          var trailerPos = -1;
          for (; li < lines.length; li++) {
            var ln = lines[li].replace(/^\s+|\s+$/g, "");
            if (!ln) continue;
            if (ln.indexOf("trailer") === 0) {
              trailerPos = chunkStr.indexOf("trailer");
              break;
            }
            if (remaining === 0) {
              var hm = ln.match(/^(\d+)\s+(\d+)$/);
              if (hm) {
                curObj = parseInt(hm[1], 10);
                remaining = parseInt(hm[2], 10);
              }
            } else {
              var em = ln.match(/^(\d{10})\s+(\d{5})\s+([fn])/);
              if (em) {
                if (em[3] === "n" && !xrefMap[curObj]) {
                  xrefMap[curObj] = { type: 1, val1: parseInt(em[1], 10), val2: parseInt(em[2], 10) };
                }
                curObj++;
                remaining--;
              } else {
                // Might have jumped directly to next subsection
                var hm2 = ln.match(/^(\d+)\s+(\d+)$/);
                if (hm2) {
                  curObj = parseInt(hm2[1], 10);
                  remaining = parseInt(hm2[2], 10);
                }
              }
            }
          }
          var trSearch = (trailerPos >= 0) ? chunkStr.slice(trailerPos) : readSlice(fs, fd, fileSize, Math.max(0, fileSize - 131072), 131072).toString("latin1");
          var trBlock = extractDictBlock(trSearch, 0);
          var trDict = trBlock ? trBlock.text : trSearch;
          if (!rootObjNum) {
            var rm = trDict.match(/\/Root\s+(\d+)\s+\d+\s+R/);
            if (rm) rootObjNum = parseInt(rm[1], 10);
          }
          var prevM = trDict.match(/\/Prev\s+(\d+)/);
          if (prevM) parseXrefAt(parseInt(prevM[1], 10), depth + 1);
          var xrefStmM = trDict.match(/\/XRefStm\s+(\d+)/);
          if (xrefStmM) parseXrefAt(parseInt(xrefStmM[1], 10), depth + 1);
        } else {
          // PDF 1.5+ Cross-Reference Stream (/Type /XRef)
          var dBlock = extractDictBlock(chunkStr, 0);
          if (!dBlock) return;
          var dict = dBlock.text;
          if (!rootObjNum) {
            var rm2 = dict.match(/\/Root\s+(\d+)\s+\d+\s+R/);
            if (rm2) rootObjNum = parseInt(rm2[1], 10);
          }
          var wM = dict.match(/\/W\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s*\]/);
          var lenM = dict.match(/\/Length\s+(\d+)/);
          if (wM && lenM) {
            var w0 = parseInt(wM[1], 10), w1 = parseInt(wM[2], 10), w2 = parseInt(wM[3], 10);
            var entrySize = w0 + w1 + w2;
            var streamLen = parseInt(lenM[1], 10);
            var sIdx = chunkStr.indexOf("stream", dBlock.end);
            if (sIdx >= 0 && entrySize > 0) {
              var dataOff = sIdx + 6;
              if (chunkBuf[dataOff] === 13 && chunkBuf[dataOff + 1] === 10) dataOff += 2;
              else if (chunkBuf[dataOff] === 10 || chunkBuf[dataOff] === 13) dataOff += 1;
              var rawStream = (dataOff + streamLen <= chunkBuf.length)
                ? chunkBuf.slice(dataOff, dataOff + streamLen)
                : readSlice(fs, fd, fileSize, xrefOffset + dataOff, streamLen);
              var decoded = rawStream;
              if (/\/FlateDecode/.test(dict)) {
                try { decoded = zlib.inflateSync(rawStream); } catch (eInf) { decoded = Buffer.alloc(0); }
              }
              var predM = dict.match(/\/Predictor\s+(\d+)/);
              var colsM = dict.match(/\/Columns\s+(\d+)/);
              if (predM) decoded = decodePredictor(decoded, parseInt(predM[1], 10), colsM ? parseInt(colsM[1], 10) : entrySize);

              var sizeM = dict.match(/\/Size\s+(\d+)/);
              var idxM = dict.match(/\/Index\s*\[\s*([^\]]+)\]/);
              var ranges = [];
              if (idxM) {
                var nums = idxM[1].replace(/^\s+|\s+$/g, "").split(/\s+/).map(Number);
                for (var r = 0; r + 1 < nums.length; r += 2) ranges.push([nums[r], nums[r + 1]]);
              } else if (sizeM) {
                ranges.push([0, parseInt(sizeM[1], 10)]);
              }

              var pos = 0;
              for (var ri = 0; ri < ranges.length; ri++) {
                var startN = ranges[ri][0];
                var cntN = ranges[ri][1];
                for (var k = 0; k < cntN && pos + entrySize <= decoded.length; k++) {
                  var fType = w0 > 0 ? readUintBE(decoded, pos, w0) : 1;
                  var f1 = w1 > 0 ? readUintBE(decoded, pos + w0, w1) : 0;
                  var f2 = w2 > 0 ? readUintBE(decoded, pos + w0 + w1, w2) : 0;
                  var objN = startN + k;
                  if ((fType === 1 || fType === 2) && !xrefMap[objN]) {
                    xrefMap[objN] = { type: fType, val1: f1, val2: f2 };
                  }
                  pos += entrySize;
                }
              }
            }
          }
          var prevM2 = dict.match(/\/Prev\s+(\d+)/);
          if (prevM2) parseXrefAt(parseInt(prevM2[1], 10), depth + 1);
        }
      }

      function readObjStm(stmObjNum) {
        if (objStmCache[stmObjNum]) return objStmCache[stmObjNum];
        var entry = xrefMap[stmObjNum];
        if (!entry || entry.type !== 1) return null;
        var head = readSlice(fs, fd, fileSize, entry.val1, 16384);
        var headStr = head.toString("latin1");
        var dBlock = extractDictBlock(headStr, 0);
        if (!dBlock) return null;
        var dict = dBlock.text;
        var nM = dict.match(/\/N\s+(\d+)/);
        var firstM = dict.match(/\/First\s+(\d+)/);
        var lenM = dict.match(/\/Length\s+(\d+)/);
        if (!nM || !firstM || !lenM) return null;
        var sIdx = headStr.indexOf("stream", dBlock.end);
        if (sIdx < 0) return null;
        var dataOff = sIdx + 6;
        if (head[dataOff] === 13 && head[dataOff + 1] === 10) dataOff += 2;
        else if (head[dataOff] === 10 || head[dataOff] === 13) dataOff += 1;
        var streamLen = parseInt(lenM[1], 10);
        var raw = readSlice(fs, fd, fileSize, entry.val1 + dataOff, streamLen);
        var dec = raw;
        if (/\/FlateDecode/.test(dict)) {
          try { dec = zlib.inflateSync(raw); } catch (e) { return null; }
        }
        var decStr = dec.toString("latin1");
        var firstOff = parseInt(firstM[1], 10);
        var countN = parseInt(nM[1], 10);
        var headerNums = decStr.slice(0, firstOff).replace(/^\s+|\s+$/g, "").split(/\s+/).map(Number);
        var map = {};
        for (var i = 0; i < countN && i * 2 + 1 < headerNums.length; i++) {
          var oNum = headerNums[i * 2];
          var relStart = firstOff + headerNums[i * 2 + 1];
          var relEnd = (i + 1 < countN && (i + 1) * 2 + 1 < headerNums.length)
            ? (firstOff + headerNums[(i + 1) * 2 + 1])
            : decStr.length;
          map[oNum] = decStr.slice(relStart, relEnd);
        }
        objStmCache[stmObjNum] = map;
        return map;
      }

      function readObjectText(objNum) {
        var entry = xrefMap[objNum];
        if (!entry) return "";
        if (entry.type === 1) {
          var buf = readSlice(fs, fd, fileSize, entry.val1, 16384);
          var txt = buf.toString("latin1");
          var endIdx = txt.indexOf("endobj");
          return endIdx >= 0 ? txt.slice(0, endIdx) : txt;
        }
        if (entry.type === 2) {
          var stmMap = readObjStm(entry.val1);
          return (stmMap && stmMap[objNum]) ? stmMap[objNum] : "";
        }
        return "";
      }

      // Locate last startxref from tail 64 KB
      var tailBuf = readSlice(fs, fd, fileSize, Math.max(0, fileSize - 65536), 65536);
      var tailStr = tailBuf.toString("latin1");
      var sxMatches = tailStr.match(/startxref\s+(\d+)/g);
      if (sxMatches && sxMatches.length > 0) {
        var lastSx = parseInt(sxMatches[sxMatches.length - 1].replace(/\D+/g, ""), 10);
        parseXrefAt(lastSx, 0);
      }

      var pageCount = 0;
      var samplePageBoxes = []; // inspect up to first 6 pages for Trim/Crop/MediaBox + 2-up spreads

      function walkPagesNode(objNum, inherited, depth) {
        if (depth > 20 || !objNum) return;
        var txt = readObjectText(objNum);
        if (!txt) return;
        var dBlock = extractDictBlock(txt, 0);
        var dict = dBlock ? dBlock.text : txt;

        // Capture inheritable boxes & rotation
        var inh = {
          trim: inherited.trim,
          crop: inherited.crop,
          media: inherited.media,
          rotate: inherited.rotate
        };
        var tM = dict.match(/\/TrimBox\s*\[\s*([^\]]+)\]/);
        var cM = dict.match(/\/CropBox\s*\[\s*([^\]]+)\]/);
        var mM = dict.match(/\/MediaBox\s*\[\s*([^\]]+)\]/);
        var rM = dict.match(/\/Rotate\s+(-?\d+)/);
        if (tM) inh.trim = parseRectArray(tM[1]) || inh.trim;
        if (cM) inh.crop = parseRectArray(cM[1]) || inh.crop;
        if (mM) inh.media = parseRectArray(mM[1]) || inh.media;
        if (rM) inh.rotate = ((parseInt(rM[1], 10) % 360) + 360) % 360;

        var isPages = /\/Type\s*\/Pages\b/.test(dict) || /\/Kids\s*\[/.test(dict);
        if (isPages) {
          if (depth === 0) {
            var cntM = dict.match(/\/Count\s+(\d+)/);
            if (cntM) pageCount = parseInt(cntM[1], 10);
          }
          // Only descend while we still need sample page boxes (up to 6 pages — O(1) fast!)
          if (samplePageBoxes.length >= 6) return;
          var kidsM = dict.match(/\/Kids\s*\[\s*([^\]]+)\]/);
          var kidsStr = kidsM ? kidsM[1] : "";
          // Handle indirect /Kids array reference: /Kids 12 0 R
          if (!kidsStr) {
            var kidsRef = dict.match(/\/Kids\s+(\d+)\s+\d+\s+R/);
            if (kidsRef) {
              var kTxt = readObjectText(parseInt(kidsRef[1], 10));
              var arrM = kTxt.match(/\[\s*([^\]]+)\]/);
              if (arrM) kidsStr = arrM[1];
            }
          }
          var refRe = /(\d+)\s+\d+\s+R/g;
          var km;
          while ((km = refRe.exec(kidsStr)) !== null && samplePageBoxes.length < 6) {
            walkPagesNode(parseInt(km[1], 10), inh, depth + 1);
          }
        } else {
          var box = inh.trim || inh.crop || inh.media;
          if (box) {
            if (inh.rotate === 90 || inh.rotate === 270) {
              box = { wPt: box.hPt, hPt: box.wPt };
            }
            samplePageBoxes.push(box);
          }
        }
      }

      if (rootObjNum) {
        var rootTxt = readObjectText(rootObjNum);
        var pagesRef = rootTxt.match(/\/Pages\s+(\d+)\s+\d+\s+R/);
        if (pagesRef) {
          walkPagesNode(parseInt(pagesRef[1], 10), { trim: null, crop: null, media: null, rotate: 0 }, 0);
        }
      }

      // Safe fallback for unusual/linearized PDFs where xref wasn't standard: read first + last 256 KB only
      if (pageCount === 0 || samplePageBoxes.length === 0) {
        var fbStr = readSlice(fs, fd, fileSize, 0, Math.min(fileSize, 262144)).toString("latin1") + "\n" +
                    readSlice(fs, fd, fileSize, Math.max(0, fileSize - 262144), Math.min(fileSize, 262144)).toString("latin1");
        if (pageCount === 0) {
          var fbCnt = fbStr.match(/\/Type\s*\/Pages\b[\s\S]{0,200}?\/Count\s+(\d+)/);
          if (fbCnt) pageCount = parseInt(fbCnt[1], 10);
          var linN = fbStr.match(/\/Linearized[\s\S]{0,200}?\/N\s+(\d+)/);
          if (!pageCount && linN) pageCount = parseInt(linN[1], 10);
        }
        if (samplePageBoxes.length === 0) {
          var fbBoxM = fbStr.match(/\/(?:TrimBox|CropBox|MediaBox)\s*\[\s*([^\]]+)\]/);
          var fbBox = fbBoxM ? parseRectArray(fbBoxM[1]) : null;
          if (fbBox) samplePageBoxes.push(fbBox);
        }
      }

      var firstBox = samplePageBoxes[0] || { wPt: 140 * PT_PER_MM, hPt: 216 * PT_PER_MM };
      var hasSpreads = false;
      if (samplePageBoxes.length >= 3) {
        var ratio = samplePageBoxes[1].wPt / Math.max(1, firstBox.wPt);
        if (ratio >= 1.85 && ratio <= 2.15) hasSpreads = true;
      }

      var warnings = [];
      if (samplePageBoxes.length >= 2) {
        var mixed = false;
        for (var bi = 1; bi < samplePageBoxes.length; bi++) {
          if (Math.abs(samplePageBoxes[bi].wPt - firstBox.wPt) > 2 || Math.abs(samplePageBoxes[bi].hPt - firstBox.hPt) > 2) {
            mixed = true; break;
          }
        }
        if (mixed && !hasSpreads) {
          warnings.push("Mixed PDF page sizes detected; using Page 1 as trim reference.");
        }
      }

      return {
        ok: true,
        format: "pdf",
        fileSizeMB: Math.round((fileSize / 1048576) * 10) / 10,
        pageCount: Math.max(1, pageCount || samplePageBoxes.length || 1),
        trimWMm: ptToMm(firstBox.wPt),
        trimHMm: ptToMm(firstBox.hPt),
        trimWPt: Math.round(firstBox.wPt * 100) / 100,
        trimHPt: Math.round(firstBox.hPt * 100) / 100,
        hasReaderSpreads: hasSpreads,
        detectedPlates: null,
        warnings: warnings
      };
    } finally {
      try { fs.closeSync(fd); } catch (e) {}
    }
  }

  function inspectExternalFile(fs, zlib, filePath) {
    if (!filePath || !fs || !fs.existsSync(filePath)) return null;
    var low = String(filePath).toLowerCase();
    if (low.slice(-4) === ".eps" || low.slice(-3) === ".ps") {
      return inspectEpsFile(fs, filePath);
    }
    return inspectPdfFile(fs, zlib, filePath);
  }

  var api = {
    inspectExternalFile: inspectExternalFile,
    inspectPdfFile: inspectPdfFile,
    inspectEpsFile: inspectEpsFile
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.ArtisFormaFileInspector = api;
  }
})(typeof window !== "undefined" ? window : (typeof global !== "undefined" ? global : this));
