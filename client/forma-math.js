/* ============================================================================
 * ARTIS FORMA SETTING (SIGNATURE IMPOSITION) — PURE JS MATH ENGINE
 * Zero DOM / Illustrator dependencies. Works in Browser (CEP) and Node.js.
 * ========================================================================== */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.ArtisFormaMath = api;
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var PT_PER_INCH = 72;
  var PT_PER_MM = 72 / 25.4;
  var MAX_AI_CANVAS_PT = 16000; // Safe margin inside Illustrator's 16,383 pt limit

  function mmToPt(mm) { return (Number(mm) || 0) * PT_PER_MM; }
  function inToPt(inches) { return (Number(inches) || 0) * PT_PER_INCH; }
  function ptToMm(pt) { return (Number(pt) || 0) / PT_PER_MM; }
  function ptToIn(pt) { return (Number(pt) || 0) / PT_PER_INCH; }
  function round2(v) { return Math.round(v * 100) / 100; }

  /* --------------------------------------------------------------------------
   * 1. CIP4-STYLE REVERSE UNFOLDING ENGINE
   * ------------------------------------------------------------------------ */

  function cloneFace(f) {
    return { p: f.p, r: f.r };
  }

  function unfoldHorizontal2(grid, dir) {
    var R = grid.length;
    var C = grid[0].length;
    var out = [];
    for (var r = 0; r < R; r++) {
      var row = new Array(C * 2);
      for (var c = 0; c < C; c++) {
        var stack = grid[r][c];
        var half = stack.length / 2;
        var topHalf = stack.slice(0, half);
        var botHalf = stack.slice(half);
        var flipped = [];
        for (var i = topHalf.length - 1; i >= 0; i--) {
          flipped.push({ top: cloneFace(topHalf[i].bot), bot: cloneFace(topHalf[i].top) });
        }
        if (dir === "L") {
          row[C - 1 - c] = flipped;
          row[C + c] = botHalf;
        } else {
          row[c] = botHalf;
          row[C * 2 - 1 - c] = flipped;
        }
      }
      out.push(row);
    }
    return out;
  }

  function unfoldVertical2(grid, dir) {
    var R = grid.length;
    var C = grid[0].length;
    var out = [];
    for (var i = 0; i < R * 2; i++) out.push(new Array(C));
    for (var r = 0; r < R; r++) {
      for (var c = 0; c < C; c++) {
        var stack = grid[r][c];
        var half = stack.length / 2;
        var topHalf = stack.slice(0, half);
        var botHalf = stack.slice(half);
        var flipped = [];
        for (var k = topHalf.length - 1; k >= 0; k--) {
          flipped.push({
            top: { p: topHalf[k].bot.p, r: (topHalf[k].bot.r + 180) % 360 },
            bot: { p: topHalf[k].top.p, r: (topHalf[k].top.r + 180) % 360 }
          });
        }
        if (dir === "U") {
          out[R - 1 - r][c] = flipped;
          out[R + r][c] = botHalf;
        } else {
          out[r][c] = botHalf;
          out[R * 2 - 1 - r][c] = flipped;
        }
      }
    }
    return out;
  }

  // 3-panel accordion/zig-zag unfold along X (used for 12p 2x3 and 24p 4x3)
  function unfoldHorizontal3(grid, dir) {
    var R = grid.length;
    var C = grid[0].length; // C = 1
    var out = [];
    for (var r = 0; r < R; r++) {
      var row = new Array(C * 3);
      for (var c = 0; c < C; c++) {
        var stack = grid[r][c];
        var third = stack.length / 3;
        var p0 = stack.slice(0, third);
        var p1 = stack.slice(third, third * 2);
        var p2 = stack.slice(third * 2);

        // Accordion Z-fold:
        // Top third (p0) flips once onto outer wing; middle third (p1) stays upright;
        // bottom third (p2) unfolds to opposite wing (flipped twice -> upright, or flipped once).
        var p0Flipped = [];
        for (var i = p0.length - 1; i >= 0; i--) {
          p0Flipped.push({ top: cloneFace(p0[i].bot), bot: cloneFace(p0[i].top) });
        }
        var p2Flipped = [];
        for (var j = p2.length - 1; j >= 0; j--) {
          p2Flipped.push({ top: cloneFace(p2[j].bot), bot: cloneFace(p2[j].top) });
        }

        if (dir === "L") {
          row[0] = p0Flipped;
          row[1] = p1;
          row[2] = p2Flipped;
        } else {
          row[2] = p0Flipped;
          row[1] = p1;
          row[0] = p2Flipped;
        }
      }
      out.push(row);
    }
    return out;
  }

  function getFoldSequence(formaSize, direction, foldVariant) {
    var rtl = (direction === "rtl");
    var spineDir = rtl ? "R" : "L";
    var outerDir = rtl ? "R" : "L";
    var vDir = (foldVariant === "foot_to_foot") ? "D" : "U";

    if (formaSize === 4)  return [{ axis: "H2", dir: spineDir }];
    if (formaSize === 8)  return [{ axis: "H2", dir: spineDir }, { axis: "V2", dir: vDir }];
    if (formaSize === 12) return [{ axis: "H3", dir: spineDir }, { axis: "V2", dir: vDir }];
    if (formaSize === 16) return [{ axis: "H2", dir: spineDir }, { axis: "V2", dir: vDir }, { axis: "H2", dir: outerDir }];
    if (formaSize === 24) return [{ axis: "H3", dir: spineDir }, { axis: "V2", dir: vDir }, { axis: "V2", dir: vDir }];
    if (formaSize === 32) return [{ axis: "H2", dir: spineDir }, { axis: "V2", dir: vDir }, { axis: "H2", dir: outerDir }, { axis: "V2", dir: vDir }];
    throw new Error("Unsupported forma size: " + formaSize);
  }

  function unfoldSignature(formaSize, direction, foldVariant) {
    var leaves = [];
    for (var k = 0; k < formaSize / 2; k++) {
      leaves.push({ top: { p: 2 * k + 1, r: 0 }, bot: { p: 2 * k + 2, r: 0 } });
    }
    var grid = [[leaves]];
    var seq = getFoldSequence(formaSize, direction || "ltr", foldVariant || "head_to_head");

    for (var s = 0; s < seq.length; s++) {
      var step = seq[s];
      if (step.axis === "H2") grid = unfoldHorizontal2(grid, step.dir);
      else if (step.axis === "H3") grid = unfoldHorizontal3(grid, step.dir);
      else if (step.axis === "V2") grid = unfoldVertical2(grid, step.dir);
    }

    var R = grid.length;
    var C = grid[0].length;
    var back = [];
    var front = [];
    for (var r = 0; r < R; r++) {
      var bRow = [];
      var fRow = [];
      for (var c = 0; c < C; c++) {
        bRow.push(cloneFace(grid[r][c][0].top));
        fRow.push(cloneFace(grid[r][C - 1 - c][0].bot));
      }
      back.push(bRow);
      front.push(fRow);
    }

    if (foldVariant === "high_folio_gripper") {
      // Rotate entire sheet 180 deg so high folios sit on gripper
      var rotMatrix = function (m) {
        var outM = [];
        for (var rr = R - 1; rr >= 0; rr--) {
          var nr = [];
          for (var cc = C - 1; cc >= 0; cc--) {
            nr.push({ p: m[rr][cc].p, r: (m[rr][cc].r + 180) % 360 });
          }
          outM.push(nr);
        }
        return outM;
      };
      front = rotMatrix(front);
      back = rotMatrix(back);
    }

    return { rows: R, cols: C, front: front, back: back, seq: seq };
  }

  /* --------------------------------------------------------------------------
   * 2. SMART PAGINATION, REMAINDERS & BINDING ORDER
   * ------------------------------------------------------------------------ */

  function parsePageRangeList(rangeStr, totalSrc) {
    if (!rangeStr || !String(rangeStr).trim()) return null;
    var parts = String(rangeStr).split(",");
    var list = [];
    for (var i = 0; i < parts.length; i++) {
      var seg = parts[i].trim();
      if (!seg) continue;
      var dash = seg.indexOf("-");
      if (dash !== -1) {
        var a = Math.max(1, parseInt(seg.substring(0, dash), 10) || 1);
        var b = Math.min(totalSrc, parseInt(seg.substring(dash + 1), 10) || totalSrc);
        if (b < a) { var tmp = a; a = b; b = tmp; }
        for (var p = a; p <= b; p++) list.push(p);
      } else {
        var single = parseInt(seg, 10);
        if (!isNaN(single) && single >= 1 && single <= totalSrc) list.push(single);
      }
    }
    return list.length > 0 ? list : null;
  }

  function buildSourcePageList(opts) {
    var totalSrc = Math.max(1, parseInt(opts.totalSourcePages, 10) || 16);
    var parsedRange = parsePageRangeList(opts.pageRange, totalSrc);
    var pages = [];
    if (parsedRange) {
      pages = parsedRange;
    } else {
      var startP = Math.max(1, parseInt(opts.startPage, 10) || 1);
      var endP = Math.min(totalSrc, parseInt(opts.endPage, 10) || totalSrc);
      if (endP < startP) endP = startP;
      for (var p = startP; p <= endP; p++) pages.push(p);
    }

    if (opts.skipPages && opts.skipPages.length) {
      var skipSet = {};
      for (var i = 0; i < opts.skipPages.length; i++) {
        skipSet[parseInt(opts.skipPages[i], 10)] = true;
      }
      pages = pages.filter(function (pg) { return !skipSet[pg]; });
    }

    // Optional manual blank insertions (array of 1-based positions)
    if (opts.manualBlanks && opts.manualBlanks.length) {
      var sorted = opts.manualBlanks.slice().sort(function (a, b) { return b - a; });
      for (var b = 0; b < sorted.length; b++) {
        var idx = Math.max(0, Math.min(pages.length, parseInt(sorted[b], 10) - 1));
        pages.splice(idx, 0, null);
      }
    }
    return pages;
  }

  function planSignatures(pageCount, formaSize, binding, remainderMode) {
    if (binding === "saddle") {
      var mult = Math.max(4, formaSize);
      var padded = Math.ceil(pageCount / 4) * 4;
      if (remainderMode !== "mixed") {
        padded = Math.ceil(pageCount / mult) * mult;
      }
      var sigs = [];
      var rem = padded;
      while (rem > 0) {
        var sz = (rem >= formaSize) ? formaSize : (rem >= 8 ? 8 : 4);
        if (remainderMode !== "mixed") sz = formaSize;
        sigs.push({ size: sz, pressModeOverride: (sz < formaSize && sz <= 8) ? "workturn" : null });
        rem -= sz;
      }
      return { totalPadded: padded, signatures: sigs };
    }

    if (binding === "cutstack") {
      var csMult = formaSize;
      var csPadded = Math.ceil(pageCount / csMult) * csMult;
      var csSigs = [];
      for (var c = 0; c < csPadded / csMult; c++) {
        csSigs.push({ size: csMult, pressModeOverride: null });
      }
      return { totalPadded: csPadded, signatures: csSigs };
    }

    // Perfect binding / section sewing
    if (remainderMode === "mixed") {
      var fullCount = Math.floor(pageCount / formaSize);
      var left = pageCount - fullCount * formaSize;
      var mSigs = [];
      for (var i = 0; i < fullCount; i++) {
        mSigs.push({ size: formaSize, pressModeOverride: null });
      }
      if (left > 0) {
        var candidates = [16, 8, 4];
        while (left > 0) {
          var picked = 4;
          for (var ci = 0; ci < candidates.length; ci++) {
            if (candidates[ci] < formaSize && left >= candidates[ci]) {
              picked = candidates[ci];
              break;
            }
          }
          mSigs.push({ size: picked, pressModeOverride: (picked <= 8) ? "workturn" : null });
          left -= picked;
        }
      }
      var tot = 0;
      for (var t = 0; t < mSigs.length; t++) tot += mSigs[t].size;
      return { totalPadded: tot, signatures: mSigs };
    }

    var pTotal = Math.ceil(pageCount / formaSize) * formaSize;
    var pSigs = [];
    for (var k = 0; k < pTotal / formaSize; k++) {
      pSigs.push({ size: formaSize, pressModeOverride: null });
    }
    return { totalPadded: pTotal, signatures: pSigs };
  }

  function padPages(pages, targetCount, blankPlacement) {
    var out = pages.slice();
    var blanksNeeded = targetCount - out.length;
    if (blanksNeeded <= 0) return out;
    if (blankPlacement === "before_inside_back" && out.length >= 2) {
      var insertAt = out.length - 1;
      for (var i = 0; i < blanksNeeded; i++) {
        out.splice(insertAt, 0, null);
      }
      return out;
    }
    for (var j = 0; j < blanksNeeded; j++) out.push(null);
    return out;
  }

  /* --------------------------------------------------------------------------
   * 3. CREEP, PER-EDGE BLEED, & DYNAMIC SPINE COLLATION MARK
   * ------------------------------------------------------------------------ */

  function computeSpineCollation(slots, firstLocalPage, lastLocalPage, formaIdx, totalFormas) {
    var sFirst = null;
    var sLast = null;
    for (var i = 0; i < slots.length; i++) {
      if (slots[i].localPage === firstLocalPage) sFirst = slots[i];
      if (slots[i].localPage === lastLocalPage) sLast = slots[i];
    }
    if (!sFirst || !sLast) return null;

    // Outer spine is the vertical boundary shared by (lastPage | firstPage)
    var spineX = (sFirst.xPt < sLast.xPt) ? (sFirst.xPt + sFirst.wPt) : sFirst.xPt;
    if (Math.abs((sFirst.xPt + sFirst.wPt) - sLast.xPt) < 1) {
      spineX = sLast.xPt;
    } else if (Math.abs((sLast.xPt + sLast.wPt) - sFirst.xPt) < 1) {
      spineX = sFirst.xPt;
    } else {
      spineX = (sFirst.xPt + sLast.xPt + sFirst.wPt) / 2;
    }

    var yBot = Math.min(sFirst.yPt, sLast.yPt);
    var yTop = Math.max(sFirst.yPt + sFirst.hPt, sLast.yPt + sLast.hPt);
    var spineH = yTop - yBot;
    var usableH = Math.max(12, spineH - 24);
    var stepH = Math.max(4, Math.min(18, usableH / Math.max(1, totalFormas + 1)));
    var tickTop = yTop - 12 - (formaIdx * stepH);
    var tickBot = Math.max(yBot + 4, tickTop - stepH);

    return {
      xPt: round2(spineX),
      yStartPt: round2(yBot),
      yEndPt: round2(yTop),
      masterBarYTopPt: round2(yTop - 2),
      masterBarYBotPt: round2(yTop - 10),
      tickYTopPt: round2(tickTop),
      tickYBotPt: round2(tickBot),
      stepIndex: formaIdx + 1,
      totalFormas: totalFormas
    };
  }

  /* --------------------------------------------------------------------------
   * 4. FULL IMPOSITION PLANNER
   * ------------------------------------------------------------------------ */

  function buildCustomGrid(rows, cols) {
    var rCount = Math.max(1, parseInt(rows, 10) || 2);
    var cCount = Math.max(1, parseInt(cols, 10) || 2);
    var perSide = rCount * cCount;
    var front = [];
    var back = [];
    var fIdx = 0;
    for (var r = 0; r < rCount; r++) {
      var fRow = [];
      var bRow = [];
      for (var c = 0; c < cCount; c++) {
        fIdx++;
        fRow.push({ p: fIdx * 2 - 1, r: 0 });
        bRow.push({ p: 0, r: 0 });
      }
      front.push(fRow);
      back.push(bRow);
    }
    // Mirror Back left-to-right for exact leaf backup (1<->2, 3<->4...)
    for (var rr = 0; rr < rCount; rr++) {
      for (var cc = 0; cc < cCount; cc++) {
        var fp = front[rr][cc].p;
        back[rr][cCount - 1 - cc] = { p: fp + 1, r: 0 };
      }
    }
    return { rows: rCount, cols: cCount, size: perSide * 2, front: front, back: back };
  }

  function computeImpositionPlan(cfg) {
    var isCustomGrid = (cfg.formaType === "custom");
    var customRows = Math.max(1, parseInt(cfg.customRows, 10) || 2);
    var customCols = Math.max(1, parseInt(cfg.customCols, 10) || 2);
    var formaSize = isCustomGrid ? (customRows * customCols * 2) : (parseInt(cfg.formaSize, 10) || 16);
    var binding = cfg.binding || "perfect";
    var pressMode = cfg.pressMode || "sheetwise";
    var direction = cfg.direction || "ltr";
    var foldVariant = cfg.foldVariant || "head_to_head";
    var remainderMode = isCustomGrid ? "pad" : (cfg.remainderMode || "pad");
    var blankPlacement = cfg.blankPlacement || "end";
    var pageScaleMode = cfg.pageScaleMode || "actual"; // "actual" | "fit"
    var slotOverrides = cfg.slotOverrides || {};

    var trimWPt = mmToPt(cfg.trimWMm || 140);
    var trimHPt = mmToPt(cfg.trimHMm || 216);
    var sheetMode = (cfg.sheetMode === "auto") ? "auto" : "fixed";
    var sheetWPt = mmToPt(cfg.sheetWMm || (23 * 25.4));
    var sheetHPt = mmToPt(cfg.sheetHMm || (36 * 25.4));
    var autoCenter = (sheetMode === "auto") ? true : (cfg.autoCenter !== false);
    var outerMarginPt = mmToPt(cfg.outerMarginMm != null ? cfg.outerMarginMm : 12);
    var gripperBotPt = (sheetMode === "auto")
      ? mmToPt(cfg.gripperMm != null ? cfg.gripperMm : 14)
      : (autoCenter ? mmToPt(cfg.gripperMm != null ? cfg.gripperMm : 12) : mmToPt(cfg.marginBottomMm != null ? cfg.marginBottomMm : 12));
    var gripperTopPt = (sheetMode === "auto")
      ? ((pressMode === "worktumble") ? gripperBotPt : outerMarginPt)
      : (!autoCenter ? mmToPt(cfg.marginTopMm != null ? cfg.marginTopMm : 6) : ((pressMode === "worktumble") ? gripperBotPt : 0));
    var marginLeftPt = (sheetMode === "auto") ? outerMarginPt : (autoCenter ? 0 : mmToPt(cfg.marginLeftMm || 0));
    var marginRightPt = (sheetMode === "auto") ? outerMarginPt : (autoCenter ? 0 : mmToPt(cfg.marginRightMm || 0));

    var bleedPt = mmToPt(cfg.bleedMm != null ? cfg.bleedMm : 3);
    var spineGutterPt = mmToPt(cfg.spineGutterMm || 0);
    var grindPt = (binding === "perfect") ? mmToPt(cfg.grindMm || 0) : 0;
    var effectiveSpinePt = spineGutterPt + grindPt;
    var hasCustomColGap = (cfg.colGapMm !== undefined && cfg.colGapMm !== null && cfg.colGapMm !== "");
    var hasCustomCutGap = (cfg.cutGapMm !== undefined && cfg.cutGapMm !== null && cfg.cutGapMm !== "");
    var hasCustomRowGap = (cfg.rowGapMm !== undefined && cfg.rowGapMm !== null && cfg.rowGapMm !== "");
    var colGapPt = hasCustomColGap ? mmToPt(cfg.colGapMm) : null;
    var cutGapPt = hasCustomCutGap ? mmToPt(cfg.cutGapMm) : null;
    var rowGapPt = hasCustomRowGap ? mmToPt(cfg.rowGapMm) : null;
    var headTrimPt = mmToPt(cfg.headTrimMm != null ? cfg.headTrimMm : 6);
    var footTrimPt = mmToPt(cfg.footTrimMm != null ? cfg.footTrimMm : 6);
    var outerTrimPt = mmToPt(cfg.outerTrimMm != null ? cfg.outerTrimMm : 6);
    var gsm = Number(cfg.gsm) || 80;
    var caliperMm = Number(cfg.caliperMm) || (gsm * 0.0012);
    var bottlingDeg = Math.max(0, Math.min(0.5, Number(cfg.bottlingDeg) || 0));

    var warnings = [];
    if (formaSize === 32 && gsm >= 120) {
      warnings.push("32-Page forma on " + gsm + " GSM stock risks spine gusseting; consider 16-Page or Bottling.");
    }
    if (pressMode === "worktumble") {
      warnings.push("Work & Tumble active: double gripper enforced (top & bottom " + round2(ptToMm(gripperBotPt)) + " mm).");
    }

    var rawPages = buildSourcePageList(cfg);
    var sigPlan = planSignatures(rawPages.length, formaSize, binding, remainderMode);
    var paddedPages = padPages(rawPages, sigPlan.totalPadded, blankPlacement);
    var totalPages = paddedPages.length;

    // Creep calculation for Saddle Stitch
    var maxCreepMm = (binding === "saddle" && totalPages > 4)
      ? ((totalPages / 4) - 1) * caliperMm
      : 0;
    var maxCreepPt = mmToPt(maxCreepMm);
    var creepMode = cfg.creepMode || "shift";

    var formas = [];
    var pageCursor = 0;
    var totalFormas = sigPlan.signatures.length;

    for (var fi = 0; fi < totalFormas; fi++) {
      var sig = sigPlan.signatures[fi];
      var sSize = sig.size;
      var sPress = sig.pressModeOverride || pressMode;
      var mat = isCustomGrid ? buildCustomGrid(customRows, customCols) : unfoldSignature(sSize, direction, foldVariant);
      var R = mat.rows;
      var C = mat.cols;

      // Map local 1..sSize to actual source page numbers (or null for blank)
      var localToGlobal = {};
      if (binding === "saddle") {
        // Nested booklet pairs from outside in (4 pages per leaf pair)
        var quarterLeaves = sSize / 4;
        var outerIdx = fi * quarterLeaves;
        for (var l = 0; l < quarterLeaves; l++) {
          var frontLeaf = outerIdx + l;
          var pLow = frontLeaf * 2 + 1;
          var pHigh = totalPages - frontLeaf * 2;
          localToGlobal[l * 2 + 1] = paddedPages[pLow - 1];
          localToGlobal[l * 2 + 2] = paddedPages[pLow];
          localToGlobal[sSize - l * 2] = paddedPages[pHigh - 1];
          localToGlobal[sSize - l * 2 - 1] = paddedPages[pHigh - 2];
        }
      } else if (binding === "cutstack") {
        var step = totalPages / sSize;
        for (var cs = 0; cs < sSize; cs++) {
          var stackPos = Math.floor(cs / 2) * step * 2 + fi * 2 + (cs % 2);
          localToGlobal[cs + 1] = (stackPos < totalPages) ? paddedPages[stackPos] : null;
        }
      } else {
        for (var lp = 1; lp <= sSize; lp++) {
          localToGlobal[lp] = paddedPages[pageCursor + lp - 1];
        }
        pageCursor += sSize;
      }

      // Compute footprint of one side (R rows x C cols)
      var colGaps = [];
      for (var c = 0; c < C - 1; c++) {
        if (colGapPt !== null) {
          colGaps.push((c % 2 === 0 && effectiveSpinePt > 0) ? Math.max(colGapPt, effectiveSpinePt) : colGapPt);
        } else if (cutGapPt !== null) {
          colGaps.push((c % 2 === 0) ? effectiveSpinePt : cutGapPt);
        } else {
          colGaps.push((c % 2 === 0) ? effectiveSpinePt : (outerTrimPt * 2));
        }
      }
      var rowGaps = [];
      for (var r = 0; r < R - 1; r++) {
        if (rowGapPt !== null) {
          rowGaps.push(rowGapPt);
        } else {
          rowGaps.push((r % 2 === 0) ? (headTrimPt * 2) : (footTrimPt * 2));
        }
      }

      var isWT = (sPress === "workturn");
      var isWTumble = (sPress === "worktumble");
      var centerCutGapPt = isWT ? ((colGapPt !== null) ? colGapPt : ((cutGapPt !== null) ? cutGapPt : (outerTrimPt * 2))) : 0;
      var tumbleGapPt = (rowGapPt !== null) ? rowGapPt : (headTrimPt * 2);

      var slotWPt = trimWPt;
      var slotHPt = trimHPt;
      var formaSheetWPt = sheetWPt;
      var formaSheetHPt = sheetHPt;

      if (sheetMode === "auto") {
        var autoSideW = C * slotWPt;
        for (var acg = 0; acg < colGaps.length; acg++) autoSideW += colGaps[acg];
        var autoSideH = R * slotHPt;
        for (var arg = 0; arg < rowGaps.length; arg++) autoSideH += rowGaps[arg];
        var autoFootW = isWT ? (autoSideW * 2 + centerCutGapPt) : autoSideW;
        var autoFootH = isWTumble ? (autoSideH * 2 + tumbleGapPt) : autoSideH;
        formaSheetWPt = round2(autoFootW + marginLeftPt + marginRightPt);
        formaSheetHPt = round2(autoFootH + gripperBotPt + gripperTopPt);
      }

      var usableW = Math.max(10, formaSheetWPt - marginLeftPt - marginRightPt);
      var usableH = Math.max(10, formaSheetHPt - gripperBotPt - gripperTopPt);

      if (sheetMode !== "auto" && pageScaleMode === "fit") {
        var totalColGaps = 0;
        for (var cg0 = 0; cg0 < colGaps.length; cg0++) totalColGaps += colGaps[cg0];
        var totalRowGaps = 0;
        for (var rg0 = 0; rg0 < rowGaps.length; rg0++) totalRowGaps += rowGaps[rg0];
        var maxSideW = isWT ? ((usableW - centerCutGapPt) / 2) : usableW;
        var maxSideH = isWTumble ? ((usableH - tumbleGapPt) / 2) : usableH;
        var fitScale = Math.min(
          Math.max(0.05, (maxSideW - totalColGaps) / (C * trimWPt)),
          Math.max(0.05, (maxSideH - totalRowGaps) / (R * trimHPt))
        );
        slotWPt = trimWPt * fitScale;
        slotHPt = trimHPt * fitScale;
      }

      var sideW = C * slotWPt;
      for (var cg = 0; cg < colGaps.length; cg++) sideW += colGaps[cg];
      var sideH = R * slotHPt;
      for (var rg = 0; rg < rowGaps.length; rg++) sideH += rowGaps[rg];

      var totalFootprintW = isWT ? (sideW * 2 + centerCutGapPt) : sideW;
      var totalFootprintH = isWTumble ? (sideH * 2 + tumbleGapPt) : sideH;

      var fits = (sheetMode === "auto") ? true : ((totalFootprintW <= usableW + 0.1) && (totalFootprintH <= usableH + 0.1));

      var originX = autoCenter
        ? ((formaSheetWPt - totalFootprintW) / 2)
        : marginLeftPt;
      var originY = autoCenter
        ? (gripperBotPt + Math.max(0, (usableH - totalFootprintH) / 2))
        : gripperBotPt;

      var buildSlotsForSide = function (matrix, baseX, baseY, sideName) {
        var slots = [];
        for (var rr = 0; rr < R; rr++) {
          var yFromBottom = 0;
          for (var rb = R - 1; rb > rr; rb--) {
            yFromBottom += slotHPt + rowGaps[rb - 1];
          }
          var yPt = baseY + yFromBottom;

          for (var cc = 0; cc < C; cc++) {
            var xFromLeft = 0;
            for (var cl = 0; cl < cc; cl++) {
              xFromLeft += slotWPt + colGaps[cl];
            }
            var xPt = baseX + xFromLeft;
            var cell = matrix[rr][cc];
            var globalPage = localToGlobal[cell.p];
            var rot = cell.r;

            // Apply manual slot override if present
            var ovKey = (fi + 1) + ":" + sideName + ":" + rr + ":" + cc;
            var ov = slotOverrides[ovKey];
            var isOverridden = false;
            if (ov) {
              isOverridden = true;
              if (ov.page !== undefined) globalPage = ov.page;
              if (ov.rotation !== undefined) rot = ov.rotation;
            }

            // Creep shift toward spine
            var creepShiftPt = 0;
            if (binding === "saddle" && totalFormas > 1) {
              var depthRatio = fi / Math.max(1, totalFormas - 1);
              creepShiftPt = depthRatio * maxCreepPt;
            }
            var spineOnLeft = (cc % 2 === 1);
            var actualX = xPt + (spineOnLeft ? -creepShiftPt : creepShiftPt);

            // Per-edge local bleed (before rotation)
            var leftGutter = (cc > 0) ? colGaps[cc - 1] : outerTrimPt * 2;
            var rightGutter = (cc < C - 1) ? colGaps[cc] : outerTrimPt * 2;
            var topGutter = (rr > 0) ? rowGaps[rr - 1] : headTrimPt * 2;
            var botGutter = (rr < R - 1) ? rowGaps[rr] : Math.max(0, yPt - gripperBotPt) * 2;

            var bSpine = 0; // Always clip spine to 0 mm
            var bOuter = Math.min(bleedPt, (spineOnLeft ? rightGutter : leftGutter) / 2);
            var bHead = Math.min(bleedPt, ((rot === 180) ? botGutter : topGutter) / 2);
            var bFoot = Math.min(bleedPt, ((rot === 180) ? topGutter : botGutter) / 2);

            var bottle = 0;
            if (bottlingDeg > 0 && formaSize === 32) {
              bottle = (rr < R / 2) ? (spineOnLeft ? -bottlingDeg : bottlingDeg) : (spineOnLeft ? bottlingDeg : -bottlingDeg);
            }

            slots.push({
              formaNumber: fi + 1,
              side: sideName,
              row: rr,
              col: cc,
              localPage: cell.p,
              page: globalPage,
              rotation: rot,
              isOverridden: isOverridden,
              bottlingDeg: bottle,
              xPt: round2(actualX),
              yPt: round2(yPt),
              wPt: round2(slotWPt),
              hPt: round2(slotHPt),
              scaleRatio: round2(slotWPt / Math.max(1, trimWPt)),
              creepShiftPt: round2(creepShiftPt),
              creepMode: creepMode,
              spineEdge: spineOnLeft ? "left" : "right",
              bleedPt: {
                spine: round2(bSpine),
                outer: round2(bOuter),
                head: round2(bHead),
                foot: round2(bFoot)
              }
            });
          }
        }
        return slots;
      };

      var frontSlots = buildSlotsForSide(mat.front, originX, originY, "front");
      var backBaseX = isWT ? (originX + sideW + centerCutGapPt) : originX;
      var backBaseY = isWTumble ? (originY + sideH + tumbleGapPt) : originY;
      var backSlots = buildSlotsForSide(mat.back, backBaseX, backBaseY, "back");

      // Compute exact middle-mark coordinates (column gap midpoints, row gap midpoints, and block bounds)
      var midXMarks = [];
      var curX = originX;
      for (var mx = 0; mx < C - 1; mx++) {
        curX += slotWPt;
        midXMarks.push({ xPt: round2(curX + colGaps[mx] / 2), kind: (mx % 2 === 0 && !isCustomGrid) ? "spine" : "cut", gapPt: round2(colGaps[mx]) });
        curX += colGaps[mx];
      }
      if (isWT) {
        midXMarks.push({ xPt: round2(originX + sideW + centerCutGapPt / 2), kind: "centerCut", gapPt: round2(centerCutGapPt) });
        var curX2 = backBaseX;
        for (var mx2 = 0; mx2 < C - 1; mx2++) {
          curX2 += slotWPt;
          midXMarks.push({ xPt: round2(curX2 + colGaps[mx2] / 2), kind: (mx2 % 2 === 0 && !isCustomGrid) ? "spine" : "cut", gapPt: round2(colGaps[mx2]) });
          curX2 += colGaps[mx2];
        }
      }
      var midYMarks = [];
      var curY = originY;
      for (var my = R - 2; my >= 0; my--) {
        curY += slotHPt;
        midYMarks.push({ yPt: round2(curY + rowGaps[my] / 2), kind: "rowCut", gapPt: round2(rowGaps[my]) });
        curY += rowGaps[my];
      }
      if (isWTumble) {
        midYMarks.push({ yPt: round2(originY + sideH + tumbleGapPt / 2), kind: "centerCut", gapPt: round2(tumbleGapPt) });
        var curY2 = backBaseY;
        for (var my2 = R - 2; my2 >= 0; my2--) {
          curY2 += slotHPt;
          midYMarks.push({ yPt: round2(curY2 + rowGaps[my2] / 2), kind: "rowCut", gapPt: round2(rowGaps[my2]) });
          curY2 += rowGaps[my2];
        }
      }

      var collation = computeSpineCollation(frontSlots, 1, sSize, fi, totalFormas);

      formas.push({
        formaNumber: fi + 1,
        signatureSize: sSize,
        pressMode: sPress,
        sheetMode: sheetMode,
        rows: R,
        cols: C,
        fits: fits,
        sheetWPt: round2(formaSheetWPt),
        sheetHPt: round2(formaSheetHPt),
        gripperBotPt: round2(gripperBotPt),
        gripperTopPt: round2(gripperTopPt),
        footprintWPt: round2(totalFootprintW),
        footprintHPt: round2(totalFootprintH),
        blockBoundsPt: {
          left: round2(originX),
          bottom: round2(originY),
          right: round2(originX + totalFootprintW),
          top: round2(originY + totalFootprintH)
        },
        midXMarks: midXMarks,
        midYMarks: midYMarks,
        usableWPt: round2(usableW),
        usableHPt: round2(usableH),
        centerCutXPt: isWT ? round2(originX + sideW + centerCutGapPt / 2) : null,
        frontSlots: frontSlots,
        backSlots: backSlots,
        collationMark: collation
      });
    }

    // 2D Artboard Grid Planner (stays inside 16,383 x 16,383 pt Illustrator canvas)
    var artboards = [];
    var maxSheetWPt = 0;
    var maxSheetHPt = 0;
    for (var f = 0; f < formas.length; f++) {
      var fm = formas[f];
      if (fm.sheetWPt > maxSheetWPt) maxSheetWPt = fm.sheetWPt;
      if (fm.sheetHPt > maxSheetHPt) maxSheetHPt = fm.sheetHPt;
      if (fm.pressMode === "workturn" || fm.pressMode === "worktumble") {
        artboards.push({ formaNumber: fm.formaNumber, side: "combined", wPt: fm.sheetWPt, hPt: fm.sheetHPt });
      } else {
        artboards.push({ formaNumber: fm.formaNumber, side: "front", wPt: fm.sheetWPt, hPt: fm.sheetHPt });
        artboards.push({ formaNumber: fm.formaNumber, side: "back", wPt: fm.sheetWPt, hPt: fm.sheetHPt });
      }
    }

    var abGap = 72;
    var gridRefW = Math.max(10, maxSheetWPt || sheetWPt);
    var gridRefH = Math.max(10, maxSheetHPt || sheetHPt);
    var colsCount = Math.max(1, Math.floor((MAX_AI_CANVAS_PT + abGap) / (gridRefW + abGap)));
    var rowsPerBatch = Math.max(1, Math.floor((MAX_AI_CANVAS_PT + abGap) / (gridRefH + abGap)));
    var perBatch = colsCount * rowsPerBatch;
    var batches = [];
    for (var bIdx = 0; bIdx < artboards.length; bIdx++) {
      var batchNum = Math.floor(bIdx / perBatch);
      var localIdx = bIdx % perBatch;
      var gc = localIdx % colsCount;
      var gr = Math.floor(localIdx / colsCount);
      if (!batches[batchNum]) batches[batchNum] = [];
      var abItem = artboards[bIdx];
      batches[batchNum].push({
        formaNumber: abItem.formaNumber,
        side: abItem.side,
        xPt: round2(gc * (abItem.wPt + abGap)),
        yPt: round2(-gr * (abItem.hPt + abGap)),
        wPt: abItem.wPt,
        hPt: abItem.hPt
      });
    }

    var plateSets = 0;
    for (var ps = 0; ps < formas.length; ps++) {
      plateSets += (formas[ps].pressMode === "sheetwise") ? 2 : 1;
    }

    return {
      totalSourcePages: rawPages.length,
      totalPaddedPages: totalPages,
      totalFormas: formas.length,
      plateSets: plateSets,
      pressSheets: formas.length,
      maxCreepMm: round2(maxCreepMm),
      warnings: warnings,
      formas: formas,
      batches: batches
    };
  }

  /* --------------------------------------------------------------------------
   * 5. BOOK CTP MAKER LAYOUT ENGINE (Matches Book_CTP_MAKER.jsx 2x2 / 2x4 / 1x2)
   *    - Individual page artboards arranged as Sheet A (Forma X-A) & Sheet B (Forma X-B)
   *    - 2x2 (8p):  Landscape artboards (abW=origH, abH=origW), left col -90°, right col +90°
   *    - 2x4 (16p): Portrait artboards (abW=origW, abH=origH), top row 180°, bottom row 0°
   *    - 1x2 (4p):  Portrait artboards (abW=origW, abH=origH), upright 0°
   * ------------------------------------------------------------------------ */
  function getBookCtpGrids(layoutKey, direction) {
    var rtl = (direction === "rtl");
    var rows, cols, pagesPerForma, landscapeSlots, sheetA, sheetB;

    if (layoutKey === "2x2") {
      rows = 2; cols = 2; pagesPerForma = 8; landscapeSlots = true;
      sheetA = [
        [ { p: 8, rot: -90 }, { p: 5, rot: 90 } ],
        [ { p: 1, rot: -90 }, { p: 4, rot: 90 } ]
      ];
      sheetB = [
        [ { p: 6, rot: -90 }, { p: 7, rot: 90 } ],
        [ { p: 3, rot: -90 }, { p: 2, rot: 90 } ]
      ];
    } else if (layoutKey === "1x2") {
      rows = 1; cols = 2; pagesPerForma = 4; landscapeSlots = false;
      sheetA = [ [ { p: 4, rot: 0 }, { p: 1, rot: 0 } ] ];
      sheetB = [ [ { p: 2, rot: 0 }, { p: 3, rot: 0 } ] ];
    } else {
      // Default 2x4 (16-Page)
      rows = 2; cols = 4; pagesPerForma = 16; landscapeSlots = false;
      sheetA = [
        [ { p: 5, rot: 180 }, { p: 12, rot: 180 }, { p: 9,  rot: 180 }, { p: 8, rot: 180 } ],
        [ { p: 4, rot: 0   }, { p: 13, rot: 0   }, { p: 16, rot: 0   }, { p: 1, rot: 0   } ]
      ];
      sheetB = [
        [ { p: 7, rot: 180 }, { p: 10, rot: 180 }, { p: 11, rot: 180 }, { p: 6, rot: 180 } ],
        [ { p: 2, rot: 0   }, { p: 15, rot: 0   }, { p: 14, rot: 0   }, { p: 3, rot: 0   } ]
      ];
    }

    if (rtl) {
      var flipGrid = function (g) {
        var out = [];
        for (var r = 0; r < g.length; r++) {
          var nr = [];
          for (var c = g[r].length - 1; c >= 0; c--) {
            var cell = g[r][c];
            var rot = cell.rot;
            if (landscapeSlots && (rot === 90 || rot === -90)) rot = -rot;
            nr.push({ p: cell.p, rot: rot });
          }
          out.push(nr);
        }
        return out;
      };
      sheetA = flipGrid(sheetA);
      sheetB = flipGrid(sheetB);
    }

    return {
      layoutKey: layoutKey === "2x2" ? "2x2" : (layoutKey === "1x2" ? "1x2" : "2x4"),
      rows: rows,
      cols: cols,
      pagesPerForma: pagesPerForma,
      landscapeSlots: landscapeSlots,
      sheetA: sheetA,
      sheetB: sheetB
    };
  }

  function buildBookCtpPlan(cfg) {
    var o = cfg || {};
    var g = getBookCtpGrids(o.layout || "2x4", o.direction || "ltr");
    var origWPt = Math.max(18, mmToPt(o.trimWMm || (5.5 * 25.4)));
    var origHPt = Math.max(18, mmToPt(o.trimHMm || (8.5 * 25.4)));
    var abW = g.landscapeSlots ? origHPt : origWPt;
    var abH = g.landscapeSlots ? origWPt : origHPt;

    var spineGapPt = Math.max(0, mmToPt(o.spineGapMm || 0));
    var midGapHPt  = Math.max(0, mmToPt(o.midGapHMm || 0));
    var rowGapVPt  = Math.max(0, mmToPt(o.rowGapVMm || 0));
    var markOffsetPt = Math.max(2, mmToPt(o.markOffsetMm != null ? o.markOffsetMm : 4));
    var requestedSheetGapPt = Math.max(12, mmToPt(o.sheetGapMm != null ? o.sheetGapMm : (95 * 25.4 / 72)));

    // Prevent Sheet A right-side color boxes / marks from colliding with Sheet B left-side marks
    var colorPos = o.colorPos || "4corners";
    var hasInnerRightA = (colorPos === "4corners" || colorPos === "bottom_lr" || colorPos === "bottom_right");
    var hasInnerLeftB  = (colorPos === "4corners" || colorPos === "bottom_lr" || colorPos === "bottom_left" || colorPos === "top_left");
    var boxW = 11;
    var minSafeSheetGapPt = 18;
    if (hasInnerRightA) minSafeSheetGapPt += markOffsetPt + boxW;
    if (hasInnerLeftB)  minSafeSheetGapPt += markOffsetPt + boxW;
    if (o.outerCuts || o.topSideMid) {
      var sideExtent = (markOffsetPt + 12) * 2 + 12;
      if (sideExtent > minSafeSheetGapPt) minSafeSheetGapPt = sideExtent;
    }
    var sheetGapPt = Math.max(requestedSheetGapPt, minSafeSheetGapPt);
    var sheetGapAutoExpanded = (sheetGapPt > requestedSheetGapPt + 0.5);

    // Column gaps inside one sheet (A or B)
    var colGaps = [];
    for (var c = 0; c < g.cols - 1; c++) {
      if (g.cols === 4) {
        // c=0 (col0|col1): spine, c=1 (col1|col2): middle cut, c=2 (col2|col3): spine
        colGaps.push((c === 1) ? midGapHPt : spineGapPt);
      } else {
        // 2x2 or 1x2: single horizontal gap between col 0 & col 1
        colGaps.push(g.landscapeSlots ? midGapHPt : spineGapPt);
      }
    }
    var rowGaps = [];
    for (var r = 0; r < g.rows - 1; r++) {
      rowGaps.push(g.landscapeSlots ? Math.max(rowGapVPt, spineGapPt) : rowGapVPt);
    }

    var sheetW = g.cols * abW;
    for (var cg = 0; cg < colGaps.length; cg++) sheetW += colGaps[cg];
    var sheetH = g.rows * abH;
    for (var rg = 0; rg < rowGaps.length; rg++) sheetH += rowGaps[rg];

    var totalW = sheetW * 2 + sheetGapPt;
    // Center horizontally & vertically around (0, 0) in Illustrator Y-up coordinates
    var sheetAX = round2(-totalW * 0.5);
    var sheetBX = round2(sheetAX + sheetW + sheetGapPt);
    var topY = round2(sheetH * 0.5);

    var slotsByPage = {};
    function placeGrid(gridData, startX, sideName) {
      var list = [];
      for (var rr = 0; rr < g.rows; rr++) {
        var yOff = 0;
        for (var r0 = 0; r0 < rr; r0++) yOff += abH + rowGaps[r0];
        var yTop = round2(topY - yOff);
        for (var cc = 0; cc < g.cols; cc++) {
          var xOff = 0;
          for (var c0 = 0; c0 < cc; c0++) xOff += abW + colGaps[c0];
          var xLeft = round2(startX + xOff);
          var cell = gridData[rr][cc];
          var item = {
            slotPage: cell.p,
            rot: cell.rot,
            side: sideName,
            row: rr,
            col: cc,
            x: xLeft,
            y: yTop,
            w: round2(abW),
            h: round2(abH)
          };
          slotsByPage[cell.p] = item;
          list.push(item);
        }
      }
      return list;
    }

    var slotsA = placeGrid(g.sheetA, sheetAX, "A");
    var slotsB = placeGrid(g.sheetB, sheetBX, "B");

    var orderedSlots = [];
    for (var p = 1; p <= g.pagesPerForma; p++) {
      orderedSlots.push(slotsByPage[p]);
    }

    var totalSourcePages = Math.max(1, parseInt(o.totalSourcePages, 10) || g.pagesPerForma);
    var startPage = Math.max(1, parseInt(o.startPage, 10) || 1);
    var endPage = Math.min(totalSourcePages, parseInt(o.endPage, 10) || totalSourcePages);
    if (endPage < startPage) endPage = startPage;
    var activePageCount = endPage - startPage + 1;
    var totalFormas = Math.ceil(activePageCount / g.pagesPerForma);
    var autoStartForma = Math.floor((startPage - 1) / g.pagesPerForma) + 1;
    var startFormaNum = Math.max(1, parseInt(o.startFormaNum, 10) || autoStartForma);

    // Compute dynamic outer spine crease on Sheet A (between local page 1 and local lastPage)
    // Used for optional Stepped Spine Collation (back-step) mark!
    var s1 = slotsByPage[1];
    var sLast = slotsByPage[g.pagesPerForma];
    var spineCollation = null;
    if (s1 && sLast && s1.side === "A" && sLast.side === "A") {
      if (Math.abs(s1.y - sLast.y) < 1) {
        // Horizontal neighbors (2x4 or 1x2) -> vertical spine fold between them
        var leftS = (s1.x < sLast.x) ? s1 : sLast;
        var rightS = (s1.x < sLast.x) ? sLast : s1;
        spineCollation = {
          axis: "V",
          creaseX: round2((leftS.x + leftS.w + rightS.x) * 0.5),
          spanTopY: round2(leftS.y),
          spanBotY: round2(leftS.y - leftS.h)
        };
      } else {
        // Vertical neighbors (2x2 landscape) -> horizontal spine fold between them
        var topS = (s1.y > sLast.y) ? s1 : sLast;
        var botS = (s1.y > sLast.y) ? sLast : s1;
        spineCollation = {
          axis: "H",
          creaseY: round2(((topS.y - topS.h) + botS.y) * 0.5),
          spanLeftX: round2(topS.x),
          spanRightX: round2(topS.x + topS.w)
        };
      }
    }

    // Compute exact 2-Sheet final artboard rects (enclosing each sheet + all outer marks cleanly!)
    var hasLeftBox = (colorPos === "4corners" || colorPos === "bottom_lr" || colorPos === "bottom_left" || colorPos === "top_left");
    var hasRightBox = (colorPos === "4corners" || colorPos === "bottom_lr" || colorPos === "bottom_right");
    var sideExtra = (o.outerCuts || o.topSideMid) ? (markOffsetPt + 12) : 0;
    var padLeft = Math.max(6, hasLeftBox ? (markOffsetPt + boxW + 4) : 6, sideExtra + 4);
    var padRight = Math.max(6, hasRightBox ? (markOffsetPt + boxW + 4) : 6, sideExtra + 4);
    var padTop = Math.max(8, (o.outerCuts || o.topSideMid) ? (markOffsetPt + 18) : (markOffsetPt + 4));
    var padBot = Math.max(18, markOffsetPt + 16);

    // Guarantee Artboard A right edge NEVER touches Artboard B left edge
    var maxInnerPad = Math.max(4, (sheetGapPt - 4) * 0.5);
    var padRightA = Math.min(padRight, maxInnerPad);
    var padLeftB = Math.min(padLeft, maxInnerPad);

    var sheetAArtboard = [
      round2(sheetAX - padLeft),
      round2(topY + padTop),
      round2(sheetAX + sheetW + padRightA),
      round2(topY - sheetH - padBot)
    ];
    var sheetBArtboard = [
      round2(sheetBX - padLeftB),
      round2(topY + padTop),
      round2(sheetBX + sheetW + padRight),
      round2(topY - sheetH - padBot)
    ];

    return {
      layout: g.layoutKey,
      direction: o.direction === "rtl" ? "rtl" : "ltr",
      rows: g.rows,
      cols: g.cols,
      pagesPerForma: g.pagesPerForma,
      landscapeSlots: g.landscapeSlots,
      origWPt: round2(origWPt),
      origHPt: round2(origHPt),
      abW: round2(abW),
      abH: round2(abH),
      sheetW: round2(sheetW),
      sheetH: round2(sheetH),
      fullSheetWPt: round2(sheetAArtboard[2] - sheetAArtboard[0]),
      fullSheetHPt: round2(sheetAArtboard[1] - sheetAArtboard[3]),
      markOffsetPt: round2(markOffsetPt),
      sheetGapPt: round2(sheetGapPt),
      sheetGapAutoExpanded: sheetGapAutoExpanded,
      totalW: round2(totalW),
      colGaps: colGaps,
      rowGaps: rowGaps,
      sheetA: { x: sheetAX, y: topY, w: round2(sheetW), h: round2(sheetH), slots: slotsA, artboardRect: sheetAArtboard },
      sheetB: { x: sheetBX, y: topY, w: round2(sheetW), h: round2(sheetH), slots: slotsB, artboardRect: sheetBArtboard },
      spineCollation: spineCollation,
      orderedSlots: orderedSlots,
      totalSourcePages: totalSourcePages,
      startPage: startPage,
      endPage: endPage,
      startFormaNum: startFormaNum,
      activePageCount: activePageCount,
      totalFormas: totalFormas,
      blanksOnLastForma: totalFormas * g.pagesPerForma - activePageCount
    };
  }

  return {
    PT_PER_INCH: PT_PER_INCH,
    PT_PER_MM: PT_PER_MM,
    MAX_AI_CANVAS_PT: MAX_AI_CANVAS_PT,
    mmToPt: mmToPt,
    inToPt: inToPt,
    ptToMm: ptToMm,
    ptToIn: ptToIn,
    unfoldSignature: unfoldSignature,
    computeImpositionPlan: computeImpositionPlan,
    getBookCtpGrids: getBookCtpGrids,
    buildBookCtpPlan: buildBookCtpPlan
  };
});
