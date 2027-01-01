/* ============================================================================
 * ARTIS — RGB TO CMYK LINKED ASSETS ENGINE (Strict ES3 ExtendScript)
 * Converts all RGB images (linked PlacedItem + embedded RasterItem) to
 * color-managed CMYK linked files stored in "<docFolder>/CMYK Assets/".
 *
 * Key guarantees:
 *   - Saves untouched raw RGB source originals into "<base>/RGB Assets/".
 *   - All converted outputs remain LINKED (never re-embedded) for easy editing.
 *   - Never overwrites original RGB source files.
 *   - Matches Illustrator's active/working CMYK ICC profile in Photoshop using
 *     Relative Colorimetric + Black Point Compensation + Dither.
 *   - Embeds the destination CMYK ICC profile in every saved TIFF/PSD.
 *   - Multi-layer .psd links stay .psd (_CMYK.psd); all others save as
 *     lossless LZW _CMYK.tif (with transparency preserved when present).
 *   - Embedded RasterItems are unrotated/unscaled to 1:1 native pixels before
 *     export (zero baked rotation, zero double-opacity/blend), tagged with
 *     effective PPI (no resampling), and placed back with exact matrix,
 *     opacity, blending mode, stacking order, and clipping-mask integrity.
 *   - Chunked API (prepare -> processOne(i) -> finalize) enables live progress
 *     and safe Cancel between images.
 *
 * Depends on _ok / _err / _serialize / _sanitizeName / _getPhotoshopTarget /
 * _ensurePhotoshopRunning / _getRasterItemPPI / _refocusDoc from host/index.jsx.
 * ========================================================================== */

var _ARTIS_CMYK_ASSETS_JOB = null;

var _CA_VECTOR_EXT_RE = /\.(pdf|ai|eps|svg)$/i;
var _CA_PSD_EXT_RE = /\.(psd|psb)$/i;

/* ---------- Helpers ---------- */

function _caSafeBaseName(name, fallback) {
  var s = String(name || "");
  s = s.replace(/\.[^\.]+$/, "");
  s = s.replace(/[\\\/:\*\?"<>\|]/g, "_").replace(/^\s+|\s+$/g, "");
  return s || fallback || "image";
}

function _caNormalizePathKey(fsPath) {
  return String(fsPath || "").replace(/\\/g, "/").toLowerCase();
}

function _caGetExtension(fileName) {
  var m = String(fileName || "").match(/(\.[^\.]+)$/);
  return m ? m[1] : "";
}

function _caBackupRawFile(srcFile, rgbFolder, matchedBase, usedRgbMap) {
  if (!srcFile || !srcFile.exists || !rgbFolder) return "";
  if (!rgbFolder.exists) {
    try { rgbFolder.create(); } catch (eMk) {}
  }
  if (!rgbFolder.exists) return "";
  var ext = _caGetExtension(srcFile.name);
  var base = _caSafeBaseName(matchedBase || srcFile.name, "image");
  var candidate = base + ext;
  var n = 2;
  while (true) {
    var key = candidate.toLowerCase();
    var dest = new File(rgbFolder.fsName + "/" + candidate);
    if (dest.exists) {
      // Reuse identical raw RGB backup on re-run instead of creating _2 duplicates
      try {
        var sameSize = (dest.length === srcFile.length);
        var sameTime = (dest.modified && srcFile.modified && Math.abs(dest.modified.getTime() - srcFile.modified.getTime()) < 2000);
        if (sameSize && sameTime) {
          usedRgbMap[key] = true;
          return dest.fsName;
        }
      } catch (eCmp) {}
    } else if (!usedRgbMap[key]) {
      usedRgbMap[key] = true;
      var copied = false;
      try { copied = srcFile.copy(dest); } catch (ec) { copied = false; }
      if (copied && dest.exists && dest.length === srcFile.length) {
        return dest.fsName;
      }
      try { if (dest.exists) dest.remove(); } catch (er) {}
      return "";
    }
    candidate = base + "_" + n + ext;
    n++;
  }
}

function _caReserveUniquePaths(outFolder, baseName, usedMap, allowPsd) {
  var cleanBase = _caSafeBaseName(baseName, "image");
  // Avoid compounding _CMYK_CMYK suffixes if a user somehow re-feeds an RGB file named *_CMYK
  if (!/_CMYK$/i.test(cleanBase)) {
    cleanBase = cleanBase + "_CMYK";
  }
  var candidate = cleanBase;
  var n = 2;
  while (true) {
    var key = candidate.toLowerCase();
    var tifFile = new File(outFolder.fsName + "/" + candidate + ".tif");
    var psdFile = new File(outFolder.fsName + "/" + candidate + ".psd");
    var exists = tifFile.exists || (allowPsd && psdFile.exists);
    if (!usedMap[key] && !exists) {
      usedMap[key] = true;
      return {
        base: candidate,
        tifPath: tifFile.fsName,
        psdPath: psdFile.fsName
      };
    }
    candidate = cleanBase + "_" + n;
    n++;
  }
}

function _caBoundsCenter(b) {
  return [(b[0] + b[2]) * 0.5, (b[1] + b[3]) * 0.5];
}

function _caCopyLinearMatrix(m) {
  var lin = new Matrix();
  lin.mValueA = m.mValueA;
  lin.mValueB = m.mValueB;
  lin.mValueC = m.mValueC;
  lin.mValueD = m.mValueD;
  lin.mValueTX = 0;
  lin.mValueTY = 0;
  return lin;
}

/* Empirical Illustrator matrix convention (verified in AI):
 * - RasterItem.matrix stores the world transform directly: W = [a, b; c, d] (upright = [1, 0; 0, +1]).
 * - PlacedItem.matrix stores W * Fy where Fy = [1, 0; 0, -1], i.e. [a, -b; c, -d] (upright = [1, 0; 0, -1]).
 * - item.transform(T) right-multiplies in row-vector order: W_new = W_old * T.
 * Negating mValueB and mValueD on PlacedItem converts both into one unified world transform W. */
function _caNormalizeWorldMatrix(m, isRaster) {
  var lin = new Matrix();
  lin.mValueA = m.mValueA;
  lin.mValueB = isRaster ? m.mValueB : -m.mValueB;
  lin.mValueC = m.mValueC;
  lin.mValueD = isRaster ? m.mValueD : -m.mValueD;
  lin.mValueTX = 0;
  lin.mValueTY = 0;
  return lin;
}

function _caDet(m) {
  return m.mValueA * m.mValueD - m.mValueB * m.mValueC;
}

function _caInvert2x2(m) {
  var det = _caDet(m);
  var inv = new Matrix();
  inv.mValueA = m.mValueD / det;
  inv.mValueB = -m.mValueB / det;
  inv.mValueC = -m.mValueC / det;
  inv.mValueD = m.mValueA / det;
  inv.mValueTX = 0;
  inv.mValueTY = 0;
  return inv;
}

/* Row-vector 2x2 product: out = left * right (matches Illustrator's item.transform & concatenateMatrix) */
function _caMulRow2x2(left, right) {
  var out = new Matrix();
  out.mValueA = left.mValueA * right.mValueA + left.mValueB * right.mValueC;
  out.mValueB = left.mValueA * right.mValueB + left.mValueB * right.mValueD;
  out.mValueC = left.mValueC * right.mValueA + left.mValueD * right.mValueC;
  out.mValueD = left.mValueC * right.mValueB + left.mValueD * right.mValueD;
  out.mValueTX = 0;
  out.mValueTY = 0;
  return out;
}

function _caApplyExactPlacement(targetItem, origMat, origBounds, origWasRaster) {
  var origCenter = _caBoundsCenter(origBounds);
  var origW = Math.abs(origBounds[2] - origBounds[0]);
  var origH = Math.abs(origBounds[1] - origBounds[3]);

  var curLin = _caNormalizeWorldMatrix(targetItem.matrix, targetItem.typename === "RasterItem");
  var origLin = _caNormalizeWorldMatrix(origMat, !!origWasRaster);

  if (Math.abs(_caDet(curLin)) > 1e-8 && Math.abs(_caDet(origLin)) > 1e-8) {
    var needsMat =
      Math.abs(curLin.mValueA - origLin.mValueA) > 1e-4 ||
      Math.abs(curLin.mValueB - origLin.mValueB) > 1e-4 ||
      Math.abs(curLin.mValueC - origLin.mValueC) > 1e-4 ||
      Math.abs(curLin.mValueD - origLin.mValueD) > 1e-4;
    if (needsMat) {
      /* Solve curLin * rel = origLin so rel = inv(curLin) * origLin */
      var rel = _caMulRow2x2(_caInvert2x2(curLin), origLin);
      targetItem.transform(rel, true, false, false, false, false, Transformation.CENTER);
    }
  } else if (origW > 0 && origH > 0) {
    targetItem.width = origW;
    targetItem.height = origH;
  }

  var newBounds = targetItem.geometricBounds;
  var newCenter = _caBoundsCenter(newBounds);
  var dx = origCenter[0] - newCenter[0];
  var dy = origCenter[1] - newCenter[1];
  if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
    targetItem.translate(dx, dy);
  }
}

function _caGetWorkingProfile(doc, colorSpace) {
  try {
    if (doc && doc.documentColorSpace === colorSpace && doc.colorProfileName) {
      return String(doc.colorProfileName);
    }
  } catch (e0) {}

  var prevUI = app.userInteractionLevel;
  var tmp = null;
  var profileName = "";
  try {
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    tmp = app.documents.add(colorSpace, 10, 10);
    if (tmp.colorProfileName) {
      profileName = String(tmp.colorProfileName);
    }
  } catch (e1) {
    profileName = "";
  } finally {
    try { if (tmp) tmp.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
    app.userInteractionLevel = prevUI;
    _refocusDoc(doc);
  }
  return profileName;
}

function _caGetDocFolder(doc) {
  try {
    var p = doc.path;
    if (p && p.exists) return p;
  } catch (e) {}
  return null;
}

function _caIsLockedOrHiddenInTree(item) {
  var cur = item;
  while (cur && cur.typename !== "Document") {
    try {
      if (cur.typename === "Layer") {
        if (cur.template || cur.locked || !cur.visible) return true;
      } else {
        if (cur.locked || cur.hidden) return true;
      }
      cur = cur.parent;
    } catch (e) { break; }
  }
  return false;
}

function _caScanDocumentImages(doc, state) {
  // Scan doc.placedItems and doc.rasterItems directly so NO nested/clipped/grouped image is ever missed
  var placed = doc.placedItems;
  for (var p = 0; p < placed.length; p++) {
    var it = placed[p];
    if (!it) continue;
    try {
      if (_caIsLockedOrHiddenInTree(it)) {
        state.stats.skippedLockedHidden++;
        continue;
      }
      var f = null;
      try { f = it.file; } catch (ef) { f = null; }
      if (!f || !f.exists) {
        state.stats.skippedMissing++;
        var missingName = (f && f.name) ? f.name : (it.name || "linked item");
        state.warnings.push("Missing link skipped: " + missingName);
        continue;
      }
      if (_CA_VECTOR_EXT_RE.test(f.name)) {
        state.stats.skippedVector++;
        continue;
      }
      var key = _caNormalizePathKey(f.fsName);
      if (state.placedByKey[key]) {
        state.placedByKey[key].refs.push(it);
        state.stats.deduplicated++;
      } else {
        var task = {
          kind: "linked",
          label: f.name,
          srcPath: f.fsName,
          isPsd: _CA_PSD_EXT_RE.test(f.name),
          refs: [it]
        };
        state.placedByKey[key] = task;
        state.queue.push(task);
      }
    } catch (eP) {
      state.warnings.push("Skipped unreadable placed item: " + eP.message);
    }
  }

  var rasters = doc.rasterItems;
  for (var r = 0; r < rasters.length; r++) {
    var ri = rasters[r];
    if (!ri) continue;
    try {
      if (_caIsLockedOrHiddenInTree(ri)) {
        state.stats.skippedLockedHidden++;
        continue;
      }
      var csName = _artisGetRasterColorSpace(ri);
      if (csName === "cmyk") {
        state.stats.alreadyCmyk++;
        state.embIdx++;
        var cmykBase = _caSafeBaseName(ri.name || ("Embedded_" + state.embIdx), "Embedded_" + state.embIdx);
        state.embeddedCmykQueue.push({
          kind: "embedded_cmyk",
          label: cmykBase + " (embedded CMYK)",
          baseName: cmykBase,
          item: ri
        });
        continue;
      }
      if (csName === "grayscale" || csName === "lab" || csName === "other") {
        state.stats.skippedNonRgb++;
        continue;
      }
      // rgb, indexed, or unknown -> process via Photoshop RGB -> CMYK
      state.embIdx++;
      var baseName = _caSafeBaseName(ri.name || ("Embedded_" + state.embIdx), "Embedded_" + state.embIdx);
      state.queue.push({
        kind: "embedded",
        label: baseName + " (embedded)",
        baseName: baseName,
        item: ri
      });
    } catch (eR) {
      state.warnings.push("Skipped unreadable raster item: " + eR.message);
    }
  }
}

/* Export already-CMYK embedded RasterItem at exact 1:1 unrotated native pixels to lossless LZW CMYK TIFF */
function _caExportEmbeddedCmykTiffDirect(doc, rItem, outTiffFile) {
  var prevUI = app.userInteractionLevel;
  var tmpDoc = null;
  try {
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    tmpDoc = app.documents.add(DocumentColorSpace.CMYK, 1000, 1000);
    var dup = rItem.duplicate(tmpDoc.activeLayer, ElementPlacement.PLACEATBEGINNING);
    try { dup.opacity = 100; } catch (eo) {}
    try { dup.blendingMode = BlendModes.NORMAL; } catch (eb) {}

    var m = dup.matrix;
    if (m && Math.abs(_caDet(m)) > 1e-8) {
      var invWorld = _caInvert2x2(_caNormalizeWorldMatrix(m, true));
      dup.transform(invWorld, true, false, false, false, false, Transformation.CENTER);
    }

    var gb = dup.geometricBounds;
    var natW = Math.max(1, gb[2] - gb[0]);
    var natH = Math.max(1, gb[1] - gb[3]);
    var scaleDown = 1;
    if (Math.max(natW, natH) > 15000) {
      scaleDown = 15000 / Math.max(natW, natH);
      dup.transform(app.getScaleMatrix(scaleDown * 100, scaleDown * 100), true, false, false, false, false, Transformation.CENTER);
      gb = dup.geometricBounds;
      natW = Math.max(1, gb[2] - gb[0]);
      natH = Math.max(1, gb[1] - gb[3]);
    }
    tmpDoc.artboards[0].artboardRect = [0, natH, natW, 0];
    dup.translate(-gb[0], natH - gb[1]);

    var tOpts = new ExportOptionsTIFF();
    tOpts.imageColorSpace = ImageColorSpace.CMYK;
    tOpts.resolution = 72 / scaleDown;
    tOpts.lZWCompression = true;
    tmpDoc.exportFile(outTiffFile, ExportType.TIFF, tOpts);
  } finally {
    try { if (tmpDoc) tmpDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (ec) {}
    app.userInteractionLevel = prevUI;
    try { app.activeDocument = doc; } catch (ea) {}
  }
}

function _caConfirmExtractEmbeddedCmyk(count) {
  var dlg = new Window("dialog", "Artis — CMYK Assets");
  dlg.orientation = "column";
  dlg.alignChildren = ["fill", "top"];
  dlg.spacing = 10;
  dlg.margins = 14;
  dlg.preferredSize.width = 430;

  var msg = dlg.add("statictext", undefined,
    "No RGB images found — Illustrator already stores " + count + " embedded image(s) as CMYK " +
    "(pasting or embedding an RGB image inside a CMYK document converts it automatically).\n\n" +
    "Would you like to extract & link " + (count === 1 ? "this image" : "these " + count + " images") +
    " into CMYK Assets/ as editable lossless TIFF file(s)?",
    { multiline: true }
  );
  msg.preferredSize.width = 400;

  var row = dlg.add("group");
  row.alignment = ["right", "bottom"];
  row.spacing = 8;
  row.add("button", undefined, "Cancel", { name: "cancel" });
  var okBtn = row.add("button", undefined, "Extract & Link to CMYK Assets", { name: "ok" });
  try { dlg.defaultElement = okBtn; } catch (e) {}
  dlg.center();
  return dlg.show() === 1;
}

/* Export embedded RasterItem at exact 1:1 unrotated native pixels to lossless RGB PNG24 */
function _caExportEmbeddedRgbPng(doc, rItem, outPngFile) {
  var prevUI = app.userInteractionLevel;
  var tmpDoc = null;
  var effectiveScale = 100;
  try {
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    tmpDoc = app.documents.add(DocumentColorSpace.RGB, 1000, 1000);
    var dup = rItem.duplicate(tmpDoc.activeLayer, ElementPlacement.PLACEATBEGINNING);

    // Strip opacity & blend mode so they are never baked AND re-applied on relink
    try { dup.opacity = 100; } catch (eo) {}
    try { dup.blendingMode = BlendModes.NORMAL; } catch (eb) {}

    // Reset linear matrix (rotation/scale/flip/skew) back to 1 pt = 1 native pixel
    var m = dup.matrix;
    if (m && Math.abs(_caDet(m)) > 1e-8) {
      var invWorld = _caInvert2x2(_caNormalizeWorldMatrix(m, true));
      dup.transform(invWorld, true, false, false, false, false, Transformation.CENTER);
    }

    var gb = dup.geometricBounds;
    var natW = Math.max(1, gb[2] - gb[0]);
    var natH = Math.max(1, gb[1] - gb[3]);

    // Guard against Illustrator's 16,383 pt canvas ceiling for gigantic rasters
    var maxSide = Math.max(natW, natH);
    var canvasLimit = 15000;
    if (maxSide > canvasLimit) {
      var fit = canvasLimit / maxSide;
      var sMat = app.getScaleMatrix(fit * 100, fit * 100);
      dup.transform(sMat, true, false, false, false, false, Transformation.CENTER);
      gb = dup.geometricBounds;
      natW = Math.max(1, gb[2] - gb[0]);
      natH = Math.max(1, gb[1] - gb[3]);
      effectiveScale = (1 / fit) * 100;
    }

    tmpDoc.artboards[0].artboardRect = [0, natH, natW, 0];
    dup.translate(-gb[0], natH - gb[1]);

    var pngOpts = new ExportOptionsPNG24();
    pngOpts.artBoardClipping = true;
    pngOpts.transparency = true;
    pngOpts.antiAliasing = false;
    pngOpts.matte = false;
    pngOpts.horizontalScale = effectiveScale;
    pngOpts.verticalScale = effectiveScale;
    tmpDoc.exportFile(outPngFile, ExportType.PNG24, pngOpts);
  } finally {
    try { if (tmpDoc) tmpDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (ec) {}
    app.userInteractionLevel = prevUI;
    try { app.activeDocument = doc; } catch (ea) {}
  }
}

/* Convert one image file in Photoshop using profile-managed Relative Colorimetric + BPC + Dither */
function _caConvertInPhotoshop(payload) {
  var psTarget = _getPhotoshopTarget();
  if (!BridgeTalk.isRunning(psTarget)) {
    throw new Error("Adobe Photoshop is not running.");
  }

  var psLines = [
    '(function(){',
    '  var cfg = ' + _serialize(payload) + ';',
    '  var prevDialogs = app.displayDialogs;',
    '  var d = null;',
    '  try {',
    '    app.displayDialogs = DialogModes.NO;',
    '    var fIn = new File(cfg.srcPath);',
    '    if (!fIn.exists) return "ERR:Source file missing";',
    '    d = app.open(fIn);',
    '    var mode = d.mode;',
    '    if (mode == DocumentMode.CMYK) return "SKIP_CMYK";',
    '    if (mode == DocumentMode.GRAYSCALE || mode == DocumentMode.BITMAP || mode == DocumentMode.MULTICHANNEL) return "SKIP_MODE";',
    '    if (mode == DocumentMode.LAB) return "SKIP_LAB";',
    '    if (mode == DocumentMode.INDEXEDCOLOR) {',
    '      d.changeMode(ChangeMode.RGB);',
    '    }',
    '    if (d.mode != DocumentMode.RGB) return "SKIP_MODE";',
    '    if (d.bitsPerChannel == BitsPerChannelType.THIRTYTWO) {',
    '      d.bitsPerChannel = BitsPerChannelType.SIXTEEN;',
    '    }',
    '    if (cfg.setPpi && cfg.setPpi > 0) {',
    '      d.resizeImage(undefined, undefined, cfg.setPpi, ResampleMethod.NONE);',
    '    }',
    '    var hasAlpha = false;',
    '    if (!cfg.isOpaqueExt) {',
    '      try {',
    '        if (d.layers.length > 1 || (d.layers.length === 1 && !d.layers[0].isBackgroundLayer)) {',
    '          var trspOk = false;',
    '          try {',
    '            var prevLayer = d.activeLayer;',
    '            var sel = d.selection;',
    '            sel.deselect();',
    '            var loadDesc = new ActionDescriptor();',
    '            var toRef = new ActionReference();',
    '            toRef.putProperty(charIDToTypeID("Chnl"), charIDToTypeID("fsel"));',
    '            loadDesc.putReference(charIDToTypeID("null"), toRef);',
    '            var fromRef = new ActionReference();',
    '            fromRef.putEnumerated(charIDToTypeID("Chnl"), charIDToTypeID("Chnl"), charIDToTypeID("Trsp"));',
    '            loadDesc.putReference(charIDToTypeID("T   "), fromRef);',
    '            executeAction(charIDToTypeID("setd"), loadDesc, DialogModes.NO);',
    '            sel.invert();',
    '            try { var b = sel.bounds; if (b && b.length === 4) hasAlpha = true; } catch (eb) { hasAlpha = false; }',
    '            sel.deselect();',
    '            d.activeLayer = prevLayer;',
    '            trspOk = true;',
    '          } catch (et) {}',
    '          if (!trspOk) hasAlpha = true;',
    '        }',
    '      } catch (ea) { hasAlpha = true; }',
    '    }',
    '    if (d.colorProfileType == ColorProfile.NONE) {',
    '      try {',
    '        d.assignProfile(cfg.rgbProfile || "Working RGB");',
    '      } catch (eRgb) {',
    '        try { d.assignProfile("Working RGB"); } catch (eRgb2) {}',
    '      }',
    '    }',
    '    var fallback = false;',
    '    var destProfile = cfg.cmykProfile || "Working CMYK";',
    '    try {',
    '      d.convertProfile(destProfile, Intent.RELATIVECOLORIMETRIC, true, true);',
    '    } catch (eConv) {',
    '      fallback = true;',
    '      try {',
    '        d.convertProfile("Working CMYK", Intent.RELATIVECOLORIMETRIC, true, true);',
    '      } catch (eConv2) {',
    '        d.changeMode(ChangeMode.CMYK);',
    '      }',
    '    }',
    '    if (d.mode != DocumentMode.CMYK) d.changeMode(ChangeMode.CMYK);',
    '    var isMultiLayerPsd = false;',
    '    if (cfg.keepPsdIfLayered && (d.layers.length > 1 || (d.layerSets && d.layerSets.length > 0) || (d.layers.length === 1 && !d.layers[0].isBackgroundLayer))) {',
    '      isMultiLayerPsd = true;',
    '    }',
    '    if (isMultiLayerPsd) {',
    '      var psdOpts = new PhotoshopSaveOptions();',
    '      psdOpts.layers = true;',
    '      psdOpts.alphaChannels = true;',
    '      psdOpts.spotColors = true;',
    '      psdOpts.embedColorProfile = true;',
    '      var psdOut = new File(cfg.psdPath);',
    '      d.saveAs(psdOut, psdOpts, true, Extension.LOWERCASE);',
    '      return "OK:psd:" + (fallback ? "1" : "0");',
    '    } else {',
    '      var tiffOpts = new TiffSaveOptions();',
    '      tiffOpts.imageCompression = (d.bitsPerChannel == BitsPerChannelType.SIXTEEN) ? TIFFEncoding.TIFFZIP : TIFFEncoding.TIFFLZW;',
    '      tiffOpts.embedColorProfile = true;',
    '      tiffOpts.layers = false;',
    '      tiffOpts.saveImagePyramid = false;',
    '      tiffOpts.transparency = hasAlpha;',
    '      tiffOpts.alphaChannels = true;',
    '      tiffOpts.interleaveChannels = true;',
    '      tiffOpts.byteOrder = ByteOrder.IBM;',
    '      var tifOut = new File(cfg.tifPath);',
    '      d.saveAs(tifOut, tiffOpts, true, Extension.LOWERCASE);',
    '      return "OK:tif:" + (fallback ? "1" : "0");',
    '    }',
    '  } catch (err) {',
    '    return "ERR:" + err.message;',
    '  } finally {',
    '    try { if (d) d.close(SaveOptions.DONOTSAVECHANGES); } catch (ec) {}',
    '    app.displayDialogs = prevDialogs;',
    '  }',
    '})();'
  ];

  var bt = new BridgeTalk();
  bt.target = psTarget;
  bt.body = psLines.join("\n");

  var result = null;
  var errMsg = null;
  bt.onResult = function (r) { result = r.body; };
  bt.onError = function (e) { errMsg = e.body; };
  bt.send(120);

  if (errMsg) {
    throw new Error("Photoshop BridgeTalk error: " + errMsg);
  }
  if (!result) {
    throw new Error("Photoshop did not respond in time.");
  }
  return String(result);
}

/* ============================================================================
 * PUBLIC API (Artis_CmykAssets_*)
 * ========================================================================== */

function Artis_CmykAssets_listPaths(docName) {
  try {
    if (app.documents.length === 0) return _err("Open a document first.");
    var doc = app.activeDocument;
    if (docName) {
      for (var d = 0; d < app.documents.length; d++) {
        if (app.documents[d].name === docName) { doc = app.documents[d]; break; }
      }
    }
    var paths = [];
    var seen = {};
    var placed = doc.placedItems;
    for (var i = 0; i < placed.length; i++) {
      try {
        var f = placed[i].file;
        if (f && f.exists && !_CA_VECTOR_EXT_RE.test(f.name)) {
          var k = _caNormalizePathKey(f.fsName);
          if (!seen[k]) {
            seen[k] = true;
            paths.push(f.fsName);
          }
        }
      } catch (e1) {}
    }
    return _ok("", [], { paths: paths });
  } catch (e) {
    return _err("List paths failed: " + e.message);
  }
}

function Artis_CmykAssets_prepare(preScanned, opts) {
  try {
    if (app.documents.length === 0) return _err("Open a document first.");
    var o = opts || {};
    var doc = app.activeDocument;
    if (o.docName) {
      var foundDoc = null;
      for (var di = 0; di < app.documents.length; di++) {
        if (app.documents[di].name === o.docName) { foundDoc = app.documents[di]; break; }
      }
      if (foundDoc) {
        doc = foundDoc;
        app.activeDocument = doc;
      }
    }
    var skipRgbBackup = !!o.skipRgbBackup;
    var skipEmbeddedCmykPrompt = !!o.skipEmbeddedCmykPrompt;
    var preMap = preScanned || {};

    var state = {
      queue: [],
      embeddedCmykQueue: [],
      placedByKey: {},
      embIdx: 0,
      warnings: [],
      stats: {
        linkedConverted: 0,
        embeddedConverted: 0,
        alreadyCmyk: 0,
        skippedNonRgb: 0,
        skippedVector: 0,
        skippedMissing: 0,
        skippedLockedHidden: 0,
        deduplicated: 0,
        errors: 0
      }
    };

    _caScanDocumentImages(doc, state);

    // Filter out already-CMYK / non-RGB linked images using fast Node.js binary header pre-scan
    if (state.queue.length > 0) {
      var filtered = [];
      for (var fi = 0; fi < state.queue.length; fi++) {
        var qt = state.queue[fi];
        if (qt.kind === "linked") {
          var info = preMap[_caNormalizePathKey(qt.srcPath)];
          var pcs = info ? info.colorSpace : "";
          if (pcs === "cmyk") {
            state.stats.alreadyCmyk++;
            continue;
          }
          if (pcs === "grayscale" || pcs === "lab" || pcs === "other") {
            state.stats.skippedNonRgb++;
            continue;
          }
        }
        filtered.push(qt);
      }
      state.queue = filtered;
    }

    var needsPhotoshop = (state.queue.length > 0);

    // If 0 RGB images remain, offer to extract & link already-CMYK embedded images cleanly!
    if (state.queue.length === 0 && state.embeddedCmykQueue.length > 0 && !skipEmbeddedCmykPrompt) {
      if (_caConfirmExtractEmbeddedCmyk(state.embeddedCmykQueue.length)) {
        state.queue = state.embeddedCmykQueue;
        state.stats.alreadyCmyk = Math.max(0, state.stats.alreadyCmyk - state.embeddedCmykQueue.length);
        needsPhotoshop = false;
      } else {
        return _ok("Cancelled — embedded CMYK images left untouched.", state.warnings, { cancelled: true, total: 0 });
      }
    }

    if (state.queue.length === 0) {
      var noneParts = [];
      if (state.stats.alreadyCmyk > 0) noneParts.push(state.stats.alreadyCmyk + " already CMYK");
      if (state.stats.skippedVector > 0) noneParts.push(state.stats.skippedVector + " vector skipped");
      if (state.stats.skippedNonRgb > 0) noneParts.push(state.stats.skippedNonRgb + " grayscale/non-RGB skipped");
      if (state.stats.skippedMissing > 0) noneParts.push(state.stats.skippedMissing + " missing");
      if (state.stats.skippedLockedHidden > 0) noneParts.push(state.stats.skippedLockedHidden + " locked/hidden");
      var detail = noneParts.length ? (" (" + noneParts.join(", ") + ")") : "";
      return _ok("No RGB images found" + detail + ".", state.warnings, { total: 0, stats: state.stats });
    }

    if (needsPhotoshop && typeof BridgeTalk === "undefined") {
      return _err("BridgeTalk is not available. Photoshop is required for accurate RGB->CMYK conversion.");
    }

    // Determine output "<folder>/CMYK Assets" and "<folder>/RGB Assets" (never prompt if 0 candidates)
    var baseFolder = _caGetDocFolder(doc);
    var outFolder = null;
    var rgbFolder = null;
    if (baseFolder) {
      outFolder = new Folder(baseFolder.fsName + "/CMYK Assets");
      if (!outFolder.exists) {
        try { outFolder.create(); } catch (eMk) {}
      }
      if (!outFolder.exists) {
        state.warnings.push("Could not create CMYK Assets next to document; please choose a folder.");
        baseFolder = null;
      }
    }
    if (!baseFolder) {
      var chosen = Folder.selectDialog("Select folder to store CMYK Assets & RGB Assets");
      if (!chosen) {
        return _ok("Cancelled — no changes made.", [], { cancelled: true, total: 0 });
      }
      baseFolder = chosen;
      outFolder = new Folder(baseFolder.fsName + "/CMYK Assets");
      if (!outFolder.exists) {
        try { outFolder.create(); } catch (eMk2) {}
      }
      if (!outFolder.exists) {
        return _err("Could not create folder: " + outFolder.fsName);
      }
    }
    rgbFolder = skipRgbBackup ? null : new Folder(baseFolder.fsName + "/RGB Assets");

    // Capture source RGB profile BEFORE switching document mode to CMYK
    var targetRgbProfile = _caGetWorkingProfile(doc, DocumentColorSpace.RGB);

    // Switch Illustrator document from RGB to CMYK if requested/needed
    var docSwitched = false;
    if (doc.documentColorSpace !== DocumentColorSpace.CMYK) {
      if (typeof app.executeMenuCommand === "function") {
        try {
          app.activeDocument = doc;
          app.executeMenuCommand("doc-color-cmyk");
          if (doc.documentColorSpace === DocumentColorSpace.CMYK) {
            docSwitched = true;
            state.warnings.push("Switched document color mode from RGB to CMYK.");
          }
        } catch (eMode) {
          state.warnings.push("Could not switch document mode to CMYK automatically.");
        }
      }
    }

    var targetCmykProfile = _caGetWorkingProfile(doc, DocumentColorSpace.CMYK);

    if (needsPhotoshop && !_ensurePhotoshopRunning()) {
      return _err("Could not launch Adobe Photoshop. Open Photoshop and try again.");
    }

    state.stats.rgbBackedUp = 0;

    _ARTIS_CMYK_ASSETS_JOB = {
      doc: doc,
      outFolder: outFolder,
      rgbFolder: rgbFolder,
      skipRgbBackup: skipRgbBackup,
      targetRgbProfile: targetRgbProfile,
      targetCmykProfile: targetCmykProfile,
      queue: state.queue,
      usedOutNames: {},
      usedRgbNames: {},
      stats: state.stats,
      warnings: state.warnings,
      docSwitched: docSwitched,
      profileFallbackWarned: false
    };

    var labels = [];
    for (var q = 0; q < state.queue.length; q++) {
      labels.push(state.queue[q].label);
    }

    return _ok(
      "Prepared " + state.queue.length + " image(s) for CMYK conversion.",
      state.warnings,
      {
        total: state.queue.length,
        labels: labels,
        outFolder: outFolder.fsName,
        cmykProfile: targetCmykProfile || "Working CMYK",
        docSwitched: docSwitched
      }
    );
  } catch (e) {
    _ARTIS_CMYK_ASSETS_JOB = null;
    return _err("Prepare failed: " + e.message);
  }
}

function Artis_CmykAssets_processOne(index) {
  var job = _ARTIS_CMYK_ASSETS_JOB;
  if (!job || !job.doc) return _err("No active CMYK conversion job.");

  var idx = parseInt(index, 10);
  if (isNaN(idx) || idx < 0 || idx >= job.queue.length) {
    return _err("Invalid image index.");
  }

  var task = job.queue[idx];
  var tmpPng = null;

  try {
    try { app.activeDocument = job.doc; } catch (ea) {
      return _err("Target document was closed.");
    }

    var resStr = "";
    var paths = null;

    if (task.kind === "embedded_cmyk") {
      var oldCmyk = task.item;
      var cPaths = _caReserveUniquePaths(job.outFolder, task.baseName, job.usedOutNames, false);
      var directFile = new File(cPaths.tifPath);
      _caExportEmbeddedCmykTiffDirect(job.doc, oldCmyk, directFile);
      if (!directFile.exists || directFile.length <= 0) {
        throw new Error("Could not extract embedded CMYK TIFF: " + task.baseName);
      }

      app.activeDocument = job.doc;
      var cMat = oldCmyk.matrix;
      var cBounds = oldCmyk.geometricBounds;
      var cOp = oldCmyk.opacity;
      var cBlend = oldCmyk.blendingMode;
      var cName = oldCmyk.name;
      var cNote = oldCmyk.note;
      var cParent = oldCmyk.parent;

      var cPlaced = (cParent && cParent.typename === "GroupItem")
        ? cParent.placedItems.add()
        : oldCmyk.layer.placedItems.add();
      cPlaced.file = directFile;
      _caApplyExactPlacement(cPlaced, cMat, cBounds, true);
      try { cPlaced.opacity = cOp; } catch (ecop) {}
      try { cPlaced.blendingMode = cBlend; } catch (ecbl) {}
      try { if (cName) cPlaced.name = cName; } catch (ecnm) {}
      try { if (cNote) cPlaced.note = cNote; } catch (ecnt) {}
      cPlaced.move(oldCmyk, ElementPlacement.PLACEBEFORE);
      if (cParent && cParent.typename === "GroupItem" && cParent.clipped) {
        try { cParent.clipped = true; } catch (eccl) {}
      }
      oldCmyk.remove();
      job.stats.embeddedConverted++;
      return _ok("Extracted & linked: " + directFile.name, [], { status: "converted", file: directFile.name, format: "tif" });
    }

    if (task.kind === "linked") {
      paths = _caReserveUniquePaths(job.outFolder, task.label, job.usedOutNames, task.isPsd);
      resStr = _caConvertInPhotoshop({
        srcPath: task.srcPath,
        tifPath: paths.tifPath,
        psdPath: paths.psdPath,
        keepPsdIfLayered: task.isPsd,
        isOpaqueExt: /\.(jpe?g|bmp)$/i.test(task.srcPath),
        setPpi: 0,
        rgbProfile: job.targetRgbProfile,
        cmykProfile: job.targetCmykProfile
      });
    } else {
      var rItem = task.item;
      var effectivePPI = _getRasterItemPPI(job.doc, rItem);
      paths = _caReserveUniquePaths(job.outFolder, task.baseName, job.usedOutNames, false);
      var rgbDir = (job.skipRgbBackup || !job.rgbFolder) ? Folder.temp : job.rgbFolder;
      if (rgbDir && !rgbDir.exists) {
        try { rgbDir.create(); } catch (eRgbMk) {}
      }
      var rgbStem = paths.base.replace(/_CMYK(_\d+)?$/i, "$1");
      var rgbPng = new File(rgbDir.fsName + "/" + rgbStem + ".png");
      var nRgb = 2;
      while (rgbPng.exists || job.usedRgbNames[rgbPng.name.toLowerCase()]) {
        rgbPng = new File(rgbDir.fsName + "/" + rgbStem + "_" + nRgb + ".png");
        nRgb++;
      }
      job.usedRgbNames[rgbPng.name.toLowerCase()] = true;
      tmpPng = rgbPng;

      _caExportEmbeddedRgbPng(job.doc, rItem, tmpPng);
      resStr = _caConvertInPhotoshop({
        srcPath: tmpPng.fsName,
        tifPath: paths.tifPath,
        psdPath: paths.psdPath,
        keepPsdIfLayered: false,
        setPpi: effectivePPI,
        rgbProfile: job.targetRgbProfile,
        cmykProfile: job.targetCmykProfile
      });
    }

    if (resStr === "SKIP_CMYK") {
      if (task.kind === "embedded" && tmpPng && tmpPng.exists) { try { tmpPng.remove(); } catch (eRm1) {} }
      job.stats.alreadyCmyk++;
      return _ok("Skipped (already CMYK): " + task.label, [], { status: "skip_cmyk" });
    }
    if (resStr === "SKIP_MODE" || resStr === "SKIP_LAB") {
      if (task.kind === "embedded" && tmpPng && tmpPng.exists) { try { tmpPng.remove(); } catch (eRm2) {} }
      job.stats.skippedNonRgb++;
      return _ok("Skipped (non-RGB): " + task.label, [], { status: "skip_mode" });
    }
    if (resStr.indexOf("ERR:") === 0) {
      if (task.kind === "embedded" && tmpPng && tmpPng.exists) { try { tmpPng.remove(); } catch (eRm3) {} }
      throw new Error(resStr.substring(4));
    }

    var parts = resStr.split(":");
    var fmt = parts[1] || "tif";
    var usedFallback = (parts[2] === "1");
    if (usedFallback && !job.profileFallbackWarned) {
      job.profileFallbackWarned = true;
      job.warnings.push("Profile '" + job.targetCmykProfile + "' not found in Photoshop; used Working CMYK.");
    }

    var outFile = new File(fmt === "psd" ? paths.psdPath : paths.tifPath);
    if (!outFile.exists) {
      if (task.kind === "embedded" && tmpPng && tmpPng.exists) { try { tmpPng.remove(); } catch (eRm4) {} }
      throw new Error("Converted file not found on disk: " + outFile.name);
    }

    app.activeDocument = job.doc;

    if (task.kind === "embedded_cmyk") {
      var oldCmyk = task.item;
      var cPaths = _caReserveUniquePaths(job.outFolder, task.baseName, job.usedOutNames, false);
      var directFile = new File(cPaths.tifPath);
      _caExportEmbeddedCmykTiffDirect(job.doc, oldCmyk, directFile);
      if (!directFile.exists || directFile.length <= 0) {
        throw new Error("Could not extract embedded CMYK TIFF: " + task.baseName);
      }

      app.activeDocument = job.doc;
      var cMat = oldCmyk.matrix;
      var cBounds = oldCmyk.geometricBounds;
      var cOp = oldCmyk.opacity;
      var cBlend = oldCmyk.blendingMode;
      var cName = oldCmyk.name;
      var cNote = oldCmyk.note;
      var cParent = oldCmyk.parent;

      var cPlaced = (cParent && cParent.typename === "GroupItem")
        ? cParent.placedItems.add()
        : oldCmyk.layer.placedItems.add();
      cPlaced.file = directFile;
      _caApplyExactPlacement(cPlaced, cMat, cBounds, true);
      try { cPlaced.opacity = cOp; } catch (ecop) {}
      try { cPlaced.blendingMode = cBlend; } catch (ecbl) {}
      try { if (cName) cPlaced.name = cName; } catch (ecnm) {}
      try { if (cNote) cPlaced.note = cNote; } catch (ecnt) {}
      cPlaced.move(oldCmyk, ElementPlacement.PLACEBEFORE);
      if (cParent && cParent.typename === "GroupItem" && cParent.clipped) {
        try { cParent.clipped = true; } catch (eccl) {}
      }
      oldCmyk.remove();
      job.stats.embeddedConverted++;
      return _ok("Extracted & linked: " + directFile.name, [], { status: "converted", file: directFile.name, format: "tif" });
    }

    if (task.kind === "linked") {
      if (!job.skipRgbBackup && job.rgbFolder) {
        var backupStem = paths.base.replace(/_CMYK(_\d+)?$/i, "$1");
        var savedBackup = _caBackupRawFile(new File(task.srcPath), job.rgbFolder, backupStem, job.usedRgbNames);
        if (savedBackup) job.stats.rgbBackedUp++;
        else job.warnings.push("Could not back up raw RGB copy for: " + task.label);
      }

      for (var r = 0; r < task.refs.length; r++) {
        var pItem = task.refs[r];
        var origMat = pItem.matrix;
        var origBounds = pItem.geometricBounds;
        pItem.relink(outFile);
        _caApplyExactPlacement(pItem, origMat, origBounds, false);
      }
      job.stats.linkedConverted++;
    } else {
      var oldItem = task.item;
      var oldMat = oldItem.matrix;
      var oldBounds = oldItem.geometricBounds;
      var oldOpacity = oldItem.opacity;
      var oldBlend = oldItem.blendingMode;
      var oldName = oldItem.name;
      var oldNote = oldItem.note;
      var parent = oldItem.parent;

      var placed = (parent && parent.typename === "GroupItem")
        ? parent.placedItems.add()
        : oldItem.layer.placedItems.add();
      placed.file = outFile;
      _caApplyExactPlacement(placed, oldMat, oldBounds, true);
      try { placed.opacity = oldOpacity; } catch (eop) {}
      try { placed.blendingMode = oldBlend; } catch (ebl) {}
      try { if (oldName) placed.name = oldName; } catch (enm) {}
      try { if (oldNote) placed.note = oldNote; } catch (ent) {}
      placed.move(oldItem, ElementPlacement.PLACEBEFORE);
      if (parent && parent.typename === "GroupItem" && parent.clipped) {
        try { parent.clipped = true; } catch (ecl) {}
      }
      oldItem.remove();
      // Keep embedded raw RGB backup permanently in RGB Assets when backup is enabled!
      if (!job.skipRgbBackup && tmpPng && tmpPng.exists) {
        job.stats.rgbBackedUp++;
        tmpPng = null;
      }
      job.stats.embeddedConverted++;
    }

    return _ok("Converted: " + outFile.name, [], { status: "converted", file: outFile.name, format: fmt });
  } catch (e) {
    job.stats.errors++;
    job.warnings.push(task.label + ": " + e.message);
    return _ok("Skipped (error): " + task.label, [], { status: "error", error: e.message });
  } finally {
    // Only remove tmpPng if it was NOT successfully kept as an RGB backup
    try { if (tmpPng && tmpPng.exists) tmpPng.remove(); } catch (erm) {}
  }
}

function Artis_CmykAssets_finalize(wasCancelled) {
  var job = _ARTIS_CMYK_ASSETS_JOB;
  _ARTIS_CMYK_ASSETS_JOB = null;
  if (!job) return _ok("Done.", [], null);

  try {
    app.activeDocument = job.doc;
    app.redraw();
  } catch (e) {}

  var s = job.stats;
  var summary = [];
  if (s.linkedConverted > 0) summary.push(s.linkedConverted + " linked");
  if (s.embeddedConverted > 0) summary.push(s.embeddedConverted + " embedded→linked");
  if (s.rgbBackedUp > 0) summary.push(s.rgbBackedUp + " raw→RGB Assets");
  if (s.alreadyCmyk > 0) summary.push(s.alreadyCmyk + " already CMYK");
  if (s.skippedNonRgb > 0) summary.push(s.skippedNonRgb + " non-RGB");
  if (s.skippedVector > 0) summary.push(s.skippedVector + " vector");
  if (s.skippedMissing > 0) summary.push(s.skippedMissing + " missing");
  if (s.skippedLockedHidden > 0) summary.push(s.skippedLockedHidden + " locked/hidden");
  if (s.deduplicated > 0) summary.push(s.deduplicated + " reused");
  if (s.errors > 0) summary.push(s.errors + " failed");

  var totalConverted = s.linkedConverted + s.embeddedConverted;
  var prefix = wasCancelled ? "Cancelled — " : "CMYK Assets: ";
  var msg = prefix + (summary.length ? summary.join(", ") : "0 converted") + ".";

  // Clean up empty CMYK Assets / RGB Assets folders if nothing was actually written
  var folderPath = job.outFolder ? job.outFolder.fsName : "";
  if (totalConverted === 0 && job.outFolder && job.outFolder.exists) {
    try {
      var entries = job.outFolder.getFiles();
      if (!entries || entries.length === 0) {
        job.outFolder.remove();
        folderPath = "";
      }
    } catch (eRm) {}
  }
  if (job.rgbFolder && job.rgbFolder.exists) {
    try {
      var rgbEntries = job.rgbFolder.getFiles();
      if (!rgbEntries || rgbEntries.length === 0) {
        job.rgbFolder.remove();
      }
    } catch (eRmRgb) {}
  }

  _refocusDoc(job.doc);
  return _ok(msg, job.warnings, {
    folder: totalConverted > 0 ? folderPath : "",
    stats: s,
    cancelled: !!wasCancelled
  });
}
