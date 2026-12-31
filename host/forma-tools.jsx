/* ============================================================================
 * ARTIS FORMA SETTING — BOOK CTP MAKER ENGINE (Strict ES3 ExtendScript)
 * Matches real offset CTP book production workflow (Book_CTP_MAKER):
 *   Step 1: Setup individual page artboards (2x2 8p -90/+90, 2x4 16p 180/0, 1x2 4p)
 *           as Sheet A (Forma 1-A) + Sheet B (Forma 1-B), with Page Numbers guide layer
 *           and Printing & Color Marks in true [Registration] color.
 *   Step 2: Place PDF or Active .ai pages onto the artboards, optional Embed,
 *           optional 1-Color K Grayscale auto-conversion, remove Page Numbers layer,
 *           update Forma X-A / X-B labels + Press Info, and save per-Forma .ai / .pdf.
 *
 * Namespace: Artis_Forma_*
 * ========================================================================== */

var _artisFormaRun = {};

/* ----------------------------------------------------------------------------
 * 1. COLOR, TEXT & REGISTRATION HELPERS
 * -------------------------------------------------------------------------- */

function _formaDocUnit(doc) {
  try {
    var ru = doc.rulerUnits;
    if (ru === RulerUnits.Inches) return "in";
    if (ru === RulerUnits.Centimeters) return "cm";
    if (ru === RulerUnits.Points) return "pt";
    if (ru === RulerUnits.Pixels) return "px";
    return "mm";
  } catch (e) {
    return "mm";
  }
}

function _formaGetRegColor(doc) {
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
    return doc.swatches.getByName("[Registration]").color;
  } catch (e2) {}
  return _makeCmyk(100, 100, 100, 100);
}

function _formaResolveMarksColor(doc, colorMode, marksInk, channels) {
  if (marksInk === "k100") return _makeCmyk(0, 0, 0, 100);
  if (marksInk === "registration") return _formaGetRegColor(doc);
  // Auto Smart policy:
  // - 1-Color Grayscale -> pure K100 (so C/M/Y plates stay 0% blank)
  // - Custom subset of CMYK -> active composite if < 4 inks, true [Registration] if all 4
  if (colorMode === "k1") return _makeCmyk(0, 0, 0, 100);
  if (colorMode === "custom" && channels) {
    var cOn = !!channels.c, mOn = !!channels.m, yOn = !!channels.y, kOn = !!channels.k;
    if ((cOn || mOn || yOn || kOn) && !(cOn && mOn && yOn && kOn)) {
      return _makeCmyk(cOn ? 100 : 0, mOn ? 100 : 0, yOn ? 100 : 0, kOn ? 100 : 0);
    }
  }
  return _formaGetRegColor(doc);
}

function _formaApplySafeTextStyle(tf, fontSize, fillColor, isBold) {
  var selectedFont = null;
  if (isBold) {
    try { selectedFont = app.textFonts.getByName("Arial-BoldMT"); } catch (e1) {
      try { selectedFont = app.textFonts.getByName("Helvetica-Bold"); } catch (e2) {}
    }
  }
  try {
    tf.textRange.characterAttributes.size = fontSize;
    tf.textRange.characterAttributes.fillColor = fillColor;
    if (selectedFont) tf.textRange.characterAttributes.textFont = selectedFont;
  } catch (e) {
    try {
      for (var i = 0; i < tf.characters.length; i++) {
        var ca = tf.characters[i].characterAttributes;
        ca.size = fontSize;
        ca.fillColor = fillColor;
        if (selectedFont) ca.textFont = selectedFont;
      }
    } catch (e2) {}
  }
}

function _formaDrawLine(layer, x1, y1, x2, y2, color, weight) {
  var p = layer.pathItems.add();
  p.setEntirePath([[x1, y1], [x2, y2]]);
  p.filled = false;
  p.stroked = true;
  p.strokeColor = color;
  p.strokeWidth = weight || 0.5;
  return p;
}

function _formaDrawPlusMark(layer, cx, cy, regColor, arm, wt) {
  var a = arm || 6.5;
  var t = wt || 1.0;
  _formaDrawLine(layer, cx - a, cy, cx + a, cy, regColor, t);
  _formaDrawLine(layer, cx, cy - a, cx, cy + a, regColor, t);
}

function _formaDrawVerticalColorBoxes(layer, leftX, bottomY, regColor, colorItems, parentGroup) {
  if (!colorItems || colorItems.length === 0) return;
  var boxSize = 11;
  var gap = 1.5;
  var white = _makeCmyk(0, 0, 0, 0);
  var target = parentGroup || layer;

  for (var i = 0; i < colorItems.length; i++) {
    var boxTopY = bottomY + boxSize + i * (boxSize + gap);
    var rect = target.pathItems.rectangle(boxTopY, leftX, boxSize, boxSize);
    rect.filled = true;
    rect.fillColor = _makeCmyk(colorItems[i].c, colorItems[i].m, colorItems[i].y, colorItems[i].k);
    rect.stroked = true;
    rect.strokeColor = regColor;
    rect.strokeWidth = 0.6;

    var tf = target.textFrames.add();
    tf.contents = colorItems[i].label;
    _formaApplySafeTextStyle(tf, 8.5, white, true);
    tf.rotate(90);
    tf.position = [
      leftX + (boxSize - tf.width) / 2 - 0.5,
      boxTopY - (boxSize - tf.height) / 2
    ];
  }
}

function _formaDrawColorBoxesForSheet(layer, groupName, sheetBox, pos, regColor, colorItems) {
  try {
    var oldGrp = layer.groupItems.getByName(groupName);
    if (oldGrp) oldGrp.remove();
  } catch (eRm) {}
  if (!colorItems || colorItems.length === 0) return;
  var grp = layer.groupItems.add();
  grp.name = groupName;

  var startX = sheetBox.x;
  var startY = sheetBox.y;
  var endX = startX + sheetBox.w;
  var endY = startY - sheetBox.h;
  var stackH = colorItems.length * 11 + Math.max(0, colorItems.length - 1) * 1.5;
  var leftBarX = startX - 18;
  var rightBarX = endX + 7;
  var p = pos || "bottom_left";

  if (p === "bottom_left" || p === "4corners") {
    _formaDrawVerticalColorBoxes(layer, leftBarX, endY + 8, regColor, colorItems, grp);
  }
  if (p === "top_left" || p === "4corners") {
    _formaDrawVerticalColorBoxes(layer, leftBarX, startY - stackH - 8, regColor, colorItems, grp);
  }
  if (p === "4corners") {
    _formaDrawVerticalColorBoxes(layer, rightBarX, endY + 8, regColor, colorItems, grp);
    _formaDrawVerticalColorBoxes(layer, rightBarX, startY - stackH - 8, regColor, colorItems, grp);
  }
  if (p === "bottom_right") {
    _formaDrawVerticalColorBoxes(layer, rightBarX, endY + 8, regColor, colorItems, grp);
  }
}

function _formaBuildSelectedColorItems(colorMode, channels) {
  if (colorMode === "k1") {
    return [{ label: "K", c: 0, m: 0, y: 0, k: 100 }];
  }
  if (colorMode === "custom" && channels) {
    var out = [];
    if (channels.c) out.push({ label: "C", c: 100, m: 0, y: 0, k: 0 });
    if (channels.m) out.push({ label: "M", c: 0, m: 100, y: 0, k: 0 });
    if (channels.y) out.push({ label: "Y", c: 0, m: 0, y: 100, k: 0 });
    if (channels.k) out.push({ label: "K", c: 0, m: 0, y: 0, k: 100 });
    return out.length ? out : [{ label: "K", c: 0, m: 0, y: 0, k: 100 }];
  }
  return [
    { label: "C", c: 100, m: 0, y: 0, k: 0 },
    { label: "M", c: 0, m: 100, y: 0, k: 0 },
    { label: "Y", c: 0, m: 0, y: 100, k: 0 },
    { label: "K", c: 0, m: 0, y: 0, k: 100 }
  ];
}

function _formaDrawSheetMarks(doc, layer, sheetBox, sideTag, formaLabel, labelItemName, infoItemName, infoLine, markOpts, colorItems, regColor) {
  var startX = sheetBox.x;
  var startY = sheetBox.y;
  var sheetW = sheetBox.w;
  var sheetH = sheetBox.h;
  var endX = startX + sheetW;
  var endY = startY - sheetH;
  var midX = startX + (sheetW * 0.5);
  var midY = startY - (sheetH * 0.5);
  var offset = 4;
  var markLen = 11;

  // 1. Center (+) middle mark at exact sheet junction
  if (markOpts.centerPlus !== false) {
    _formaDrawPlusMark(layer, midX, midY, regColor, 6.5, 1.0);
  }

  // 2. Bottom-Middle cutting line + (+) mark
  var labelTopY = endY - offset - 4;
  if (markOpts.bottomMid !== false) {
    _formaDrawLine(layer, midX, endY - offset, midX, endY - offset - markLen, regColor, 0.5);
    var plusY = endY - offset - markLen - 7;
    _formaDrawPlusMark(layer, midX, plusY, regColor, 6.5, 1.0);
    labelTopY = plusY - 8;
  }

  // 3. Optional Top-Middle & Left/Right Middle marks
  if (markOpts.topSideMid) {
    _formaDrawLine(layer, midX, startY + offset, midX, startY + offset + markLen, regColor, 0.5);
    _formaDrawPlusMark(layer, midX, startY + offset + markLen + 7, regColor, 5.5, 0.8);
    _formaDrawLine(layer, startX - offset, midY, startX - offset - markLen, midY, regColor, 0.5);
    _formaDrawLine(layer, endX + offset, midY, endX + offset + markLen, midY, regColor, 0.5);
  }

  // 4. Optional Outer L-Bracket corner cut marks
  if (markOpts.outerCuts) {
    var gap = 5;
    var len = 10;
    _regCornerBracket(layer, startX - gap, startY + gap, -1, 1, len, regColor, 0.35);
    _regCornerBracket(layer, endX + gap, startY + gap, 1, 1, len, regColor, 0.35);
    _regCornerBracket(layer, startX - gap, endY - gap, -1, -1, len, regColor, 0.35);
    _regCornerBracket(layer, endX + gap, endY - gap, 1, -1, len, regColor, 0.35);
  }

  // 5. Horizontal Forma Label (Forma 1-A / Forma 1-B) + Optional Press Info Line
  if (markOpts.formaLabel !== false) {
    var lbl = layer.textFrames.add();
    lbl.name = labelItemName;
    lbl.contents = formaLabel;
    _formaApplySafeTextStyle(lbl, 9, regColor, false);
    lbl.left = midX - (lbl.width * 0.5);
    lbl.top = labelTopY;

    if (infoLine) {
      var infoTf = layer.textFrames.add();
      infoTf.name = infoItemName;
      infoTf.contents = infoLine;
      _formaApplySafeTextStyle(infoTf, 7, regColor, false);
      infoTf.left = midX - (infoTf.width * 0.5);
      infoTf.top = labelTopY - 12;
    }
  }

  // 6. Vertical Color Boxes (C, M, Y, K bottom-to-top, 90° rotated bold white letters)
  if (markOpts.colorBoxes !== false && colorItems && colorItems.length > 0) {
    _formaDrawColorBoxesForSheet(layer, "ColorBoxes_" + sideTag, sheetBox, markOpts.colorPos || "bottom_left", regColor, colorItems);
  }
}

/* ----------------------------------------------------------------------------
 * 2. 1-COLOR K-ONLY GRAYSCALE CONVERSION (NON-DESTRUCTIVE ON IMPOSED COPY)
 * -------------------------------------------------------------------------- */

function _formaColorToKOnly(col) {
  if (!col || col.typename === "NoColor") return null;
  var t = col.typename;
  var kPct = 0;
  if (t === "GrayColor") {
    kPct = col.gray;
  } else if (t === "RGBColor") {
    kPct = (1 - (0.299 * col.red + 0.587 * col.green + 0.114 * col.blue) / 255) * 100;
  } else if (t === "CMYKColor") {
    if (col.cyan <= 0.05 && col.magenta <= 0.05 && col.yellow <= 0.05) {
      kPct = col.black;
    } else {
      var k0 = col.black / 100;
      var r = (1 - col.cyan / 100) * (1 - k0);
      var g = (1 - col.magenta / 100) * (1 - k0);
      var b = (1 - col.yellow / 100) * (1 - k0);
      kPct = (1 - (0.299 * r + 0.587 * g + 0.114 * b)) * 100;
    }
  } else if (t === "SpotColor" && col.spot) {
    try { if (col.spot.colorType === ColorModel.REGISTRATION) return col; } catch (eR) {}
    var baseK = _formaColorToKOnly(col.spot.color);
    var tint = (typeof col.tint === "number") ? (col.tint / 100) : 1;
    kPct = baseK ? (baseK.black * tint) : (100 * tint);
  } else {
    return null;
  }
  if (kPct < 0) kPct = 0;
  if (kPct > 100) kPct = 100;
  return _makeCmyk(0, 0, 0, Math.round(kPct * 10) / 10);
}

function _formaConvertItemToKOnly(item, rasterList) {
  if (!item || item.hidden) return;
  var t = item.typename;
  if (t === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) _formaConvertItemToKOnly(item.pageItems[i], rasterList);
  } else if (t === "CompoundPathItem") {
    for (var j = 0; j < item.pathItems.length; j++) _formaConvertItemToKOnly(item.pathItems[j], rasterList);
  } else if (t === "PathItem") {
    if (item.clipping || item.guides) return;
    try {
      if (item.filled && item.fillColor) {
        if (item.fillColor.typename === "GradientColor" && item.fillColor.gradient) {
          var stops = item.fillColor.gradient.gradientStops;
          for (var gs = 0; gs < stops.length; gs++) {
            var gk = _formaColorToKOnly(stops[gs].color);
            if (gk) stops[gs].color = gk;
          }
        } else {
          var fk = _formaColorToKOnly(item.fillColor);
          if (fk) item.fillColor = fk;
        }
      }
    } catch (ef) {}
    try {
      if (item.stroked && item.strokeColor) {
        var sk = _formaColorToKOnly(item.strokeColor);
        if (sk) item.strokeColor = sk;
      }
    } catch (es) {}
  } else if (t === "TextFrame") {
    try {
      var ranges = item.textRanges;
      for (var k = 0; k < ranges.length; k++) {
        var ca = ranges[k].characterAttributes;
        if (ca.fillColor && ca.fillColor.typename !== "NoColor") {
          var tfk = _formaColorToKOnly(ca.fillColor);
          if (tfk) ca.fillColor = tfk;
        }
        if (ca.strokeColor && ca.strokeColor.typename !== "NoColor") {
          var tsk = _formaColorToKOnly(ca.strokeColor);
          if (tsk) ca.strokeColor = tsk;
        }
      }
    } catch (et) {}
  } else if (t === "RasterItem" || t === "PlacedItem") {
    if (rasterList) rasterList.push(item);
  }
}

function _formaConvertLayerToGrayscale(doc, layer) {
  var rasters = [];
  for (var i = 0; i < layer.pageItems.length; i++) {
    _formaConvertItemToKOnly(layer.pageItems[i], rasters);
  }
  if (rasters.length > 0) {
    try {
      doc.selection = null;
      for (var r = 0; r < rasters.length; r++) {
        try { rasters[r].selected = true; } catch (eSel) {}
      }
      if (doc.selection && doc.selection.length > 0) {
        app.executeMenuCommand("Colors7");
      }
      doc.selection = null;
    } catch (eGray) {}
  }
}

/* ----------------------------------------------------------------------------
 * 3. INSPECT ACTIVE DOCUMENT & FOLDER PICKER
 * -------------------------------------------------------------------------- */

function Artis_Forma_inspectSource() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first (or pick a PDF file).");

    var count = doc.artboards.length;
    var ab0 = doc.artboards[0].artboardRect;
    var w0 = ab0[2] - ab0[0];
    var h0 = ab0[1] - ab0[3];

    // Check if active document is already a Book CTP Setup template (4, 8, or 16 artboards with [R...] tags)
    var isSetupDoc = false;
    if ((count === 4 || count === 8 || count === 16) && doc.artboards[0].name.indexOf("[R") !== -1) {
      isSetupDoc = true;
    }

    var samplePlates = { hasC: false, hasM: false, hasY: false, hasK: false, hasRaster: false, spots: [], spotMap: {} };
    if (!isSetupDoc) {
      var scanLimit = Math.min(count, 4);
      try {
        for (var si = 0; si < scanLimit; si++) {
          var sRect = doc.artboards[si].artboardRect;
          for (var sl = 0; sl < doc.layers.length; sl++) {
            var lyr = doc.layers[sl];
            if (!lyr || !lyr.visible) continue;
            if (lyr.name === "ARTIS_MARKS" || lyr.name === "ARTIS_MARGINS" || lyr.name === "ARTIS_PROOF") continue;
            _regScanLayerPlates(lyr, sRect, samplePlates);
          }
        }
      } catch (eScan) {}
    }

    var docUnit = _formaDocUnit(doc);
    return _ok(
      isSetupDoc
        ? ("Ready Forma Template (" + count + " artboards) — click Place & Save.")
        : ("Inspected " + doc.name + " (" + count + " artboards)."),
      [],
      {
        docName: doc.name,
        docUnit: docUnit,
        pageCount: count,
        isSetupDoc: isSetupDoc,
        trimWMm: Math.round((w0 * 25.4 / 72) * 100) / 100,
        trimHMm: Math.round((h0 * 25.4 / 72) * 100) / 100,
        detectedPlates: (!isSetupDoc && (samplePlates.hasC || samplePlates.hasM || samplePlates.hasY || samplePlates.hasK))
          ? { c: !!samplePlates.hasC, m: !!samplePlates.hasM, y: !!samplePlates.hasY, k: !!samplePlates.hasK }
          : null
      }
    );
  } catch (e) {
    return _err("Inspect error: " + e.message);
  }
}

function Artis_Forma_pickFolder() {
  try {
    var folder = Folder.selectDialog("Select folder to save Forma files");
    if (!folder) return _ok("Cancelled", [], { cancelled: true, path: "" });
    return _ok("Selected folder.", [], { cancelled: false, path: folder.fsName });
  } catch (e) {
    return _err("Folder picker error: " + e.message);
  }
}

/* ----------------------------------------------------------------------------
 * 4. STEP 1: SETUP BOOK CTP ARTBOARDS & MARKS (EXACT Book_CTP_MAKER WORKFLOW)
 * -------------------------------------------------------------------------- */

function Artis_Forma_setupBookCtp(payload) {
  try {
    var p = payload || {};
    var plan = p.plan;
    if (!plan || !plan.orderedSlots || plan.orderedSlots.length === 0) {
      return _err("Invalid Forma setup plan.");
    }

    var markOpts = p.marks || {};
    var colorOpts = p.colorOpts || { mode: "cmyk", channels: { c: true, m: true, y: true, k: true } };
    var slots = plan.orderedSlots;

    var doc = app.documents.add(DocumentColorSpace.CMYK, plan.abW, plan.abH);
    var pdfLayer = doc.activeLayer;
    pdfLayer.name = "PDF Content";

    var guideLayer = doc.layers.add();
    guideLayer.name = "Page Numbers";

    var marksLayer = doc.layers.add();
    marksLayer.name = "Printing & Color Marks";

    var cyan = _makeCmyk(100, 0, 0, 0);

    // Create 1 individual artboard per page slot + giant cyan Page Numbers guide
    for (var i = 0; i < slots.length; i++) {
      var sl = slots[i];
      var ab;
      var rc = [sl.x, sl.y, sl.x + sl.w, sl.y - sl.h];
      if (i === 0) {
        ab = doc.artboards[0];
        ab.artboardRect = rc;
      } else {
        ab = doc.artboards.add(rc);
      }
      ab.name = "Page " + sl.slotPage + " [R" + sl.rot + "]";

      var tf = guideLayer.textFrames.add();
      tf.contents = String(sl.slotPage);
      var fSz = Math.max(8, Math.round(Math.min(sl.w, sl.h) * 0.18));
      _formaApplySafeTextStyle(tf, fSz, cyan, false);
      if (sl.rot !== 0) tf.rotate(sl.rot);
      tf.position = [
        sl.x + (sl.w * 0.5) - (tf.width * 0.5),
        sl.y - (sl.h * 0.5) + (tf.height / 3)
      ];
    }

    // Draw Printing & Color Marks on Sheet A (Forma 1-A) and Sheet B (Forma 1-B)
    if (markOpts.enabled !== false) {
      var regColor = _formaResolveMarksColor(doc, colorOpts.mode, markOpts.marksInk || "auto", colorOpts.channels);
      var colorItems = _formaBuildSelectedColorItems(colorOpts.mode, colorOpts.channels);
      var pressInfo = markOpts.pressInfo ? String(markOpts.pressInfo).replace(/^\s+|\s+$/g, "") : "";
      var jobPrefix = markOpts.jobName ? (markOpts.jobName + " · ") : "";
      var infoText = (pressInfo || markOpts.jobName) ? (jobPrefix + (pressInfo || (plan.layout + " (" + plan.pagesPerForma + "p)"))) : "";

      _formaDrawSheetMarks(doc, marksLayer, plan.sheetA, "A", "Forma 1-A", "Label_Forma_A", "Info_Forma_A", infoText, markOpts, colorItems, regColor);
      _formaDrawSheetMarks(doc, marksLayer, plan.sheetB, "B", "Forma 1-B", "Label_Forma_B", "Info_Forma_B", infoText, markOpts, colorItems, regColor);
    }

    doc.activeLayer = pdfLayer;
    try { app.executeMenuCommand("fitall"); } catch (eFit) {}
    _refocusDoc(doc);

    return _ok(
      "Step 1 ready: created " + slots.length + " artboards (" + plan.layout + ") + marks.",
      [],
      { docName: doc.name, artboards: slots.length, layout: plan.layout }
    );
  } catch (e) {
    return _err("Step 1 Setup failed: " + e.message);
  }
}

/* ----------------------------------------------------------------------------
 * 5. STEP 2: PLACE PDF / ACTIVE .AI ONTO OPEN TEMPLATE, EMBED/GRAYSCALE & SAVE
 * -------------------------------------------------------------------------- */

function _formaFindDocByName(name) {
  for (var i = 0; i < app.documents.length; i++) {
    if (app.documents[i].name === name) return app.documents[i];
  }
  return null;
}

function _formaUpdateHorizontalLabel(tf, newText, regColor) {
  if (!tf) return;
  try {
    var centerX = tf.left + (tf.width * 0.5);
    var topY = tf.top;
    tf.contents = newText;
    _formaApplySafeTextStyle(tf, 9, regColor, false);
    tf.left = centerX - (tf.width * 0.5);
    tf.top = topY;
  } catch (e) {}
}

function _formaUpdateInfoLabel(tf, newText, regColor) {
  if (!tf) return;
  try {
    var centerX = tf.left + (tf.width * 0.5);
    var topY = tf.top;
    tf.contents = newText;
    _formaApplySafeTextStyle(tf, 7, regColor, false);
    tf.left = centerX - (tf.width * 0.5);
    tf.top = topY;
  } catch (e) {}
}

function _formaClearLayer(layer) {
  for (var i = layer.pageItems.length - 1; i >= 0; i--) {
    try { layer.pageItems[i].remove(); } catch (e) {}
  }
}

function _formaCopyAiArtboardToSlot(srcDoc, pageNum, targetLayer, abRect, rotAngle) {
  var srcIdx = pageNum - 1;
  if (srcIdx < 0 || srcIdx >= srcDoc.artboards.length) return false;
  var srcAb = srcDoc.artboards[srcIdx].artboardRect;
  var grp = targetLayer.groupItems.add();
  var copied = 0;

  for (var l = srcDoc.layers.length - 1; l >= 0; l--) {
    var lyr = srcDoc.layers[l];
    if (!lyr || !lyr.visible || lyr.locked) continue;
    if (lyr.name === "ARTIS_MARGINS" || lyr.name === "ARTIS_MARKS" || lyr.name === "ARTIS_PROOF") continue;
    for (var p = lyr.pageItems.length - 1; p >= 0; p--) {
      var it = lyr.pageItems[p];
      try {
        if (it.guides || it.hidden || it.locked) continue;
        var b = it.geometricBounds;
        if (b[2] >= srcAb[0] && b[0] <= srcAb[2] && b[1] >= srcAb[3] && b[3] <= srcAb[1]) {
          it.duplicate(grp, ElementPlacement.PLACEATBEGINNING);
          copied++;
        }
      } catch (eDup) {}
    }
  }
  if (copied === 0) {
    grp.remove();
    return false;
  }

  var clipRect = grp.pathItems.rectangle(srcAb[1], srcAb[0], srcAb[2] - srcAb[0], srcAb[1] - srcAb[3]);
  clipRect.filled = false;
  clipRect.stroked = false;
  clipRect.clipping = true;
  clipRect.move(grp, ElementPlacement.PLACEATBEGINNING);
  grp.clipped = true;

  if (rotAngle !== 0) {
    grp.rotate(rotAngle, true, true, true, true, Transformation.CENTER);
  }
  var cb = clipRect.geometricBounds;
  var abCx = (abRect[0] + abRect[2]) * 0.5;
  var abCy = (abRect[1] + abRect[3]) * 0.5;
  var cbCx = (cb[0] + cb[2]) * 0.5;
  var cbCy = (cb[1] + cb[3]) * 0.5;
  grp.translate(abCx - cbCx, abCy - cbCy);
  return true;
}

function Artis_Forma_preparePlacement(opts) {
  try {
    var o = opts || {};
    var templateDoc = o.templateDocName ? _formaFindDocByName(o.templateDocName) : _requireDoc();
    if (!templateDoc) return _err("No Forma Setup document is open. Click '1. Create Artboards' first.");

    var abCount = templateDoc.artboards.length;
    if (abCount !== 4 && abCount !== 8 && abCount !== 16) {
      return _err("Active document has " + abCount + " artboard(s). Step 2 requires a 4, 8 (2x2), or 16 (2x4) Forma Setup document.");
    }

    app.activeDocument = templateDoc;

    // Remove Page Numbers guide layer cleanly if requested
    if (o.removePageNumbers !== false) {
      try {
        var guideLyr = templateDoc.layers.getByName("Page Numbers");
        guideLyr.visible = true;
        guideLyr.locked = false;
        guideLyr.remove();
      } catch (eG) {}
    }

    var pdfLayer;
    try {
      pdfLayer = templateDoc.layers.getByName("PDF Content");
    } catch (eL) {
      pdfLayer = templateDoc.layers.add();
      pdfLayer.name = "PDF Content";
      try { pdfLayer.move(templateDoc, ElementPlacement.PLACEATEND); } catch (eM) {}
    }
    pdfLayer.visible = true;
    pdfLayer.locked = false;
    templateDoc.activeLayer = pdfLayer;

    // Ensure output folder exists when saving files
    var saveFormat = o.saveFormat || "ai";
    var saveDirPath = o.saveFolder || "";
    if (saveFormat !== "open") {
      if (!saveDirPath) return _err("Select a save folder first.");
      var outFolder = new Folder(saveDirPath);
      if (!outFolder.exists) outFolder.create();
    }

    var token = "ctp_" + (new Date().getTime());
    _artisFormaRun[token] = {
      templateDoc: templateDoc,
      pdfLayer: pdfLayer,
      sourceType: o.sourceType || "pdf",
      sourceDocName: o.sourceDocName || "",
      pdfPath: o.pdfPath || "",
      saveFolder: saveDirPath,
      saveFormat: saveFormat,
      jobName: o.jobName || "Forma",
      layoutTag: (abCount === 8) ? "2x2" : ((abCount === 4) ? "1x2" : "2x4"),
      pagesPerForma: abCount,
      embedPdf: (o.embedPdf !== false),
      colorMode: (o.colorOpts && o.colorOpts.mode) ? o.colorOpts.mode : "cmyk",
      marksInk: (o.marks && o.marks.marksInk) ? o.marks.marksInk : "auto",
      colorBoxes: (o.marks && o.marks.colorBoxes !== false),
      colorPos: (o.marks && o.marks.colorPos) ? o.marks.colorPos : "bottom_left",
      channels: (o.colorOpts && o.colorOpts.channels) ? o.colorOpts.channels : null,
      pressInfo: (o.marks && o.marks.pressInfo) ? String(o.marks.pressInfo).replace(/^\s+|\s+$/g, "") : "",
      sheetA: (o.plan && o.plan.sheetA) ? o.plan.sheetA : null,
      sheetB: (o.plan && o.plan.sheetB) ? o.plan.sheetB : null,
      totalPlaced: 0,
      savedFiles: []
    };

    return _ok("Prepared template (" + abCount + " slots).", [], {
      token: token,
      pagesPerForma: abCount,
      layoutTag: _artisFormaRun[token].layoutTag
    });
  } catch (e) {
    return _err("Prepare placement failed: " + e.message);
  }
}

function Artis_Forma_runSingleForma(opts) {
  var prevAlert = app.userInteractionLevel;
  var prevCrop = null;
  var prevPage = null;
  try {
    var o = opts || {};
    var ctx = _artisFormaRun[o.token];
    if (!ctx || !ctx.templateDoc) return _err("Invalid placement session token.");

    var doc = ctx.templateDoc;
    var pdfLayer = ctx.pdfLayer;
    var formaNum = parseInt(o.formaNum, 10) || 1;
    var totalFormas = parseInt(o.totalFormas, 10) || 1;
    var startPage = parseInt(o.startPage, 10) || 1;
    var endPage = parseInt(o.endPage, 10) || ctx.pagesPerForma;
    var clearAfterSave = !!o.clearAfterSave;

    app.activeDocument = doc;
    doc.activeLayer = pdfLayer;
    _formaClearLayer(pdfLayer);

    // Update Forma X-A / Forma X-B labels + Press Info line
    var regColor = _formaResolveMarksColor(doc, ctx.colorMode, ctx.marksInk, ctx.channels);
    var basePage = startPage - 1 + (formaNum - 1) * ctx.pagesPerForma;
    var fFirst = basePage + 1;
    var fLast = Math.min(endPage, basePage + ctx.pagesPerForma);

    try { _formaUpdateHorizontalLabel(doc.pageItems.getByName("Label_Forma_A"), "Forma " + formaNum + "-A", regColor); } catch (eLA) {}
    try { _formaUpdateHorizontalLabel(doc.pageItems.getByName("Label_Forma_B"), "Forma " + formaNum + "-B", regColor); } catch (eLB) {}

    var infoLine = ctx.jobName + " · Pgs " + fFirst + "-" + fLast + (ctx.pressInfo ? (" · " + ctx.pressInfo) : "");
    var ensureInfo = function (infoName, lblName) {
      try {
        _formaUpdateInfoLabel(doc.pageItems.getByName(infoName), infoLine, regColor);
      } catch (eMissing) {
        if (ctx.pressInfo) {
          try {
            var baseLbl = doc.pageItems.getByName(lblName);
            var mLayer = baseLbl.layer || doc.layers.getByName("Printing & Color Marks");
            var ntf = mLayer.textFrames.add();
            ntf.name = infoName;
            ntf.contents = infoLine;
            _formaApplySafeTextStyle(ntf, 7, regColor, false);
            ntf.left = (baseLbl.left + baseLbl.width * 0.5) - (ntf.width * 0.5);
            ntf.top = baseLbl.top - 12;
          } catch (eAdd) {}
        }
      }
    };
    ensureInfo("Info_Forma_A", "Label_Forma_A");
    ensureInfo("Info_Forma_B", "Label_Forma_B");

    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    var placedThisForma = 0;

    if (ctx.sourceType === "ai") {
      var srcDoc = _formaFindDocByName(ctx.sourceDocName);
      if (!srcDoc) return _err("Source .ai document no longer open: " + ctx.sourceDocName);
      for (var sAi = 1; sAi <= ctx.pagesPerForma; sAi++) {
        var targetPgAi = basePage + sAi;
        if (targetPgAi > endPage) continue;
        var abAi = doc.artboards[sAi - 1];
        var rotAi = 0;
        if (abAi.name.indexOf("[R-90]") !== -1) rotAi = -90;
        else if (abAi.name.indexOf("[R90]") !== -1) rotAi = 90;
        else if (abAi.name.indexOf("[R180]") !== -1) rotAi = 180;
        if (_formaCopyAiArtboardToSlot(srcDoc, targetPgAi, pdfLayer, abAi.artboardRect, rotAi)) {
          placedThisForma++;
        }
      }
    } else {
      var pdfFile = new File(ctx.pdfPath);
      if (!pdfFile.exists) return _err("PDF file not found: " + ctx.pdfPath);

      var pdfOptions = null;
      try { pdfOptions = app.preferences.PDFFileOptions; } catch (eP1) {
        try { pdfOptions = app.preferences.pdfFileOptions; } catch (eP2) {}
      }
      if (pdfOptions) {
        prevCrop = pdfOptions.pDFCropToBox;
        prevPage = pdfOptions.pageToOpen;
        pdfOptions.pDFCropToBox = PDFBoxType.PDFTRIMBOX;
      }

      for (var slot = 1; slot <= ctx.pagesPerForma; slot++) {
        var targetPdfPage = basePage + slot;
        if (targetPdfPage > endPage) continue;

        var abIndex = slot - 1;
        var ab = doc.artboards[abIndex];
        var abRect = ab.artboardRect;
        var rotAngle = 0;
        if (ab.name.indexOf("[R-90]") !== -1) rotAngle = -90;
        else if (ab.name.indexOf("[R90]") !== -1) rotAngle = 90;
        else if (ab.name.indexOf("[R180]") !== -1) rotAngle = 180;

        if (pdfOptions) pdfOptions.pageToOpen = targetPdfPage;
        doc.artboards.setActiveArtboardIndex(abIndex);

        var placedItem = pdfLayer.placedItems.add();
        placedItem.file = pdfFile;

        if (rotAngle !== 0) {
          placedItem.rotate(rotAngle, true, true, true, true, Transformation.CENTER);
        }

        var abW = abRect[2] - abRect[0];
        var abH = abRect[1] - abRect[3];
        placedItem.left = abRect[0] + (abW - placedItem.width) * 0.5;
        placedItem.top = abRect[1] - (abH - placedItem.height) * 0.5;
        placedThisForma++;
      }

      // Embed when checked OR when 1-Color Grayscale is active (required to recolor PDF contents to K-only)
      if (ctx.embedPdf || ctx.colorMode === "k1") {
        for (var ei = pdfLayer.placedItems.length - 1; ei >= 0; ei--) {
          try { pdfLayer.placedItems[ei].embed(); } catch (eEmb) {}
        }
      }
    }

    // 1-Color Grayscale Auto-Conversion on this Forma copy (master source untouched!)
    if (ctx.colorMode === "k1" && placedThisForma > 0) {
      _formaConvertLayerToGrayscale(doc, pdfLayer);
    }

    // Auto-Color Mode: detect actual active CMYK plates on this Forma & update ColorBoxes_A/B
    if (ctx.colorMode === "auto" && ctx.colorBoxes && placedThisForma > 0 && ctx.sheetA && ctx.sheetB) {
      try {
        var scanRect = [
          ctx.sheetA.x - 10,
          ctx.sheetA.y + 10,
          ctx.sheetB.x + ctx.sheetB.w + 10,
          ctx.sheetA.y - ctx.sheetA.h - 10
        ];
        var det = { hasC: false, hasM: false, hasY: false, hasK: false, hasRaster: false, spots: [], spotMap: {} };
        _regScanLayerPlates(pdfLayer, scanRect, det);
        var autoItems = [];
        if (det.hasRaster) {
          autoItems = _formaBuildSelectedColorItems("cmyk", null);
        } else {
          if (det.hasC) autoItems.push({ label: "C", c: 100, m: 0, y: 0, k: 0 });
          if (det.hasM) autoItems.push({ label: "M", c: 0, m: 100, y: 0, k: 0 });
          if (det.hasY) autoItems.push({ label: "Y", c: 0, m: 0, y: 100, k: 0 });
          if (det.hasK) autoItems.push({ label: "K", c: 0, m: 0, y: 0, k: 100 });
          if (!autoItems.length) autoItems = _formaBuildSelectedColorItems("cmyk", null);
        }
        var marksLyr = doc.layers.getByName("Printing & Color Marks");
        _formaDrawColorBoxesForSheet(marksLyr, "ColorBoxes_A", ctx.sheetA, ctx.colorPos, regColor, autoItems);
        _formaDrawColorBoxesForSheet(marksLyr, "ColorBoxes_B", ctx.sheetB, ctx.colorPos, regColor, autoItems);
      } catch (eAutoCol) {}
    }

    ctx.totalPlaced += placedThisForma;

    // Save Forma output file(s)
    var safePrefix = String(ctx.jobName || "").replace(/[^a-zA-Z0-9_\-]/g, "_").replace(/^_+|_+$/g, "");
    var baseName = (!safePrefix || safePrefix === "Forma")
      ? ("Forma_" + formaNum + "_" + ctx.layoutTag)
      : (safePrefix + "_Forma_" + formaNum + "_" + ctx.layoutTag);
    var savedPath = "";

    if (ctx.saveFormat === "ai" || ctx.saveFormat === "both") {
      var aiFile = new File(ctx.saveFolder + "/" + baseName + ".ai");
      var aiOpts = new IllustratorSaveOptions();
      aiOpts.embedICCProfile = true;
      doc.saveAs(aiFile, aiOpts);
      savedPath = aiFile.fsName;
      ctx.savedFiles.push(savedPath);
    }
    if (ctx.saveFormat === "pdf" || ctx.saveFormat === "both") {
      var outPdf = new File(ctx.saveFolder + "/" + baseName + ".pdf");
      var pOpts = new PDFSaveOptions();
      pOpts.preserveEditability = false;
      pOpts.optimization = true;
      doc.saveAs(outPdf, pOpts);
      savedPath = outPdf.fsName;
      ctx.savedFiles.push(savedPath);
    }

    if (clearAfterSave && ctx.saveFormat !== "open") {
      _formaClearLayer(pdfLayer);
    }

    return _ok(
      "Forma " + formaNum + "/" + totalFormas + " (" + placedThisForma + " pages).",
      [],
      { formaNum: formaNum, placed: placedThisForma, savedPath: savedPath }
    );
  } catch (e) {
    return _err("Forma placement error: " + e.message);
  } finally {
    app.userInteractionLevel = prevAlert;
    try {
      var po = app.preferences.PDFFileOptions;
      if (prevCrop !== null) po.pDFCropToBox = prevCrop;
      if (prevPage !== null) po.pageToOpen = prevPage;
    } catch (eRest) {}
  }
}

function Artis_Forma_finishPlacement(token, cancelled) {
  try {
    var ctx = token ? _artisFormaRun[token] : null;
    if (!ctx) return _ok(cancelled ? "Forma run cancelled." : "Done.");
    var doc = ctx.templateDoc;
    var totalPlaced = ctx.totalPlaced;
    var savedCount = ctx.savedFiles.length;
    var saveFolder = ctx.saveFolder;
    delete _artisFormaRun[token];

    if (doc) {
      try {
        app.activeDocument = doc;
        app.executeMenuCommand("fitall");
        _refocusDoc(doc);
      } catch (eFit) {}
    }

    if (cancelled) {
      return _ok("Cancelled after " + totalPlaced + " page(s).", [], { folder: saveFolder });
    }
    var msg = (ctx.saveFormat === "open")
      ? ("Placed " + totalPlaced + " page(s) onto Forma template.")
      : ("Saved " + savedCount + " Forma file(s) (" + totalPlaced + " pages).");
    return _ok(msg, [], { folder: saveFolder, savedCount: savedCount, totalPlaced: totalPlaced });
  } catch (e) {
    return _ok("Forma session finished.");
  }
}
