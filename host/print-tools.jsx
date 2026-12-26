/* ============================================================================
 * ARTIS MODULAR PRINT & PREPRESS TOOLS (Strict ES3 ExtendScript)
 * Isolated namespace: Artis_ClientProof_*, Artis_Preflight_*, Artis_PrintCopy_*
 * ========================================================================== */

var _artisPreflightCache = {};

/* ----------------------------------------------------------------------------
 * 1. CLIENT PROOF & DIMENSION GENERATOR (Artis_ClientProof_*)
 * -------------------------------------------------------------------------- */

function _artisProofUnitFactor(unit) {
  if (unit === "mm") return { label: "mm", factor: 25.4 / 72, dec: 1 };
  if (unit === "cm") return { label: "cm", factor: 2.54 / 72, dec: 2 };
  if (unit === "ft") return { label: "ft", factor: 1 / (72 * 12), dec: 2 };
  return { label: "in", factor: 1 / 72, dec: 2 };
}

function _artisRound(val, dec) {
  var p = Math.pow(10, dec);
  return Math.round(val * p) / p;
}

function _artisProofColor(doc, r, g, b) {
  if (doc.documentColorSpace === DocumentColorSpace.CMYK) {
    var c = new CMYKColor();
    c.cyan = (r === g && g === b && r < 40) ? 0 : Math.round((1 - r / 255) * 100);
    c.magenta = (r === g && g === b && r < 40) ? 0 : Math.round((1 - g / 255) * 100);
    c.yellow = (r === g && g === b && r < 40) ? 0 : Math.round((1 - b / 255) * 100);
    c.black = (r === g && g === b && r < 40) ? 90 : 0;
    return c;
  }
  var rgb = new RGBColor();
  rgb.red = r;
  rgb.green = g;
  rgb.blue = b;
  return rgb;
}

function _artisDrawLine(layer, x1, y1, x2, y2, color, weight) {
  var p = layer.pathItems.add();
  p.setEntirePath([[x1, y1], [x2, y2]]);
  p.filled = false;
  p.stroked = true;
  p.strokeColor = color;
  p.strokeWidth = weight;
  return p;
}

function _artisDrawArrow(layer, tipX, tipY, dx, dy, size, color) {
  var p = layer.pathItems.add();
  var px = -dy;
  var py = dx;
  p.setEntirePath([
    [tipX, tipY],
    [tipX + dx * size + px * (size * 0.45), tipY + dy * size + py * (size * 0.45)],
    [tipX + dx * size - px * (size * 0.45), tipY + dy * size - py * (size * 0.45)]
  ]);
  p.closed = true;
  p.filled = true;
  p.fillColor = color;
  p.stroked = false;
  return p;
}

function Artis_ClientProof_generate(opts) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");

    var o = opts || {};
    var unitInfo = _artisProofUnitFactor(o.unit || "mm");
    var fmt = String(o.format || "JPG").toUpperCase();
    var scope = o.scope || "artboard";
    var autoClean = (o.autoClean !== false && o.autoClean !== "false");
    var profileName = o.profileName || "Custom";

    var exportFolder = null;
    if (doc.fullName && doc.fullName.parent && doc.fullName.parent.exists) {
      exportFolder = new Folder(doc.fullName.parent.fsName + "/Proofs");
      if (!exportFolder.exists) exportFolder.create();
    } else {
      exportFolder = Folder.selectDialog("Select folder to save Client Proof");
      if (!exportFolder) return _ok("Proof export cancelled.");
    }

    var abIdx = doc.artboards.getActiveArtboardIndex();
    var abRect = doc.artboards[abIdx].artboardRect;
    var bounds = abRect;
    if (scope === "selection" && doc.selection && doc.selection.length > 0) {
      bounds = _getSelectionBounds(doc.selection);
    }

    var left = bounds[0], top = bounds[1], right = bounds[2], bottom = bounds[3];
    var wPt = right - left;
    var hPt = top - bottom;
    if (wPt <= 0 || hPt <= 0) return _err("Target bounds have zero dimensions.");

    // Remove stale ARTIS_PROOF layer if present
    for (var li = doc.layers.length - 1; li >= 0; li--) {
      if (doc.layers[li].name === "ARTIS_PROOF") {
        doc.layers[li].locked = false;
        doc.layers[li].remove();
      }
    }

    var proofLayer = doc.layers.add();
    proofLayer.name = "ARTIS_PROOF";

    var dimColor = _artisProofColor(doc, 25, 25, 28);
    var accentColor = _artisProofColor(doc, 230, 88, 22);
    var bgColor = _artisProofColor(doc, 245, 245, 247);
    var refSize = Math.max(120, Math.min(wPt, hPt));
    var offset = Math.max(12, Math.min(36, refSize * 0.06));
    var fontSize = Math.max(7, Math.min(14, refSize * 0.032));
    var strokeW = Math.max(0.5, Math.min(1.5, fontSize * 0.09));
    var arrowSz = Math.max(4, fontSize * 0.55);

    var wVal = _artisRound(wPt * unitInfo.factor, unitInfo.dec);
    var hVal = _artisRound(hPt * unitInfo.factor, unitInfo.dec);

    // Top horizontal dimension line
    var topY = top + offset;
    _artisDrawLine(proofLayer, left, top + 2, left, topY + 4, dimColor, strokeW * 0.7);
    _artisDrawLine(proofLayer, right, top + 2, right, topY + 4, dimColor, strokeW * 0.7);
    _artisDrawLine(proofLayer, left, topY, right, topY, accentColor, strokeW);
    _artisDrawArrow(proofLayer, left, topY, 1, 0, arrowSz, accentColor);
    _artisDrawArrow(proofLayer, right, topY, -1, 0, arrowSz, accentColor);

    var wLabel = proofLayer.textFrames.add();
    wLabel.contents = wVal + " " + unitInfo.label;
    wLabel.textRange.characterAttributes.size = fontSize;
    wLabel.textRange.characterAttributes.fillColor = dimColor;
    wLabel.left = (left + right) / 2 - wLabel.width / 2;
    wLabel.top = topY + wLabel.height + 3;

    // Right vertical dimension line
    var rightX = right + offset;
    _artisDrawLine(proofLayer, right + 2, top, rightX + 4, top, dimColor, strokeW * 0.7);
    _artisDrawLine(proofLayer, right + 2, bottom, rightX + 4, bottom, dimColor, strokeW * 0.7);
    _artisDrawLine(proofLayer, rightX, top, rightX, bottom, accentColor, strokeW);
    _artisDrawArrow(proofLayer, rightX, top, 0, -1, arrowSz, accentColor);
    _artisDrawArrow(proofLayer, rightX, bottom, 0, 1, arrowSz, accentColor);

    var hLabel = proofLayer.textFrames.add();
    hLabel.contents = hVal + " " + unitInfo.label;
    hLabel.textRange.characterAttributes.size = fontSize;
    hLabel.textRange.characterAttributes.fillColor = dimColor;
    hLabel.left = rightX + 5;
    hLabel.top = (top + bottom) / 2 + hLabel.height / 2;

    // Job info footer bar
    var now = new Date();
    var dateStr = now.getFullYear() + "-" +
      ("0" + (now.getMonth() + 1)).slice(-2) + "-" +
      ("0" + now.getDate()).slice(-2);
    var colorMode = (doc.documentColorSpace === DocumentColorSpace.CMYK) ? "CMYK" : "RGB";
    var docTitle = doc.name.replace(/\.[^\.]+$/, "");
    var infoText = docTitle + "  |  " + wVal + " x " + hVal + " " + unitInfo.label +
      "  |  " + colorMode + "  |  " + profileName + "  |  " + dateStr;

    var barH = fontSize * 1.9;
    var barTop = bottom - offset * 0.6;
    var barRect = proofLayer.pathItems.rectangle(barTop, left, Math.max(wPt, 200), barH);
    barRect.filled = true;
    barRect.fillColor = bgColor;
    barRect.stroked = true;
    barRect.strokeColor = dimColor;
    barRect.strokeWidth = strokeW * 0.6;

    var infoFrame = proofLayer.textFrames.add();
    infoFrame.contents = infoText;
    infoFrame.textRange.characterAttributes.size = fontSize * 0.85;
    infoFrame.textRange.characterAttributes.fillColor = dimColor;
    infoFrame.left = left + 6;
    infoFrame.top = barTop - (barH - infoFrame.height) / 2;

    // Temporarily expand active artboard slightly to include dimensions + footer
    var pad = offset + fontSize * 2.4;
    doc.artboards[abIdx].artboardRect = [
      Math.min(abRect[0], left - 6),
      Math.max(abRect[1], topY + fontSize + 8),
      Math.max(abRect[2], rightX + hLabel.width + 10),
      Math.min(abRect[3], barTop - barH - 6)
    ];

    var baseName = _sanitizeName(docTitle) + "_PROOF";
    var outFile = new File(exportFolder.fsName + "/" + baseName + (fmt === "PNG" ? ".png" : ".jpg"));

    try {
      if (fmt === "PNG") {
        var pngOpts = new ExportOptionsPNG24();
        pngOpts.artBoardClipping = true;
        pngOpts.transparency = false;
        pngOpts.antiAliasing = true;
        pngOpts.horizontalScale = 150;
        pngOpts.verticalScale = 150;
        doc.exportFile(outFile, ExportType.PNG24, pngOpts);
      } else {
        var jpgOpts = new ExportOptionsJPEG();
        jpgOpts.artBoardClipping = true;
        jpgOpts.qualitySetting = 85;
        jpgOpts.antiAliasing = true;
        jpgOpts.horizontalScale = 150;
        jpgOpts.verticalScale = 150;
        doc.exportFile(outFile, ExportType.JPEG, jpgOpts);
      }
    } finally {
      doc.artboards[abIdx].artboardRect = abRect;
      if (autoClean && proofLayer) {
        try { proofLayer.remove(); } catch (cleanErr) {}
      }
    }

    _refocusDoc(doc);
    return _ok("Exported client proof: " + outFile.name + (autoClean ? " (ARTIS_PROOF cleaned)." : " (ARTIS_PROOF kept)."), [], {
      path: outFile.fsName,
      folder: exportFolder.fsName
    });
  } catch (e) {
    return _err("Client proof failed: " + e.message);
  }
}

/* ----------------------------------------------------------------------------
 * 2. PREPRESS PREFLIGHT + AUTO-FIXER (Artis_Preflight_*)
 * -------------------------------------------------------------------------- */

function _artisIsNonCmykColor(c) {
  if (!c || c.typename === "NoColor") return false;
  if (c.typename === "RGBColor") return true;
  if (c.typename === "SpotColor") return true;
  if (c.typename === "GradientColor" && c.gradient) {
    var stops = c.gradient.gradientStops;
    for (var i = 0; i < stops.length; i++) {
      if (_artisIsNonCmykColor(stops[i].color)) return true;
    }
  }
  return false;
}

function _artisIsSmallDarkNoOverprint(tf) {
  try {
    var ca = tf.textRange.characterAttributes;
    if (!ca || ca.size >= 12) return false;
    var fc = ca.fillColor;
    if (!fc || fc.typename === "NoColor") return false;
    var isDark = false;
    var isFourColor = false;
    if (fc.typename === "CMYKColor") {
      if (fc.black >= 80 && fc.cyan < 5 && fc.magenta < 5 && fc.yellow < 5) {
        isDark = true;
      } else if (fc.cyan > 20 && fc.magenta > 20 && fc.yellow > 20 && fc.black > 20) {
        isDark = true;
        isFourColor = true;
      }
    } else if (fc.typename === "GrayColor" && fc.gray >= 80) {
      isDark = true;
    } else if (fc.typename === "RGBColor" && fc.red < 40 && fc.green < 40 && fc.blue < 40) {
      isDark = true;
      isFourColor = true;
    }
    if (!isDark) return false;
    return isFourColor || !ca.overprintFill;
  } catch (e) {
    return false;
  }
}

function _artisScanItem(item, minPpi, hairlinePt, buckets) {
  if (!item || item.locked || item.hidden) return;
  var t = item.typename;
  if (t === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) {
      _artisScanItem(item.pageItems[i], minPpi, hairlinePt, buckets);
    }
  } else if (t === "CompoundPathItem") {
    for (var j = 0; j < item.pathItems.length; j++) {
      _artisScanItem(item.pathItems[j], minPpi, hairlinePt, buckets);
    }
  } else if (t === "PathItem") {
    if ((item.filled && _artisIsNonCmykColor(item.fillColor)) ||
        (item.stroked && _artisIsNonCmykColor(item.strokeColor))) {
      buckets.nonCmykColors.push(item);
    }
    if (item.stroked && item.strokeWidth > 0 && item.strokeWidth < hairlinePt) {
      buckets.hairlines.push(item);
    }
  } else if (t === "TextFrame") {
    buckets.liveText.push(item);
    try {
      var ca = item.textRange.characterAttributes;
      if (_artisIsNonCmykColor(ca.fillColor) || _artisIsNonCmykColor(ca.strokeColor)) {
        buckets.nonCmykColors.push(item);
      }
    } catch (e1) {}
    if (_artisIsSmallDarkNoOverprint(item)) {
      buckets.smallDarkNoOverprint.push(item);
    }
  } else if (t === "PlacedItem") {
    if (!item.file || !item.file.exists) {
      buckets.missingLinks.push(item);
    } else {
      var ppi = _getRasterItemPPI(app.activeDocument, item);
      if (ppi < minPpi) buckets.lowPpi.push(item);
    }
  } else if (t === "RasterItem") {
    var rPpi = _getRasterItemPPI(app.activeDocument, item);
    if (rPpi < minPpi) buckets.lowPpi.push(item);
  }
}

function Artis_Preflight_scan(opts) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");

    var o = opts || {};
    var minPpi = Math.max(72, Number(o.minPpi) || 300);
    var hairlinePt = Math.max(0.05, Number(o.hairlinePt) || 0.25);
    var warnings = [];
    var target = _collectEditableRoots(doc, warnings, "auto");

    var buckets = {
      nonCmykColors: [],
      lowPpi: [],
      missingLinks: [],
      liveText: [],
      hairlines: [],
      smallDarkNoOverprint: []
    };

    for (var i = 0; i < target.roots.length; i++) {
      _artisScanItem(target.roots[i], minPpi, hairlinePt, buckets);
    }

    _artisPreflightCache = buckets;
    var isRgbMode = (doc.documentColorSpace !== DocumentColorSpace.CMYK);

    var issues = [
      { key: "colorMode", label: "RGB Doc", count: isRgbMode ? 1 : 0, canSelect: false, canFix: true },
      { key: "nonCmykColors", label: "RGB/Spot", count: buckets.nonCmykColors.length, canSelect: true, canFix: true },
      { key: "lowPpi", label: "<" + minPpi + " PPI", count: buckets.lowPpi.length, canSelect: true, canFix: false },
      { key: "missingLinks", label: "Broken Links", count: buckets.missingLinks.length, canSelect: true, canFix: false },
      { key: "liveText", label: "Live Text", count: buckets.liveText.length, canSelect: true, canFix: false },
      { key: "hairlines", label: "<" + hairlinePt + "pt Stroke", count: buckets.hairlines.length, canSelect: true, canFix: true },
      { key: "smallDarkNoOverprint", label: "Small Dark Text", count: buckets.smallDarkNoOverprint.length, canSelect: true, canFix: true }
    ];

    var totalIssues = 0;
    for (var k = 0; k < issues.length; k++) totalIssues += issues[k].count;

    _refocusDoc(doc);
    return _ok(
      totalIssues === 0 ? "Preflight clean (0 issues)." : "Preflight found " + totalIssues + " issue(s).",
      warnings,
      { scope: target.scope, issues: issues, total: totalIssues }
    );
  } catch (e) {
    return _err("Preflight scan failed: " + e.message);
  }
}

function Artis_Preflight_selectIssue(issueKey) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var list = _artisPreflightCache[issueKey];
    if (!list || list.length === 0) {
      return _err("No cached items for that issue. Run Scan first.");
    }
    doc.selection = null;
    var valid = [];
    for (var i = 0; i < list.length; i++) {
      try {
        if (list[i] && list[i].typename) {
          list[i].selected = true;
          valid.push(list[i]);
        }
      } catch (e1) {}
    }
    _refocusDoc(doc);
    return _ok("Selected " + valid.length + " item(s).");
  } catch (e) {
    return _err("Could not select issue items: " + e.message);
  }
}

function _artisFixItemColors(item) {
  var fixed = 0;
  if (!item || item.locked || item.hidden) return 0;
  if (item.typename === "PathItem") {
    if (item.filled && _artisIsNonCmykColor(item.fillColor)) {
      if (item.fillColor.typename === "GradientColor" && item.fillColor.gradient) {
        var gs = item.fillColor.gradient.gradientStops;
        for (var i = 0; i < gs.length; i++) {
          var nc = _toCmykColor(gs[i].color);
          if (nc) { gs[i].color = nc; fixed++; }
        }
      } else {
        var nf = _toCmykColor(item.fillColor);
        if (nf) { item.fillColor = nf; fixed++; }
      }
    }
    if (item.stroked && _artisIsNonCmykColor(item.strokeColor)) {
      var ns = _toCmykColor(item.strokeColor);
      if (ns) { item.strokeColor = ns; fixed++; }
    }
  } else if (item.typename === "TextFrame") {
    try {
      var chars = item.textRange.characters;
      for (var c = 0; c < chars.length; c++) {
        var ca = chars[c].characterAttributes;
        if (ca.fillColor && _artisIsNonCmykColor(ca.fillColor)) {
          var tf = _toCmykColor(ca.fillColor);
          if (tf) { ca.fillColor = tf; fixed++; }
        }
        if (ca.strokeColor && _artisIsNonCmykColor(ca.strokeColor)) {
          var ts = _toCmykColor(ca.strokeColor);
          if (ts) { ca.strokeColor = ts; fixed++; }
        }
      }
    } catch (e1) {}
  }
  return fixed;
}

function Artis_Preflight_fixIssue(issueKey, opts) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var o = opts || {};
    var hairlinePt = Math.max(0.05, Number(o.hairlinePt) || 0.25);
    var fixed = 0;

    if (issueKey === "colorMode" || issueKey === "all") {
      if (doc.documentColorSpace !== DocumentColorSpace.CMYK && typeof app.executeMenuCommand === "function") {
        app.executeMenuCommand("doc-color-cmyk");
        fixed++;
      }
    }
    if (issueKey === "nonCmykColors" || issueKey === "all") {
      var colorList = _artisPreflightCache.nonCmykColors || [];
      for (var i = 0; i < colorList.length; i++) {
        fixed += _artisFixItemColors(colorList[i]);
      }
    }
    if (issueKey === "hairlines" || issueKey === "all") {
      var hairList = _artisPreflightCache.hairlines || [];
      for (var j = 0; j < hairList.length; j++) {
        try {
          if (hairList[j] && hairList[j].strokeWidth < hairlinePt) {
            hairList[j].strokeWidth = hairlinePt;
            fixed++;
          }
        } catch (e2) {}
      }
    }
    if (issueKey === "smallDarkNoOverprint" || issueKey === "all") {
      var txtList = _artisPreflightCache.smallDarkNoOverprint || [];
      var k100 = _makeCmyk(0, 0, 0, 100);
      for (var k = 0; k < txtList.length; k++) {
        try {
          var ca = txtList[k].textRange.characterAttributes;
          ca.fillColor = k100;
          ca.overprintFill = true;
          fixed++;
        } catch (e3) {}
      }
    }

    _refocusDoc(doc);
    return _ok("Auto-fixed " + fixed + " item(s). Re-scanning...", [], { fixed: fixed });
  } catch (e) {
    return _err("Auto-fix failed: " + e.message);
  }
}

/* ----------------------------------------------------------------------------
 * 3. SAFE PRINT-COPY EXPORT (Artis_PrintCopy_*)
 * -------------------------------------------------------------------------- */

function _artisItemIntersectsAnyArtboard(item, doc) {
  var b = item.geometricBounds;
  for (var i = 0; i < doc.artboards.length; i++) {
    var ab = doc.artboards[i].artboardRect;
    var overlapX = (b[2] >= ab[0]) && (b[0] <= ab[2]);
    var overlapY = (b[1] >= ab[3]) && (b[3] <= ab[1]);
    if (overlapX && overlapY) return true;
  }
  return false;
}

function Artis_PrintCopy_export(opts) {
  var copyDoc = null;
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");

    var o = opts || {};
    var fmt = String(o.format || "PDFX4").toUpperCase();
    var doOutline = (o.outline !== false && o.outline !== "false");
    var doExpand = (o.expand !== false && o.expand !== "false");
    var doCleanLayers = (o.cleanLayers !== false && o.cleanLayers !== "false");
    var doTrimStray = (o.trimStray !== false && o.trimStray !== "false");

    var isAi = (fmt === "AI");
    var ext = isAi ? ".ai" : ".pdf";
    var baseName = _sanitizeName(doc.name.replace(/\.[^\.]+$/, "")) + "_PRINT";
    var outFile = null;

    if (doc.fullName && doc.fullName.parent && doc.fullName.parent.exists) {
      outFile = new File(doc.fullName.parent.fsName + "/" + baseName + ext);
    } else {
      outFile = File.saveDialog("Save Print Copy", isAi ? "*.ai" : "*.pdf");
      if (!outFile) return _ok("Print-copy export cancelled.");
    }

    // Build a non-destructive duplicate document so the editable master is untouched
    var ab0 = doc.artboards[0].artboardRect;
    copyDoc = app.documents.add(doc.documentColorSpace, Math.max(10, ab0[2] - ab0[0]), Math.max(10, ab0[1] - ab0[3]));
    copyDoc.artboards[0].artboardRect = ab0;
    copyDoc.artboards[0].name = doc.artboards[0].name;
    for (var a = 1; a < doc.artboards.length; a++) {
      var nb = copyDoc.artboards.add(doc.artboards[a].artboardRect);
      nb.name = doc.artboards[a].name;
    }

    // Duplicate layers & items (top-down order)
    var defaultLayer = copyDoc.layers[0];
    for (var l = doc.layers.length - 1; l >= 0; l--) {
      var srcLyr = doc.layers[l];
      if (doCleanLayers && !srcLyr.visible) continue;
      var dstLyr = copyDoc.layers.add();
      dstLyr.name = srcLyr.name;
      dstLyr.visible = srcLyr.visible;
      for (var p = srcLyr.pageItems.length - 1; p >= 0; p--) {
        var srcItem = srcLyr.pageItems[p];
        if (doCleanLayers && srcItem.hidden) continue;
        try {
          srcItem.duplicate(dstLyr, ElementPlacement.PLACEATBEGINNING);
        } catch (dupErr) {}
      }
    }
    try {
      if (copyDoc.layers.length > 1 && defaultLayer.pageItems.length === 0) {
        defaultLayer.remove();
      }
    } catch (rmErr) {}

    app.activeDocument = copyDoc;

    if (doTrimStray) {
      for (var tl = 0; tl < copyDoc.layers.length; tl++) {
        var lyr = copyDoc.layers[tl];
        for (var tp = lyr.pageItems.length - 1; tp >= 0; tp--) {
          try {
            if (!_artisItemIntersectsAnyArtboard(lyr.pageItems[tp], copyDoc)) {
              lyr.pageItems[tp].remove();
            }
          } catch (trimErr) {}
        }
      }
    }

    if (doOutline) {
      for (var tf = copyDoc.textFrames.length - 1; tf >= 0; tf--) {
        try {
          if (!copyDoc.textFrames[tf].locked && !copyDoc.textFrames[tf].hidden) {
            copyDoc.textFrames[tf].createOutline();
          }
        } catch (outErr) {}
      }
    }

    if (doExpand) {
      try {
        copyDoc.selection = null;
        app.executeMenuCommand("selectall");
        if (copyDoc.selection && copyDoc.selection.length > 0) {
          app.executeMenuCommand("expandStyle");
        }
        copyDoc.selection = null;
      } catch (expErr) {}
    }

    if (doCleanLayers) {
      _pruneEmptyLayers(copyDoc, copyDoc);
    }

    if (isAi) {
      var aiOpts = new IllustratorSaveOptions();
      aiOpts.pdfCompatible = true;
      copyDoc.saveAs(outFile, aiOpts);
    } else {
      var pdfOpts = new PDFSaveOptions();
      pdfOpts.preserveEditability = false;
      pdfOpts.optimization = true;
      if (fmt === "PDFX1A") {
        pdfOpts.compatibility = PDFCompatibility.ACROBAT4;
        pdfOpts.pDFXStandard = PDFXStandard.PDFX1A2001;
      } else {
        pdfOpts.compatibility = PDFCompatibility.ACROBAT7;
        pdfOpts.pDFXStandard = PDFXStandard.PDFX42008;
      }
      copyDoc.saveAs(outFile, pdfOpts);
    }

    copyDoc.close(SaveOptions.DONOTSAVECHANGES);
    copyDoc = null;
    app.activeDocument = doc;
    _refocusDoc(doc);

    return _ok("Saved print copy: " + outFile.name + " (master untouched).", [], {
      path: outFile.fsName,
      folder: outFile.parent ? outFile.parent.fsName : ""
    });
  } catch (e) {
    if (copyDoc) {
      try { copyDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (ce) {}
    }
    try { if (app.documents.length > 0) _refocusDoc(app.activeDocument); } catch (re) {}
    return _err("Print-copy export failed: " + e.message);
  }
}

/* ----------------------------------------------------------------------------
 * 4. PRESS & FINISHING MARKS STUDIO (Artis_PrintMarks_*, Artis_BleedMarks_*)
 * -------------------------------------------------------------------------- */

function _artisGetRegColor(doc) {
  try {
    for (var i = 0; i < doc.spots.length; i++) {
      if (doc.spots[i].colorType === ColorModel.REGISTRATION) {
        var sc = new SpotColor();
        sc.spot = doc.spots[i];
        sc.tint = 100;
        return sc;
      }
    }
  } catch (e1) {}
  try {
    var regSpot = doc.spots.getByName("[Registration]");
    var sc2 = new SpotColor();
    sc2.spot = regSpot;
    sc2.tint = 100;
    return sc2;
  } catch (e2) {}
  return _makeCmyk(100, 100, 100, 100);
}

function _artisGetCreaseColor(doc) {
  try {
    var sp = doc.spots.getByName("ARTIS_CREASE");
    var sc = new SpotColor();
    sc.spot = sp;
    sc.tint = 100;
    return sc;
  } catch (e1) {}
  try {
    var newSpot = doc.spots.add();
    newSpot.name = "ARTIS_CREASE";
    newSpot.colorType = ColorModel.SPOT;
    newSpot.color = _makeCmyk(0, 100, 0, 0);
    var sc2 = new SpotColor();
    sc2.spot = newSpot;
    sc2.tint = 100;
    return sc2;
  } catch (e2) {
    return _makeCmyk(0, 100, 0, 0);
  }
}

function _artisAddMarkLine(layer, x1, y1, x2, y2, color, weightPt, dashed) {
  var p = layer.pathItems.add();
  p.setEntirePath([[x1, y1], [x2, y2]]);
  p.filled = false;
  p.stroked = true;
  p.strokeColor = color;
  p.strokeWidth = weightPt || 0.25;
  if (dashed) {
    p.strokeDashes = [3, 2];
  }
  return p;
}

function _artisDrawBullseyeReg(layer, cx, cy, regColor, weightPt) {
  var r = 4.5;
  var c = layer.pathItems.ellipse(cy + r, cx - r, r * 2, r * 2);
  c.filled = false;
  c.stroked = true;
  c.strokeColor = regColor;
  c.strokeWidth = weightPt || 0.25;
  _artisAddMarkLine(layer, cx - r - 2.5, cy, cx + r + 2.5, cy, regColor, weightPt, false);
  _artisAddMarkLine(layer, cx, cy - r - 2.5, cx, cy + r + 2.5, regColor, weightPt, false);
}

function _artisDrawCornerPair(layer, x, y, dxSign, dySign, gap, len, color, wt) {
  _artisAddMarkLine(layer, x + dxSign * gap, y, x + dxSign * (gap + len), y, color, wt, false);
  _artisAddMarkLine(layer, x, y + dySign * gap, x, y + dySign * (gap + len), color, wt, false);
}

function _artisDrawMarksOnRect(doc, layer, rect, o, regColor, creaseColor, indexLabel) {
  var L = rect[0], T = rect[1], R = rect[2], B = rect[3];
  var W = R - L;
  var H = T - B;
  if (W <= 0 || H <= 0) return;

  var mmToPt = 72 / 25.4;
  var bleedPt = Math.max(0, (Number(o.bleedMm) || 0) * mmToPt);
  var markLen = Math.max(4, (Number(o.markLenMm) || 5) * mmToPt);
  var offsetPt = Math.max(1, (Number(o.offsetMm) || 3) * mmToPt);
  var gap = Math.max(offsetPt, bleedPt + 1.5);
  var wt = Math.max(0.1, Number(o.strokePt) || 0.25);

  // 1. Cutting / Trim Marks (4 corners, 8 hairlines)
  if (o.cutMarks) {
    _artisDrawCornerPair(layer, L, T, -1, 1, gap, markLen, regColor, wt);
    _artisDrawCornerPair(layer, R, T, 1, 1, gap, markLen, regColor, wt);
    _artisDrawCornerPair(layer, L, B, -1, -1, gap, markLen, regColor, wt);
    _artisDrawCornerPair(layer, R, B, 1, -1, gap, markLen, regColor, wt);
  }

  // 2. Bleed Marks + Non-printing Bleed Guide
  if (o.bleedMarks && bleedPt > 0) {
    _artisDrawCornerPair(layer, L - bleedPt, T + bleedPt, -1, 1, 2, markLen * 0.7, regColor, wt);
    _artisDrawCornerPair(layer, R + bleedPt, T + bleedPt, 1, 1, 2, markLen * 0.7, regColor, wt);
    _artisDrawCornerPair(layer, L - bleedPt, B - bleedPt, -1, -1, 2, markLen * 0.7, regColor, wt);
    _artisDrawCornerPair(layer, R + bleedPt, B - bleedPt, 1, -1, 2, markLen * 0.7, regColor, wt);

    var bleedBox = layer.pathItems.rectangle(T + bleedPt, L - bleedPt, W + bleedPt * 2, H + bleedPt * 2);
    bleedBox.filled = false;
    bleedBox.stroked = false;
    bleedBox.guides = true;
  }

  // 3. Creasing / Folding / Scoring Marks (outer dashed ticks in ARTIS_CREASE spot)
  if (o.creaseMarks && o.creaseMode !== "none") {
    var vFracs = [];
    var hFracs = [];
    if (o.creaseMode === "center_v" || o.creaseMode === "cross_hv") vFracs.push(0.5);
    if (o.creaseMode === "center_h" || o.creaseMode === "cross_hv") hFracs.push(0.5);
    if (o.creaseMode === "trifold_v") { vFracs.push(1 / 3); vFracs.push(2 / 3); }
    if (o.creaseMode === "trifold_h") { hFracs.push(1 / 3); hFracs.push(2 / 3); }

    for (var vi = 0; vi < vFracs.length; vi++) {
      var cx = L + W * vFracs[vi];
      _artisAddMarkLine(layer, cx, T + gap, cx, T + gap + markLen, creaseColor, wt, true);
      _artisAddMarkLine(layer, cx, B - gap, cx, B - gap - markLen, creaseColor, wt, true);
    }
    for (var hi = 0; hi < hFracs.length; hi++) {
      var cy = B + H * hFracs[hi];
      _artisAddMarkLine(layer, L - gap, cy, L - gap - markLen, cy, creaseColor, wt, true);
      _artisAddMarkLine(layer, R + gap, cy, R + gap + markLen, cy, creaseColor, wt, true);
    }
  }

  // 4. Color Registration Targets (4-side centers outside bleed)
  if (o.regMarks) {
    var regOff = gap + markLen * 0.65;
    _artisDrawBullseyeReg(layer, (L + R) / 2, T + regOff, regColor, wt);
    _artisDrawBullseyeReg(layer, (L + R) / 2, B - regOff, regColor, wt);
    _artisDrawBullseyeReg(layer, L - regOff, (T + B) / 2, regColor, wt);
    _artisDrawBullseyeReg(layer, R + regOff, (T + B) / 2, regColor, wt);
  }

  // 5. CMYK + Tint + Overprint Color Control Bar (top edge outside bleed)
  if (o.colorBar) {
    var barColors = [
      _makeCmyk(100, 0, 0, 0), _makeCmyk(50, 0, 0, 0),
      _makeCmyk(0, 100, 0, 0), _makeCmyk(0, 50, 0, 0),
      _makeCmyk(0, 0, 100, 0), _makeCmyk(0, 0, 50, 0),
      _makeCmyk(0, 0, 0, 100), _makeCmyk(0, 0, 0, 50),
      _makeCmyk(100, 100, 0, 0), _makeCmyk(100, 0, 100, 0), _makeCmyk(0, 100, 100, 0),
      _makeCmyk(50, 40, 40, 0)
    ];
    var patchSz = 9;
    var barStartX = L + 16;
    var barTopY = T + gap + markLen + patchSz + 2;
    var maxPatches = Math.max(4, Math.min(24, Math.floor((W - 32) / patchSz)));
    for (var cb = 0; cb < maxPatches; cb++) {
      var pRect = layer.pathItems.rectangle(barTopY, barStartX + cb * patchSz, patchSz, patchSz);
      pRect.filled = true;
      pRect.fillColor = barColors[cb % barColors.length];
      pRect.stroked = false;
    }
  }

  // 6. Color-Separated Job Slug (bottom edge outside bleed)
  if (o.slug) {
    var wMm = Math.round((W / mmToPt) * 10) / 10;
    var hMm = Math.round((H / mmToPt) * 10) / 10;
    var modeStr = (doc.documentColorSpace === DocumentColorSpace.CMYK) ? "CMYK" : "RGB";
    var now = new Date();
    var dateStr = now.getFullYear() + "-" + ("0" + (now.getMonth() + 1)).slice(-2) + "-" + ("0" + now.getDate()).slice(-2);

    var slugY = B - gap - markLen - 2;
    var slugTxt = layer.textFrames.add();
    slugTxt.contents = doc.name + "  |  " + indexLabel + "  |  " + wMm + "x" + hMm + " mm  |  " + modeStr + "  |  " + dateStr;
    slugTxt.textRange.characterAttributes.size = 6.5;
    slugTxt.textRange.characterAttributes.fillColor = regColor;
    slugTxt.left = L + 12;
    slugTxt.top = slugY;

    var seps = [
      { ch: "C", col: _makeCmyk(100, 0, 0, 0) },
      { ch: "M", col: _makeCmyk(0, 100, 0, 0) },
      { ch: "Y", col: _makeCmyk(0, 0, 100, 0) },
      { ch: "K", col: _makeCmyk(0, 0, 0, 100) }
    ];
    for (var s = 0; s < seps.length; s++) {
      var stf = layer.textFrames.add();
      stf.contents = seps[s].ch;
      stf.textRange.characterAttributes.size = 7;
      stf.textRange.characterAttributes.fillColor = seps[s].col;
      stf.left = slugTxt.left + slugTxt.width + 10 + s * 9;
      stf.top = slugY + 0.5;
    }
  }
}

function Artis_PrintMarks_apply(opts) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");

    var o = opts || {};
    var scope = o.scope || "active"; // "active" | "all" | "selection"
    var targets = [];

    if (scope === "selection") {
      if (!doc.selection || doc.selection.typename === "TextRange" || doc.selection.length === 0) {
        return _err("Select at least one object for Selection scope.");
      }
      targets.push({ rect: _getSelectionBounds(doc.selection), label: "Selection" });
    } else if (scope === "all") {
      for (var i = 0; i < doc.artboards.length; i++) {
        targets.push({ rect: doc.artboards[i].artboardRect, label: "AB " + (i + 1) });
      }
    } else {
      var idx = doc.artboards.getActiveArtboardIndex();
      targets.push({ rect: doc.artboards[idx].artboardRect, label: "AB " + (idx + 1) });
    }

    for (var li = doc.layers.length - 1; li >= 0; li--) {
      if (doc.layers[li].name === "ARTIS_MARKS") {
        doc.layers[li].locked = false;
        doc.layers[li].remove();
      }
    }

    var marksLayer = doc.layers.add();
    marksLayer.name = "ARTIS_MARKS";
    var regColor = _artisGetRegColor(doc);
    var creaseColor = _artisGetCreaseColor(doc);

    for (var t = 0; t < targets.length; t++) {
      _artisDrawMarksOnRect(doc, marksLayer, targets[t].rect, o, regColor, creaseColor, targets[t].label);
    }

    marksLayer.locked = (o.lockLayer !== false);
    _refocusDoc(doc);
    return _ok("Applied print marks on " + targets.length + " target(s) (ARTIS_MARKS).");
  } catch (e) {
    return _err("Print marks failed: " + e.message);
  }
}

function Artis_PrintMarks_toggle() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    for (var i = 0; i < doc.layers.length; i++) {
      if (doc.layers[i].name === "ARTIS_MARKS") {
        doc.layers[i].visible = !doc.layers[i].visible;
        _refocusDoc(doc);
        return _ok("ARTIS_MARKS " + (doc.layers[i].visible ? "shown." : "hidden."));
      }
    }
    return _err("No ARTIS_MARKS layer found.");
  } catch (e) {
    return _err("Toggle marks failed: " + e.message);
  }
}

function Artis_PrintMarks_clear() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var removed = 0;
    for (var i = doc.layers.length - 1; i >= 0; i--) {
      if (doc.layers[i].name === "ARTIS_MARKS") {
        doc.layers[i].locked = false;
        doc.layers[i].remove();
        removed++;
      }
    }
    _refocusDoc(doc);
    return removed > 0 ? _ok("Removed ARTIS_MARKS layer.") : _ok("No ARTIS_MARKS layer to remove.");
  } catch (e) {
    return _err("Clear marks failed: " + e.message);
  }
}

function Artis_BleedMarks_add(opts) {
  var o = opts || {};
  o.cutMarks = true;
  o.bleedMarks = true;
  o.lockLayer = true;
  return Artis_PrintMarks_apply(o);
}

/* ----------------------------------------------------------------------------
 * 5. TAC INK & K=0% PLATE AUDIT (Artis_TacAudit_*)
 * -------------------------------------------------------------------------- */

function _artisMeasureColorTac(c, res) {
  if (!c || c.typename === "NoColor") return;
  if (c.typename === "GradientColor" && c.gradient) {
    var gs = c.gradient.gradientStops;
    for (var i = 0; i < gs.length; i++) _artisMeasureColorTac(gs[i].color, res);
    return;
  }
  var cm = _toCmykColor(c);
  if (!cm) return;
  var tac = cm.cyan + cm.magenta + cm.yellow + cm.black;
  if (tac > res.maxTac) res.maxTac = tac;
  if (cm.black > res.maxK) res.maxK = cm.black;
  if (tac > res.limit) res.overTac++;
}

function _artisAuditItem(item, res) {
  if (!item || item.locked || item.hidden) return;
  var t = item.typename;
  if (t === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) _artisAuditItem(item.pageItems[i], res);
  } else if (t === "CompoundPathItem") {
    for (var j = 0; j < item.pathItems.length; j++) _artisAuditItem(item.pathItems[j], res);
  } else if (t === "PathItem") {
    if (item.filled) _artisMeasureColorTac(item.fillColor, res);
    if (item.stroked) _artisMeasureColorTac(item.strokeColor, res);
  } else if (t === "TextFrame") {
    try {
      var chars = item.textRange.characters;
      for (var c = 0; c < chars.length; c++) {
        _artisMeasureColorTac(chars[c].characterAttributes.fillColor, res);
        _artisMeasureColorTac(chars[c].characterAttributes.strokeColor, res);
      }
    } catch (e1) {}
  }
}

function Artis_TacAudit_check(opts) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var o = opts || {};
    var limit = Math.max(100, Number(o.tacLimit) || 300);
    var warnings = [];
    var target = _collectEditableRoots(doc, warnings, "auto");
    var res = { maxTac: 0, maxK: 0, overTac: 0, limit: limit };

    for (var i = 0; i < target.roots.length; i++) {
      _artisAuditItem(target.roots[i], res);
    }

    var maxTacRound = Math.round(res.maxTac);
    var maxKRound = Math.round(res.maxK * 10) / 10;
    var kStatus = (maxKRound === 0) ? "K=0% OK" : ("Max K=" + maxKRound + "%");
    if (res.overTac > 0) {
      warnings.push(res.overTac + " color(s) exceed " + limit + "% TAC.");
    }

    _refocusDoc(doc);
    return _ok("Ink Audit: Max TAC " + maxTacRound + "% (limit " + limit + "%), " + kStatus + ".", warnings, res);
  } catch (e) {
    return _err("Ink audit failed: " + e.message);
  }
}
