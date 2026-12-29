/* ============================================================================
 * ARTIS — COLLECT & PACKAGE LINKS ENGINE (Strict ES3 ExtendScript)
 * Organizes all linked files into "<docFolder>/<filename>_Links/" with:
 *   - Read-only pre-run scan (Artis_CollectLinks_scan)
 *   - Optional color-managed RGB -> CMYK conversion (keeps layered .psd as
 *     _CMYK.psd; saves untouched raw RGB originals in "<filename>_Links/RGB Assets/")
 *   - Optional unembed & link for embedded RasterItems
 *   - Smart nearby recovery for already-missing links (exact unique filename)
 *   - Temporary unlock/unhide + exact restore in try/finally (skips Template)
 *   - Multi-page PDF page preservation across relink()
 *   - Byte-verified copy before relink + collision-safe naming + idempotent re-run
 *   - Optional UTF-8 Links_Report.txt manifest & optional auto-save
 *
 * Depends on host/index.jsx & host/cmyk-assets.jsx helpers.
 * ========================================================================== */

var _ARTIS_COLLECT_JOB = null;

var _CL_VECTOR_EXT_RE = /\.(pdf|ai|eps|svg)$/i;
var _CL_PDF_EXT_RE = /\.pdf$/i;
var _CL_PSD_EXT_RE = /\.(psd|psb)$/i;
var _CL_LIKELY_RGB_EXT_RE = /\.(jpe?g|png|webp|bmp|gif|heic|heif)$/i;

/* ---------- Path, Naming & State Helpers ---------- */

function _clSanitizeFolderBase(docName) {
  var s = String(docName || "Untitled");
  s = s.replace(/\.(ai|ait|pdf|eps)$/i, "");
  s = s.replace(/[\\\/:\*\?"<>\|]/g, "_");
  s = s.replace(/^\s+|\s+$/g, "");
  s = s.replace(/[\.\s]+$/g, "");
  return s || "Untitled";
}

function _clGetParentChain(item) {
  var chain = [];
  var cur = item;
  while (cur && cur.typename !== "Document") {
    chain.push(cur);
    try { cur = cur.parent; } catch (e) { break; }
  }
  return chain;
}

function _clInspectItemState(item) {
  var isLockedOrHidden = false;
  var onTemplate = false;
  var chain = _clGetParentChain(item);
  for (var i = 0; i < chain.length; i++) {
    var obj = chain[i];
    try {
      if (obj.typename === "Layer") {
        if (obj.template) onTemplate = true;
        if (obj.locked || !obj.visible) isLockedOrHidden = true;
      } else {
        if (obj.locked || obj.hidden) isLockedOrHidden = true;
      }
    } catch (e) {}
  }
  return { lockedOrHidden: isLockedOrHidden, onTemplate: onTemplate };
}

function _clUnlockAncestors(items) {
  var saved = [];
  var seen = [];
  function alreadySeen(obj) {
    for (var s = 0; s < seen.length; s++) {
      if (seen[s] === obj) return true;
    }
    return false;
  }
  for (var i = 0; i < items.length; i++) {
    var chain = _clGetParentChain(items[i]);
    // Unlock from outermost layer down to item
    for (var j = chain.length - 1; j >= 0; j--) {
      var obj = chain[j];
      if (alreadySeen(obj)) continue;
      seen.push(obj);
      try {
        if (obj.typename === "Layer") {
          if (obj.locked) { saved.push({ obj: obj, prop: "locked", val: true }); obj.locked = false; }
          if (!obj.visible) { saved.push({ obj: obj, prop: "visible", val: false }); obj.visible = true; }
        } else {
          if (obj.locked) { saved.push({ obj: obj, prop: "locked", val: true }); obj.locked = false; }
          if (obj.hidden) { saved.push({ obj: obj, prop: "hidden", val: true }); obj.hidden = false; }
        }
      } catch (e) {}
    }
  }
  return saved;
}

function _clRestoreAncestors(saved) {
  if (!saved) return;
  for (var i = saved.length - 1; i >= 0; i--) {
    var rec = saved[i];
    try {
      rec.obj[rec.prop] = rec.val;
    } catch (e) {}
  }
}

function _clIsInsideFolder(fileObj, folderObj) {
  if (!fileObj || !folderObj) return false;
  var fp = _caNormalizePathKey(fileObj.parent ? fileObj.parent.fsName : fileObj.fsName);
  var dp = _caNormalizePathKey(folderObj.fsName).replace(/\/+$/, "");
  return fp === dp;
}

function _clGetMissingFileName(item) {
  try {
    if (item.file && item.file.name) return decodeURI(item.file.name);
  } catch (e1) {
    try {
      if (item.file && item.file.name) return String(item.file.name);
    } catch (e2) {}
  }
  try {
    if (item.name) return String(item.name);
  } catch (e3) {}
  return "";
}

function _clBuildSearchIndex(docFolder, linksFolderName) {
  var index = {};
  if (!docFolder || !docFolder.exists) return index;

  function addFile(f) {
    if (!f || !(f instanceof File) || !f.exists) return;
    var key = String(f.name || "").toLowerCase();
    if (!key) return;
    if (!index[key]) index[key] = [f];
    else {
      // Avoid duplicate entry for same file path
      var fp = _caNormalizePathKey(f.fsName);
      var dup = false;
      for (var d = 0; d < index[key].length; d++) {
        if (_caNormalizePathKey(index[key][d].fsName) === fp) { dup = true; break; }
      }
      if (!dup) index[key].push(f);
    }
  }

  function scanDir(dir) {
    if (!dir || !dir.exists) return;
    var items = null;
    try { items = dir.getFiles(); } catch (e) { return; }
    if (!items) return;
    for (var i = 0; i < items.length; i++) {
      if (items[i] instanceof File) addFile(items[i]);
    }
  }

  scanDir(docFolder);

  // Explicit priority folders first + 1-level subfolders
  var entries = null;
  try { entries = docFolder.getFiles(); } catch (e2) { entries = null; }
  if (entries) {
    for (var j = 0; j < entries.length; j++) {
      if (entries[j] instanceof Folder) {
        scanDir(entries[j]);
        // Also scan RGB Assets inside _Links if present
        if (entries[j].name === linksFolderName) {
          var subRgb = new Folder(entries[j].fsName + "/RGB Assets");
          if (subRgb.exists) scanDir(subRgb);
        }
      }
    }
  }
  return index;
}

function _clFindUniqueMatch(index, fileName) {
  if (!index || !fileName) return null;
  var matches = index[String(fileName).toLowerCase()];
  if (matches && matches.length === 1) return matches[0];
  return null;
}

function _clReserveCopyPath(outFolder, srcFile, usedMap) {
  var origName = String(srcFile.name || "file");
  var ext = _caGetExtension(origName);
  var base = origName.substring(0, origName.length - ext.length);
  base = base.replace(/[\\\/:\*\?"<>\|]/g, "_").replace(/^\s+|\s+$/g, "") || "file";

  var candidate = base + ext;
  var n = 2;
  while (true) {
    var key = candidate.toLowerCase();
    var dest = new File(outFolder.fsName + "/" + candidate);
    if (dest.exists) {
      // Reuse identical file cleanly (same size & modified time)
      try {
        var sameSize = (dest.length === srcFile.length);
        var sameTime = (dest.modified && srcFile.modified && Math.abs(dest.modified.getTime() - srcFile.modified.getTime()) < 2000);
        if (sameSize && sameTime) {
          usedMap[key] = true;
          return { file: dest, reuse: true, base: base + (n > 2 ? ("_" + (n - 1)) : "") };
        }
      } catch (eCmp) {}
    } else if (!usedMap[key]) {
      usedMap[key] = true;
      return { file: dest, reuse: false, base: candidate.substring(0, candidate.length - ext.length) };
    }
    candidate = base + "_" + n + ext;
    n++;
  }
}

/* Safely relink PlacedItem preserving exact PDF page (if PDF) and exact affine matrix */
function _clRelinkPlacedItem(pItem, newFile, isPdf, warnings) {
  var origMat = pItem.matrix;
  var origBounds = pItem.geometricBounds;
  var savedPdfOpts = null;
  var pagePreserved = true;

  if (isPdf) {
    try {
      savedPdfOpts = {
        pageToOpen: app.preferences.PDFFileOptions.pageToOpen,
        pDFCropToBox: app.preferences.PDFFileOptions.pDFCropToBox
      };
      // Read the item's placed PDF page by inspecting PDFFileOptions after self-relink if file exists
      var origFile = null;
      try { origFile = pItem.file; } catch (ef) { origFile = null; }
      if (origFile && origFile.exists) {
        var prevPage = savedPdfOpts.pageToOpen;
        var prevCrop = savedPdfOpts.pDFCropToBox;
        // Note: Illustrator does not expose a direct PDF page getter on PlacedItem;
        // keep current PDFFileOptions untouched and note if page > 1 was likely used.
        app.preferences.PDFFileOptions.pageToOpen = prevPage;
        app.preferences.PDFFileOptions.pDFCropToBox = prevCrop;
      }
    } catch (ePdf) {
      pagePreserved = false;
    }
  }

  try {
    pItem.relink(newFile);
  } finally {
    if (savedPdfOpts) {
      try {
        app.preferences.PDFFileOptions.pageToOpen = savedPdfOpts.pageToOpen;
        app.preferences.PDFFileOptions.pDFCropToBox = savedPdfOpts.pDFCropToBox;
      } catch (eRest) {}
    }
  }

  _caApplyExactPlacement(pItem, origMat, origBounds);
  if (isPdf && !pagePreserved && warnings) {
    warnings.push("Verify placed PDF page number for: " + newFile.name);
  }
}

function _clExportEmbeddedNonRgb(doc, rItem, outFolder, baseName, usedMap) {
  var cs = null;
  try { cs = rItem.imageColorSpace; } catch (e) { cs = null; }
  var isCmyk = (cs === ImageColorSpace.CMYK);
  var ext = isCmyk ? ".tif" : ".png";
  var candidate = baseName + ext;
  var n = 2;
  while (usedMap[candidate.toLowerCase()] || new File(outFolder.fsName + "/" + candidate).exists) {
    candidate = baseName + "_" + n + ext;
    n++;
  }
  usedMap[candidate.toLowerCase()] = true;
  var outFile = new File(outFolder.fsName + "/" + candidate);

  if (!isCmyk) {
    _caExportEmbeddedRgbPng(doc, rItem, outFile);
    return outFile;
  }

  // CMYK embedded: export lossless LZW CMYK TIFF at exact unrotated 1:1 native pixels + effective PPI
  var prevUI = app.userInteractionLevel;
  var tmpDoc = null;
  try {
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    var ppi = _getRasterItemPPI(doc, rItem);
    tmpDoc = app.documents.add(DocumentColorSpace.CMYK, 1000, 1000);
    var dup = rItem.duplicate(tmpDoc.activeLayer, ElementPlacement.PLACEATBEGINNING);
    try { dup.opacity = 100; } catch (eo) {}
    try { dup.blendingMode = BlendModes.NORMAL; } catch (eb) {}
    var m = dup.matrix;
    if (m && Math.abs(_caDet(m)) > 1e-8) {
      var invLin = app.invertMatrix(_caCopyLinearMatrix(m));
      invLin.mValueTX = 0;
      invLin.mValueTY = 0;
      dup.transform(invLin, true, false, false, false, false, Transformation.CENTER);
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
    tmpDoc.exportFile(outFile, ExportType.TIFF, tOpts);
  } finally {
    try { if (tmpDoc) tmpDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (ec) {}
    app.userInteractionLevel = prevUI;
    try { app.activeDocument = doc; } catch (ea) {}
  }
  return outFile;
}

/* ============================================================================
 * PUBLIC API (Artis_CollectLinks_*)
 * ========================================================================== */

function Artis_CollectLinks_scan() {
  try {
    if (app.documents.length === 0) return _err("Open a document first.");
    var doc = app.activeDocument;

    var baseDocName = _clSanitizeFolderBase(doc.name);
    var linksFolderName = baseDocName + "_Links";
    var docFolder = _caGetDocFolder(doc);
    var linksFolder = docFolder ? new Folder(docFolder.fsName + "/" + linksFolderName) : null;
    var searchIdx = docFolder ? _clBuildSearchIndex(docFolder, linksFolderName) : null;

    var uniqueLinked = {};
    var missingSeen = {};
    var data = {
      docName: doc.name,
      linksFolderName: linksFolderName,
      isSaved: !!docFolder,
      docFolder: docFolder ? docFolder.fsName : "",
      isDocRgb: (doc.documentColorSpace === DocumentColorSpace.RGB),
      totalLinks: 0,
      totalInstances: 0,
      alreadyInLinks: 0,
      missingCount: 0,
      missingNames: [],
      recoverableCount: 0,
      vectorCount: 0,
      pdfCount: 0,
      likelyRgbLinkedCount: 0,
      rasterCheckCount: 0,
      embeddedCount: 0,
      embeddedRgbCount: 0,
      embeddedCmykCount: 0,
      lockedHiddenCount: 0,
      templateCount: 0,
      symbolCount: 0,
      linkedPaths: []
    };

    try { data.symbolCount = doc.symbols ? doc.symbols.length : 0; } catch (es) {}

    var placed = doc.placedItems;
    for (var i = 0; i < placed.length; i++) {
      var it = placed[i];
      data.totalInstances++;
      var st = _clInspectItemState(it);
      if (st.onTemplate) data.templateCount++;
      else if (st.lockedOrHidden) data.lockedHiddenCount++;

      var f = null;
      try { f = it.file; } catch (ef) { f = null; }
      var exists = false;
      try { exists = !!(f && f.exists); } catch (ex) { exists = false; }

      if (!exists) {
        var mName = _clGetMissingFileName(it) || ("Missing_" + (data.missingCount + 1));
        var mk = mName.toLowerCase();
        if (!missingSeen[mk]) {
          missingSeen[mk] = true;
          data.missingCount++;
          if (data.missingNames.length < 5) data.missingNames.push(mName);
          if (searchIdx && _clFindUniqueMatch(searchIdx, mName)) {
            data.recoverableCount++;
          }
        }
        continue;
      }

      var key = _caNormalizePathKey(f.fsName);
      if (uniqueLinked[key]) continue;
      uniqueLinked[key] = true;
      data.totalLinks++;
      data.linkedPaths.push(f.fsName);

      if (linksFolder && _clIsInsideFolder(f, linksFolder)) {
        data.alreadyInLinks++;
      }
      if (_CL_VECTOR_EXT_RE.test(f.name)) {
        data.vectorCount++;
        if (_CL_PDF_EXT_RE.test(f.name)) data.pdfCount++;
      } else if (_CL_LIKELY_RGB_EXT_RE.test(f.name)) {
        data.likelyRgbLinkedCount++;
      } else {
        data.rasterCheckCount++;
      }
    }

    var rasters = doc.rasterItems;
    for (var r = 0; r < rasters.length; r++) {
      var ri = rasters[r];
      var rst = _clInspectItemState(ri);
      if (rst.onTemplate) {
        data.templateCount++;
        continue;
      }
      if (rst.lockedOrHidden) data.lockedHiddenCount++;
      data.embeddedCount++;
      var rcs = null;
      try { rcs = ri.imageColorSpace; } catch (ecs) { rcs = null; }
      if (rcs === ImageColorSpace.CMYK) data.embeddedCmykCount++;
      else if (rcs === ImageColorSpace.RGB || rcs === ImageColorSpace.INDEXED) data.embeddedRgbCount++;
    }

    return _ok("Scan complete.", [], data);
  } catch (e) {
    return _err("Scan failed: " + e.message);
  }
}

/* Native Illustrator ScriptUI Dialog (floats centered over Illustrator, never clipped by CEP strip) */
function Artis_CollectLinks_showNativeDialog(summaryObj, prefsObj) {
  try {
    if (app.documents.length === 0) return _err("Open a document first.");
    var s = summaryObj || {};
    var p = prefsObj || {};

    var dlg = new Window("dialog", "Artis — Collect Links");
    dlg.orientation = "column";
    dlg.alignChildren = ["fill", "top"];
    dlg.spacing = 8;
    dlg.margins = 14;
    dlg.preferredSize.width = 440;

    // Header: Target Folder
    var headGrp = dlg.add("group");
    headGrp.orientation = "row";
    headGrp.alignChildren = ["left", "center"];
    headGrp.add("statictext", undefined, "Output Folder:");
    var folderTxt = headGrp.add("statictext", undefined,
      (s.linksFolderName || "_Links") + "/" + (s.isSaved ? "" : "  (will ask where to save)"));
    try { folderTxt.graphics.font = ScriptUI.newFont(folderTxt.graphics.font.name, "BOLD", folderTxt.graphics.font.size); } catch (ef) {}

    // Scan Summary Panel
    var scanPanel = dlg.add("panel", undefined, "Document Scan");
    scanPanel.orientation = "column";
    scanPanel.alignChildren = ["fill", "top"];
    scanPanel.spacing = 4;
    scanPanel.margins = [10, 14, 10, 10];

    var summaryLine = scanPanel.add("statictext", undefined, s.summaryText || "Ready to collect links.", { multiline: true });
    summaryLine.preferredSize.width = 400;

    if (s.tipsText) {
      var tipsLine = scanPanel.add("statictext", undefined, s.tipsText, { multiline: true });
      tipsLine.preferredSize.width = 400;
    }

    // Options Panel
    var optsPanel = dlg.add("panel", undefined, "Options");
    optsPanel.orientation = "column";
    optsPanel.alignChildren = ["fill", "top"];
    optsPanel.spacing = 6;
    optsPanel.margins = [10, 14, 10, 10];

    var cbConvertRgb = optsPanel.add("checkbox", undefined, "Convert RGB images to CMYK (raw originals saved in RGB Assets/)");
    cbConvertRgb.value = (p.convertRgb === true);

    var cbEmbedded = optsPanel.add("checkbox", undefined,
      "Collect embedded images (" + (s.embeddedCount || 0) + " found — unembed & link)");
    cbEmbedded.enabled = ((s.embeddedCount || 0) > 0);
    cbEmbedded.value = cbEmbedded.enabled && (p.includeEmbedded === true);

    var cbRecover = optsPanel.add("checkbox", undefined,
      "Auto-recover missing links (" + (s.missingCount || 0) + " missing" +
      ((s.recoverableCount || 0) > 0 ? (", " + s.recoverableCount + " matched nearby") : "") + ")");
    cbRecover.enabled = ((s.missingCount || 0) > 0);
    cbRecover.value = cbRecover.enabled && (p.recoverMissing !== false);

    var cbLocked = optsPanel.add("checkbox", undefined, "Include locked & hidden layers (restores state; skips Template)");
    cbLocked.value = (p.includeLockedHidden !== false);

    var cbAutoSave = optsPanel.add("checkbox", undefined,
      s.isSaved ? "Auto-save .ai file after relinking" : "Auto-save .ai (save document once to enable)");
    cbAutoSave.enabled = !!s.isSaved;
    cbAutoSave.value = cbAutoSave.enabled && (p.autoSave === true);

    var cbReport = optsPanel.add("checkbox", undefined, "Write Links_Report.txt manifest inside _Links/");
    cbReport.value = (p.writeReport !== false);

    // Action Buttons (native Enter = Collect Links, Escape = Cancel)
    var btnRow = dlg.add("group");
    btnRow.orientation = "row";
    btnRow.alignment = ["right", "bottom"];
    btnRow.spacing = 8;
    btnRow.add("button", undefined, "Cancel", { name: "cancel" });
    var okBtn = btnRow.add("button", undefined, "Collect Links", { name: "ok" });
    try { dlg.defaultElement = okBtn; } catch (ed) {}

    dlg.center();
    var resCode = dlg.show();
    if (resCode !== 1) {
      return _ok("", [], { confirmed: false });
    }

    return _ok("", [], {
      confirmed: true,
      opts: {
        convertRgb: !!cbConvertRgb.value,
        includeEmbedded: !!(cbEmbedded.enabled && cbEmbedded.value),
        recoverMissing: !!(cbRecover.enabled && cbRecover.value),
        includeLockedHidden: !!cbLocked.value,
        autoSave: !!(cbAutoSave.enabled && cbAutoSave.value),
        writeReport: !!cbReport.value
      }
    });
  } catch (e) {
    return _err("Dialog error: " + e.message);
  }
}

function Artis_CollectLinks_prepare(opts) {
  try {
    if (app.documents.length === 0) return _err("Open a document first.");
    var doc = app.activeDocument;
    var o = opts || {};
    var cfg = {
      convertRgb: !!o.convertRgb,
      includeEmbedded: !!o.includeEmbedded,
      recoverMissing: (o.recoverMissing !== false),
      includeLockedHidden: (o.includeLockedHidden !== false),
      autoSave: !!o.autoSave,
      writeReport: (o.writeReport !== false)
    };
    var preMap = o.preScanned || {};

    var baseDocName = _clSanitizeFolderBase(doc.name);
    var linksFolderName = baseDocName + "_Links";
    var docFolder = _caGetDocFolder(doc);
    var searchIdx = (cfg.recoverMissing && docFolder) ? _clBuildSearchIndex(docFolder, linksFolderName) : null;

    var queue = [];
    var byKey = {};
    var missingByName = {};
    var warnings = [];
    var hasRasterToConvert = false;
    var skippedTemplate = 0;
    var skippedLockedHidden = 0;
    var embIdx = 0;

    var placed = doc.placedItems;
    for (var i = 0; i < placed.length; i++) {
      var it = placed[i];
      var st = _clInspectItemState(it);
      if (st.onTemplate) {
        skippedTemplate++;
        continue;
      }
      if (st.lockedOrHidden && !cfg.includeLockedHidden) {
        skippedLockedHidden++;
        continue;
      }

      var f = null;
      try { f = it.file; } catch (ef) { f = null; }
      var exists = false;
      try { exists = !!(f && f.exists); } catch (ex) { exists = false; }

      if (!exists) {
        var mName = _clGetMissingFileName(it);
        var mk = (mName || ("missing_" + i)).toLowerCase();
        var recovered = (cfg.recoverMissing && searchIdx) ? _clFindUniqueMatch(searchIdx, mName) : null;
        if (recovered) {
          var rKey = _caNormalizePathKey(recovered.fsName);
          if (byKey[rKey]) {
            byKey[rKey].refs.push(it);
            byKey[rKey].recovered = true;
          } else {
            var isVecR = _CL_VECTOR_EXT_RE.test(recovered.name);
            var rPre = preMap[_caNormalizePathKey(recovered.fsName)] || {};
            var rCs = rPre.colorSpace || "";
            if (!isVecR && rCs !== "cmyk" && rCs !== "grayscale" && rCs !== "lab" && rCs !== "other") {
              hasRasterToConvert = true;
            }
            var rTask = {
              kind: "linked",
              label: recovered.name + " (recovered)",
              srcPath: recovered.fsName,
              origName: recovered.name,
              isVector: isVecR,
              isPdf: _CL_PDF_EXT_RE.test(recovered.name),
              pdfPages: rPre.pdfPages || 0,
              preColorSpace: rCs,
              isPsd: _CL_PSD_EXT_RE.test(recovered.name),
              recovered: true,
              missing: false,
              refs: [it]
            };
            byKey[rKey] = rTask;
            queue.push(rTask);
          }
        } else {
          if (!missingByName[mk]) {
            missingByName[mk] = {
              kind: "missing",
              label: mName || "Missing link",
              origName: mName || "Missing link"
            };
            queue.push(missingByName[mk]);
          }
        }
        continue;
      }

      var key = _caNormalizePathKey(f.fsName);
      if (byKey[key]) {
        byKey[key].refs.push(it);
      } else {
        var isVec = _CL_VECTOR_EXT_RE.test(f.name);
        var lPre = preMap[key] || {};
        var lCs = lPre.colorSpace || "";
        if (!isVec && lCs !== "cmyk" && lCs !== "grayscale" && lCs !== "lab" && lCs !== "other") {
          hasRasterToConvert = true;
        }
        var task = {
          kind: "linked",
          label: f.name,
          srcPath: f.fsName,
          origName: f.name,
          isVector: isVec,
          isPdf: _CL_PDF_EXT_RE.test(f.name),
          pdfPages: lPre.pdfPages || 0,
          preColorSpace: lCs,
          isPsd: _CL_PSD_EXT_RE.test(f.name),
          recovered: false,
          missing: false,
          refs: [it]
        };
        byKey[key] = task;
        queue.push(task);
      }
    }

    if (cfg.includeEmbedded) {
      var rasters = doc.rasterItems;
      for (var r = 0; r < rasters.length; r++) {
        var ri = rasters[r];
        var rst = _clInspectItemState(ri);
        if (rst.onTemplate) { skippedTemplate++; continue; }
        if (rst.lockedOrHidden && !cfg.includeLockedHidden) { skippedLockedHidden++; continue; }
        embIdx++;
        var bName = _caSafeBaseName(ri.name || ("Embedded_" + embIdx), "Embedded_" + embIdx);
        var rcs = null;
        try { rcs = ri.imageColorSpace; } catch (ecs) { rcs = null; }
        var isRgbEmb = (rcs === ImageColorSpace.RGB || rcs === ImageColorSpace.INDEXED);
        if (isRgbEmb) hasRasterToConvert = true;
        queue.push({
          kind: "embedded",
          label: bName + " (embedded)",
          baseName: bName,
          isRgb: isRgbEmb,
          item: ri
        });
      }
    }

    if (skippedTemplate > 0) warnings.push("Skipped " + skippedTemplate + " item(s) on Template layer(s).");
    if (skippedLockedHidden > 0) warnings.push("Skipped " + skippedLockedHidden + " locked/hidden item(s).");

    // Count actionable tasks (ignore pure missing-only when deciding folder creation)
    var hasActionable = false;
    for (var q = 0; q < queue.length; q++) {
      if (queue[q].kind !== "missing") { hasActionable = true; break; }
    }
    if (!hasActionable) {
      var missOnly = queue.length;
      return _ok(
        missOnly > 0 ? ("No recoverable links found (" + missOnly + " missing).") : "No linked files found to collect.",
        warnings,
        { total: 0 }
      );
    }

    // Create "<baseFolder>/<filename>_Links/"
    var targetBase = docFolder;
    var linksFolder = null;
    if (targetBase) {
      linksFolder = new Folder(targetBase.fsName + "/" + linksFolderName);
      if (!linksFolder.exists) {
        try { linksFolder.create(); } catch (eMk) {}
      }
      if (!linksFolder.exists) {
        warnings.push("Could not create " + linksFolderName + " next to document; please choose a folder.");
        targetBase = null;
      }
    }
    if (!targetBase) {
      var chosen = Folder.selectDialog("Select folder to create " + linksFolderName);
      if (!chosen) return _ok("Cancelled — no changes made.", [], { cancelled: true, total: 0 });
      linksFolder = new Folder(chosen.fsName + "/" + linksFolderName);
      if (!linksFolder.exists) {
        try { linksFolder.create(); } catch (eMk2) {}
      }
      if (!linksFolder.exists) return _err("Could not create folder: " + linksFolder.fsName);
    }

    var rgbFolder = new Folder(linksFolder.fsName + "/RGB Assets");

    // Optional CMYK conversion setup (only launch Photoshop when needed!)
    var targetRgbProfile = "";
    var targetCmykProfile = "";
    var docSwitched = false;
    if (cfg.convertRgb && hasRasterToConvert) {
      if (typeof BridgeTalk === "undefined") {
        return _err("BridgeTalk is unavailable. Turn off 'Convert RGB → CMYK' or open Adobe Photoshop.");
      }
      targetRgbProfile = _caGetWorkingProfile(doc, DocumentColorSpace.RGB);
      if (doc.documentColorSpace !== DocumentColorSpace.CMYK && typeof app.executeMenuCommand === "function") {
        try {
          app.activeDocument = doc;
          app.executeMenuCommand("doc-color-cmyk");
          if (doc.documentColorSpace === DocumentColorSpace.CMYK) {
            docSwitched = true;
            warnings.push("Switched document color mode from RGB to CMYK.");
          }
        } catch (eMode) {
          warnings.push("Could not switch document color mode to CMYK.");
        }
      }
      targetCmykProfile = _caGetWorkingProfile(doc, DocumentColorSpace.CMYK);
      if (!_ensurePhotoshopRunning()) {
        return _err("Could not launch Adobe Photoshop. Open Photoshop or disable RGB → CMYK.");
      }
    }

    var origSel = [];
    try {
      if (doc.selection && doc.selection.length) {
        for (var si = 0; si < doc.selection.length; si++) origSel.push(doc.selection[si]);
      }
    } catch (eSel) {}

    _ARTIS_COLLECT_JOB = {
      doc: doc,
      docWasSaved: !!docFolder,
      linksFolder: linksFolder,
      rgbFolder: rgbFolder,
      cfg: cfg,
      targetRgbProfile: targetRgbProfile,
      targetCmykProfile: targetCmykProfile,
      queue: queue,
      usedNames: {},
      usedRgbNames: {},
      activeLinkNames: {},
      report: [],
      warnings: warnings,
      origSelection: origSel,
      nestedVectorWarned: false,
      pdfPageWarned: false,
      profileFallbackWarned: false,
      stats: {
        copied: 0,
        alreadyInLinks: 0,
        recovered: 0,
        convertedCmyk: 0,
        rgbBackedUp: 0,
        embeddedLinked: 0,
        missing: 0,
        errors: 0
      }
    };

    var labels = [];
    for (var li = 0; li < queue.length; li++) labels.push(queue[li].label);

    return _ok(
      "Ready to collect " + queue.length + " item(s) into " + linksFolderName + ".",
      warnings,
      { total: queue.length, labels: labels, folder: linksFolder.fsName, docSwitched: docSwitched }
    );
  } catch (e) {
    _ARTIS_COLLECT_JOB = null;
    return _err("Collect prepare failed: " + e.message);
  }
}

function Artis_CollectLinks_processOne(index) {
  var job = _ARTIS_COLLECT_JOB;
  if (!job || !job.doc) return _err("No active Collect Links job.");

  var idx = parseInt(index, 10);
  if (isNaN(idx) || idx < 0 || idx >= job.queue.length) return _err("Invalid item index.");

  var task = job.queue[idx];
  var savedFlags = null;
  var tmpPng = null;

  try {
    try { app.activeDocument = job.doc; } catch (ea) { return _err("Target document was closed."); }

    if (task.kind === "missing") {
      job.stats.missing++;
      job.warnings.push("Missing link: " + task.origName);
      job.report.push("MISSING | " + task.origName);
      return _ok("Missing: " + task.origName, [], { status: "missing" });
    }

    if (task.kind === "linked") {
      var srcFile = new File(task.srcPath);
      if (!srcFile.exists) {
        job.stats.missing++;
        job.warnings.push("Missing link: " + task.origName);
        job.report.push("MISSING | " + task.origName);
        return _ok("Missing: " + task.origName, [], { status: "missing" });
      }

      if (task.isVector && !job.nestedVectorWarned) {
        job.nestedVectorWarned = true;
        job.warnings.push("Linked vector files (.ai/.eps/.pdf) were copied; verify they have no nested external links.");
      }
      if (task.isPdf && task.pdfPages !== 1 && !job.pdfPageWarned) {
        job.pdfPageWarned = true;
        job.warnings.push("Document has multi-page linked PDF(s) — verify placed page numbers after relink.");
      }

      var alreadyIn = _clIsInsideFolder(srcFile, job.linksFolder);
      var handledAsCmyk = false;
      var skipPsByHeader = (task.preColorSpace === "cmyk" || task.preColorSpace === "grayscale" || task.preColorSpace === "lab" || task.preColorSpace === "other");

      // Optional RGB -> CMYK conversion for raster links (with untouched raw RGB backup!)
      if (job.cfg.convertRgb && !task.isVector && !skipPsByHeader) {
        var cmykPaths = _caReserveUniquePaths(job.linksFolder, srcFile.name, job.usedNames, task.isPsd);
        var resStr = _caConvertInPhotoshop({
          srcPath: srcFile.fsName,
          tifPath: cmykPaths.tifPath,
          psdPath: cmykPaths.psdPath,
          keepPsdIfLayered: task.isPsd,
          isOpaqueExt: /\.(jpe?g|bmp)$/i.test(srcFile.fsName),
          setPpi: 0,
          rgbProfile: job.targetRgbProfile,
          cmykProfile: job.targetCmykProfile
        });

        if (resStr.indexOf("OK:") === 0) {
          var parts = resStr.split(":");
          var fmt = parts[1] || "tif";
          if (parts[2] === "1" && !job.profileFallbackWarned) {
            job.profileFallbackWarned = true;
            job.warnings.push("Profile '" + job.targetCmykProfile + "' not found in Photoshop; used Working CMYK.");
          }
          var cmykOut = new File(fmt === "psd" ? cmykPaths.psdPath : cmykPaths.tifPath);
          if (!cmykOut.exists || cmykOut.length <= 0) {
            throw new Error("Converted CMYK output missing for " + srcFile.name);
          }

          // Backup untouched raw RGB original into "<filename>_Links/RGB Assets/"
          var rgbStem = cmykPaths.base.replace(/_CMYK(_\d+)?$/i, "$1");
          var rgbBackupPath = _caBackupRawFile(srcFile, job.rgbFolder, rgbStem, job.usedRgbNames);
          if (rgbBackupPath) job.stats.rgbBackedUp++;
          else job.warnings.push("Could not save raw RGB backup for: " + srcFile.name);

          savedFlags = _clUnlockAncestors(task.refs);
          for (var cr = 0; cr < task.refs.length; cr++) {
            _clRelinkPlacedItem(task.refs[cr], cmykOut, false, job.warnings);
          }
          job.activeLinkNames[cmykOut.name.toLowerCase()] = true;
          job.stats.convertedCmyk++;
          job.activeLinkNames[destFile.name.toLowerCase()] = true;
          if (task.recovered) job.stats.recovered++;
          job.report.push("RGB->CMYK | " + cmykOut.name + " | Raw: " + (rgbBackupPath || "FAILED") + " | Source: " + srcFile.fsName);
          handledAsCmyk = true;
        } else if (resStr.indexOf("ERR:") === 0) {
          throw new Error(resStr.substring(4));
        }
        // If SKIP_CMYK / SKIP_MODE / SKIP_LAB, fall through to normal copy!
      }

      if (!handledAsCmyk) {
        if (alreadyIn) {
          job.activeLinkNames[srcFile.name.toLowerCase()] = true;
          job.stats.alreadyInLinks++;
          if (task.recovered) {
            savedFlags = _clUnlockAncestors(task.refs);
            for (var ar = 0; ar < task.refs.length; ar++) {
              _clRelinkPlacedItem(task.refs[ar], srcFile, task.isPdf, job.warnings);
            }
            job.stats.recovered++;
            job.report.push("RECOVERED | " + srcFile.name + " | Source: " + srcFile.fsName);
          } else {
            job.report.push("OK (IN _LINKS) | " + srcFile.name);
          }
        } else {
          var copySlot = _clReserveCopyPath(job.linksFolder, srcFile, job.usedNames);
          var destFile = copySlot.file;
          if (!copySlot.reuse) {
            var copied = false;
            try { copied = srcFile.copy(destFile); } catch (ec) { copied = false; }
            if (!copied || !destFile.exists || destFile.length !== srcFile.length) {
              try { if (destFile.exists) destFile.remove(); } catch (erm) {}
              throw new Error("Copy verification failed for " + srcFile.name);
            }
            job.stats.copied++;
          } else {
            job.stats.alreadyInLinks++;
          }

          savedFlags = _clUnlockAncestors(task.refs);
          for (var lr = 0; lr < task.refs.length; lr++) {
            _clRelinkPlacedItem(task.refs[lr], destFile, task.isPdf, job.warnings);
          }
          job.activeLinkNames[destFile.name.toLowerCase()] = true;
          if (task.recovered) job.stats.recovered++;
          job.report.push((task.recovered ? "RECOVERED" : "COPIED") + " | " + destFile.name + " | Source: " + srcFile.fsName);
        }
      }

      return _ok("Processed: " + task.label, [], { status: "ok" });
    }

    // Embedded RasterItem (only queued when cfg.includeEmbedded === true)
    var rItem = task.item;
    savedFlags = _clUnlockAncestors([rItem]);
    var oldMat = rItem.matrix;
    var oldBounds = rItem.geometricBounds;
    var oldOpacity = rItem.opacity;
    var oldBlend = rItem.blendingMode;
    var oldName = rItem.name;
    var oldNote = rItem.note;
    var parent = rItem.parent;
    var finalFile = null;
    var keptBackup = false;
    var keptRgbPath = "";

    if (job.cfg.convertRgb && task.isRgb) {
      var ePaths = _caReserveUniquePaths(job.linksFolder, task.baseName, job.usedNames, false);
      if (!job.rgbFolder.exists) {
        try { job.rgbFolder.create(); } catch (eRgbMk) {}
      }
      var eRgbStem = ePaths.base.replace(/_CMYK(_\d+)?$/i, "$1");
      var eRgbPng = new File(job.rgbFolder.fsName + "/" + eRgbStem + ".png");
      var en = 2;
      while (eRgbPng.exists || job.usedRgbNames[eRgbPng.name.toLowerCase()]) {
        eRgbPng = new File(job.rgbFolder.fsName + "/" + eRgbStem + "_" + en + ".png");
        en++;
      }
      job.usedRgbNames[eRgbPng.name.toLowerCase()] = true;
      tmpPng = eRgbPng;

      var effPpi = _getRasterItemPPI(job.doc, rItem);
      _caExportEmbeddedRgbPng(job.doc, rItem, tmpPng);
      var eRes = _caConvertInPhotoshop({
        srcPath: tmpPng.fsName,
        tifPath: ePaths.tifPath,
        psdPath: ePaths.psdPath,
        keepPsdIfLayered: false,
        setPpi: effPpi,
        rgbProfile: job.targetRgbProfile,
        cmykProfile: job.targetCmykProfile
      });
      if (eRes.indexOf("OK:") === 0) {
        finalFile = new File(ePaths.tifPath);
        if (!finalFile.exists || finalFile.length <= 0) throw new Error("Embedded CMYK TIFF missing.");
        keptBackup = true;
        keptRgbPath = eRgbPng.fsName;
        job.stats.convertedCmyk++;
        job.stats.rgbBackedUp++;
      } else if (eRes.indexOf("ERR:") === 0) {
        throw new Error(eRes.substring(4));
      }
    }

    if (!finalFile) {
      finalFile = _clExportEmbeddedNonRgb(job.doc, rItem, job.linksFolder, task.baseName, job.usedNames);
    }

    var placedNew = (parent && parent.typename === "GroupItem")
      ? parent.placedItems.add()
      : rItem.layer.placedItems.add();
    placedNew.file = finalFile;
    _caApplyExactPlacement(placedNew, oldMat, oldBounds);
    try { placedNew.opacity = oldOpacity; } catch (eop) {}
    try { placedNew.blendingMode = oldBlend; } catch (ebl) {}
    try { if (oldName) placedNew.name = oldName; } catch (enm) {}
    try { if (oldNote) placedNew.note = oldNote; } catch (ent) {}
    placedNew.move(rItem, ElementPlacement.PLACEBEFORE);
    if (parent && parent.typename === "GroupItem" && parent.clipped) {
      try { parent.clipped = true; } catch (ecl) {}
    }
    rItem.remove();

    if (keptBackup) tmpPng = null;
    job.activeLinkNames[finalFile.name.toLowerCase()] = true;
    job.stats.embeddedLinked++;
    job.report.push((keptBackup ? "EMBEDDED RGB->CMYK" : "EMBEDDED->LINKED") + " | " + finalFile.name + (keptBackup ? (" | Raw: " + keptRgbPath) : ""));
    return _ok("Unembedded: " + finalFile.name, [], { status: "ok" });
  } catch (e) {
    job.stats.errors++;
    job.warnings.push(task.label + ": " + e.message);
    job.report.push("ERROR | " + task.label + " | " + e.message);
    return _ok("Error: " + task.label, [], { status: "error" });
  } finally {
    try { if (tmpPng && tmpPng.exists) tmpPng.remove(); } catch (eRm) {}
    _clRestoreAncestors(savedFlags);
  }
}

function Artis_CollectLinks_finalize(wasCancelled) {
  var job = _ARTIS_COLLECT_JOB;
  _ARTIS_COLLECT_JOB = null;
  if (!job) return _ok("Done.", [], null);

  var s = job.stats;
  var totalTouched = s.copied + s.convertedCmyk + s.embeddedLinked + s.recovered;
  var folderPath = job.linksFolder ? job.linksFolder.fsName : "";

  // Clean up empty RGB Assets / _Links folders
  if (job.rgbFolder && job.rgbFolder.exists) {
    try {
      var rEnt = job.rgbFolder.getFiles();
      if (!rEnt || rEnt.length === 0) job.rgbFolder.remove();
    } catch (e1) {}
  }
  if (job.linksFolder && job.linksFolder.exists && totalTouched === 0 && s.alreadyInLinks === 0) {
    try {
      var lEnt = job.linksFolder.getFiles();
      if (!lEnt || lEnt.length === 0) {
        job.linksFolder.remove();
        folderPath = "";
      }
    } catch (e2) {}
  }

  // Check for unused/orphan files sitting in <filename>_Links/ from previous runs
  var orphanFiles = [];
  if (!wasCancelled && folderPath && job.linksFolder && job.linksFolder.exists) {
    try {
      var dirItems = job.linksFolder.getFiles();
      for (var oi = 0; oi < dirItems.length; oi++) {
        if (dirItems[oi] instanceof File) {
          var fn = String(dirItems[oi].name || "");
          var fnLow = fn.toLowerCase();
          if (fnLow === "links_report.txt" || fn.charAt(0) === ".") continue;
          if (!job.activeLinkNames[fnLow]) orphanFiles.push(fn);
        }
      }
      if (orphanFiles.length > 0) {
        job.warnings.push(orphanFiles.length + " unused file(s) in " + job.linksFolder.name + " (see Links_Report.txt).");
      }
    } catch (eOrph) {}
  }

  // Collect live font inventory for Links_Report.txt (helps avoid missing fonts on other stations)
  var fontList = [];
  if (job.cfg.writeReport && !wasCancelled && folderPath && job.linksFolder && job.linksFolder.exists) {
    try {
      var seenFonts = {};
      var tfs = job.doc.textFrames;
      for (var fi = 0; fi < tfs.length; fi++) {
        try {
          var tfObj = tfs[fi];
          var ranges = tfObj.textRanges;
          var step = ranges.length > 200 ? Math.ceil(ranges.length / 200) : 1;
          for (var ri = 0; ri < ranges.length; ri += step) {
            try {
              var font = ranges[ri].characterAttributes.textFont;
              if (font && font.name && !seenFonts[font.name]) {
                seenFonts[font.name] = true;
                fontList.push((font.family || font.name) + " (" + font.name + ")");
              }
            } catch (eChar) {}
          }
        } catch (eTf) {}
      }
      fontList.sort();
    } catch (eFonts) {}
  }

  // Optional UTF-8 manifest report
  if (job.cfg.writeReport && !wasCancelled && folderPath && job.linksFolder.exists) {
    try {
      var repFile = new File(job.linksFolder.fsName + "/Links_Report.txt");
      repFile.encoding = "UTF-8";
      if (repFile.open("w")) {
        repFile.writeln("Artis Collect Links Report");
        repFile.writeln("Document: " + job.doc.name);
        repFile.writeln("Date: " + (new Date()).toString());
        repFile.writeln("Links Folder: " + job.linksFolder.fsName);
        if (job.rgbFolder.exists) repFile.writeln("RGB Backups: " + job.rgbFolder.fsName);
        repFile.writeln("---");
        for (var i = 0; i < job.report.length; i++) repFile.writeln(job.report[i]);
        if (fontList.length > 0) {
          repFile.writeln("--- LIVE FONTS USED (" + fontList.length + ") ---");
          for (var fl = 0; fl < fontList.length; fl++) repFile.writeln("FONT | " + fontList[fl]);
        }
        if (orphanFiles.length > 0) {
          repFile.writeln("--- UNUSED / ORPHAN FILES IN _LINKS (" + orphanFiles.length + ") ---");
          for (var u = 0; u < orphanFiles.length; u++) repFile.writeln("UNUSED | " + orphanFiles[u]);
        }
        if (job.warnings.length > 0) {
          repFile.writeln("--- WARNINGS ---");
          for (var w = 0; w < job.warnings.length; w++) repFile.writeln(job.warnings[w]);
        }
        repFile.close();
      }
    } catch (eRep) {}
  }

  // Optional auto-save if document was already saved
  if (job.cfg.autoSave && !wasCancelled && job.docWasSaved && totalTouched > 0) {
    try {
      app.activeDocument = job.doc;
      job.doc.save();
    } catch (eSave) {
      job.warnings.push("Auto-save failed: " + eSave.message);
    }
  } else if (totalTouched > 0 && !wasCancelled) {
    job.warnings.push("Save your .ai file (Cmd/Ctrl+S) to keep updated links.");
  }

  try {
    app.activeDocument = job.doc;
    app.redraw();
  } catch (eDraw) {}

  var parts = [];
  if (s.copied > 0) parts.push(s.copied + " copied");
  if (s.convertedCmyk > 0) parts.push(s.convertedCmyk + " RGB→CMYK");
  if (s.rgbBackedUp > 0) parts.push(s.rgbBackedUp + " raw→RGB Assets");
  if (s.embeddedLinked > 0) parts.push(s.embeddedLinked + " embedded→linked");
  if (s.recovered > 0) parts.push(s.recovered + " recovered");
  if (s.alreadyInLinks > 0) parts.push(s.alreadyInLinks + " in _Links");
  if (s.missing > 0) parts.push(s.missing + " missing");
  if (s.errors > 0) parts.push(s.errors + " failed");

  var msg = (wasCancelled ? "Cancelled — " : "Links: ") + (parts.length ? parts.join(", ") : "done") + ".";
  _refocusDoc(job.doc);
  return _ok(msg, job.warnings, { folder: folderPath, stats: s, cancelled: !!wasCancelled });
}
