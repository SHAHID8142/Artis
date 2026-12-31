/* ============================================================================
 * ARTIS FORMA SETTING (SIGNATURE IMPOSITION) — STRICT ES3 EXTENDSCRIPT ENGINE
 * Namespace: Artis_Forma_*
 * ========================================================================== */

var _artisFormaDocs = {};

/* ----------------------------------------------------------------------------
 * 1. SHARED Y-UP COORDINATE & REGISTRATION SWATCH HELPERS
 * -------------------------------------------------------------------------- */

function _formaSlotBounds(abRect, xPt, yPt, wPt, hPt) {
  // abRect = [abL, abT, abR, abB] in Illustrator Y-up coordinates
  // xPt, yPt are measured from bottom-left of sheet (Y-up)
  var left = abRect[0] + xPt;
  var bottom = abRect[3] + yPt;
  var top = bottom + hPt;
  var right = left + wPt;
  return { left: left, top: top, right: right, bottom: bottom, width: wPt, height: hPt };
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
    var regSpot = doc.spots.getByName("[Registration]");
    var sc2 = new SpotColor();
    sc2.spot = regSpot;
    sc2.tint = 100;
    return sc2;
  } catch (e2) {}
  return _makeCmyk(100, 100, 100, 100);
}

function _formaDrawLine(layer, x1, y1, x2, y2, color, weight, dashed) {
  var p = layer.pathItems.add();
  p.setEntirePath([[x1, y1], [x2, y2]]);
  p.filled = false;
  p.stroked = true;
  p.strokeColor = color;
  p.strokeWidth = weight || 0.25;
  if (dashed) {
    p.strokeDashes = [4, 3];
  }
  return p;
}

function _formaDrawRegTarget(layer, cx, cy, regColor) {
  var r = 4.5;
  var c = layer.pathItems.ellipse(cy + r, cx - r, r * 2, r * 2);
  c.filled = false;
  c.stroked = true;
  c.strokeColor = regColor;
  c.strokeWidth = 0.25;
  _formaDrawLine(layer, cx - r - 2, cy, cx + r + 2, cy, regColor, 0.25, false);
  _formaDrawLine(layer, cx, cy - r - 2, cx, cy + r + 2, regColor, 0.25, false);
}

/* ----------------------------------------------------------------------------
 * 2. INSPECT ACTIVE .AI SOURCE DOCUMENT
 * -------------------------------------------------------------------------- */

function Artis_Forma_inspectSource() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a multi-artboard .ai document first (or choose External PDF).");

    var count = doc.artboards.length;
    var ab0 = doc.artboards[0].artboardRect;
    var w0 = ab0[2] - ab0[0];
    var h0 = ab0[1] - ab0[3];
    var mixed = false;

    for (var i = 1; i < count; i++) {
      var ab = doc.artboards[i].artboardRect;
      var wi = ab[2] - ab[0];
      var hi = ab[1] - ab[3];
      if (Math.abs(wi - w0) > 1.5 || Math.abs(hi - h0) > 1.5) {
        mixed = true;
        break;
      }
    }

    var warnings = [];
    if (mixed) {
      warnings.push("Mixed artboard sizes detected; using Artboard 1 (" + Math.round((w0 * 25.4 / 72) * 10) / 10 + "x" + Math.round((h0 * 25.4 / 72) * 10) / 10 + " mm) as trim reference.");
    }

    return _ok("Inspected .ai source (" + count + " artboards).", warnings, {
      docName: doc.name,
      pageCount: count,
      trimWMm: Math.round((w0 * 25.4 / 72) * 100) / 100,
      trimHMm: Math.round((h0 * 25.4 / 72) * 100) / 100,
      mixedSizes: mixed
    });
  } catch (e) {
    return _err("Could not inspect .ai document: " + e.message);
  }
}

/* ----------------------------------------------------------------------------
 * 3. BEGIN BATCH DOCUMENT (NON-DESTRUCTIVE NEW CMYK DOC)
 * -------------------------------------------------------------------------- */

function Artis_Forma_beginBatch(batchOpts) {
  try {
    var o = batchOpts || {};
    var boards = o.artboards || [];
    if (boards.length === 0) return _err("No artboards in batch.");

    var sourceDocName = (app.documents.length > 0 && o.sourceType === "ai") ? app.activeDocument.name : "";
    var b0 = boards[0];
    var newDoc = app.documents.add(DocumentColorSpace.CMYK, Math.max(72, b0.wPt), Math.max(72, b0.hPt));

    // Compute 2D grid bounding box and center it on Illustrator's (0, 0) canvas origin
    // so multi-forma batches stay strictly inside Illustrator's [-8191, +8191] pt limits
    var minX = boards[0].xPt;
    var maxX = boards[0].xPt + boards[0].wPt;
    var maxY = boards[0].yPt;
    var minY = boards[0].yPt - boards[0].hPt;
    for (var g = 1; g < boards.length; g++) {
      var bg = boards[g];
      if (bg.xPt < minX) minX = bg.xPt;
      if (bg.xPt + bg.wPt > maxX) maxX = bg.xPt + bg.wPt;
      if (bg.yPt > maxY) maxY = bg.yPt;
      if (bg.yPt - bg.hPt < minY) minY = bg.yPt - bg.hPt;
    }
    var offX = -((minX + maxX) * 0.5);
    var offY = -((minY + maxY) * 0.5);

    // Position artboards in centered 2D grid (Y-up)
    newDoc.artboards[0].artboardRect = [b0.xPt + offX, b0.yPt + offY, b0.xPt + b0.wPt + offX, b0.yPt - b0.hPt + offY];
    newDoc.artboards[0].name = "F" + b0.formaNumber + "_" + b0.side;

    for (var i = 1; i < boards.length; i++) {
      var bi = boards[i];
      var ab = newDoc.artboards.add([bi.xPt + offX, bi.yPt + offY, bi.xPt + bi.wPt + offX, bi.yPt - bi.hPt + offY]);
      ab.name = "F" + bi.formaNumber + "_" + bi.side;
    }

    var pagesLayer = newDoc.layers[0];
    pagesLayer.name = "ARTIS_PAGES";

    var marksLayer = newDoc.layers.add();
    marksLayer.name = "ARTIS_FORMA_MARKS";
    marksLayer.move(pagesLayer, ElementPlacement.PLACEBEFORE);

    var token = "forma_" + (new Date().getTime());
    _artisFormaDocs[token] = {
      targetDoc: newDoc,
      sourceDocName: sourceDocName,
      pagesLayer: pagesLayer,
      marksLayer: marksLayer
    };

    return _ok("Created batch document (" + boards.length + " sheet artboards).", [], {
      token: token,
      docName: newDoc.name
    });
  } catch (e) {
    return _err("Begin batch failed: " + e.message);
  }
}

/* ----------------------------------------------------------------------------
 * 4. PLACE SINGLE FORMA SIDE + PRESS/BINDERY MARKS
 * -------------------------------------------------------------------------- */

function _formaItemIntersectsRect(item, rect) {
  try {
    if (item.guides || item.hidden || item.locked) return false;
    var b = item.geometricBounds;
    return (b[2] >= rect[0]) && (b[0] <= rect[2]) && (b[1] >= rect[3]) && (b[3] <= rect[1]);
  } catch (e) {
    return false;
  }
}

function _formaFindDocByName(name) {
  for (var i = 0; i < app.documents.length; i++) {
    if (app.documents[i].name === name) return app.documents[i];
  }
  return null;
}

function _formaCopyLayerItemsToGroup(lyr, searchRect, grp) {
  var count = 0;
  if (!lyr || !lyr.visible || lyr.locked) return 0;
  for (var p = lyr.pageItems.length - 1; p >= 0; p--) {
    var it = lyr.pageItems[p];
    if (_formaItemIntersectsRect(it, searchRect)) {
      try {
        it.duplicate(grp, ElementPlacement.PLACEATBEGINNING);
        count++;
      } catch (dupErr) {}
    }
  }
  if (lyr.layers && lyr.layers.length > 0) {
    for (var s = lyr.layers.length - 1; s >= 0; s--) {
      count += _formaCopyLayerItemsToGroup(lyr.layers[s], searchRect, grp);
    }
  }
  return count;
}

function _formaPlaceSlotFromAi(srcDoc, pageNum, targetDoc, pagesLayer, abRect, slot) {
  var srcIdx = pageNum - 1;
  if (srcIdx < 0 || srcIdx >= srcDoc.artboards.length) return;

  var srcAb = srcDoc.artboards[srcIdx].artboardRect;
  var bleedMax = Math.max(slot.bleedPt.outer, slot.bleedPt.head, slot.bleedPt.foot);
  var searchRect = [srcAb[0] - bleedMax, srcAb[1] + bleedMax, srcAb[2] + bleedMax, srcAb[3] - bleedMax];

  var grp = pagesLayer.groupItems.add();
  var itemsCopied = 0;
  for (var l = srcDoc.layers.length - 1; l >= 0; l--) {
    itemsCopied += _formaCopyLayerItemsToGroup(srcDoc.layers[l], searchRect, grp);
  }
  if (itemsCopied === 0) {
    grp.remove();
    return;
  }

  // Create local Trim + Per-Edge Bleed clipping mask BEFORE rotation
  var bL = (slot.spineEdge === "left") ? slot.bleedPt.spine : slot.bleedPt.outer;
  var bR = (slot.spineEdge === "right") ? slot.bleedPt.spine : slot.bleedPt.outer;
  var bT = (slot.rotation === 180) ? slot.bleedPt.foot : slot.bleedPt.head;
  var bB = (slot.rotation === 180) ? slot.bleedPt.head : slot.bleedPt.foot;

  var clipW = (srcAb[2] - srcAb[0]) + bL + bR;
  var clipH = (srcAb[1] - srcAb[3]) + bT + bB;
  var clipLeft = srcAb[0] - bL;
  var clipTop = srcAb[1] + bT;

  var clipRect = grp.pathItems.rectangle(clipTop, clipLeft, clipW, clipH);
  clipRect.filled = false;
  clipRect.stroked = false;
  clipRect.clipping = true;
  clipRect.move(grp, ElementPlacement.PLACEATBEGINNING);
  grp.clipped = true;

  var scalePct = (slot.scaleRatio && Math.abs(slot.scaleRatio - 1) > 0.002) ? (slot.scaleRatio * 100) : 100;
  if (scalePct !== 100) {
    grp.resize(scalePct, scalePct, true, true, true, true, scalePct, Transformation.CENTER);
  }

  var totalAngle = (slot.rotation || 0) + (slot.bottlingDeg || 0);
  if (Math.abs(totalAngle) > 0.001) {
    grp.rotate(totalAngle, true, true, true, true, Transformation.CENTER);
  }

  // Position using CLIPPING PATH'S geometricBounds (never group.left / group.top)
  var targetBox = _formaSlotBounds(abRect, slot.xPt, slot.yPt, slot.wPt, slot.hPt);
  var cb = clipRect.geometricBounds;
  if (slot.rotation === 90 || slot.rotation === 270) {
    grp.translate(((targetBox.left + targetBox.right) / 2) - ((cb[0] + cb[2]) / 2), ((targetBox.top + targetBox.bottom) / 2) - ((cb[1] + cb[3]) / 2));
  } else {
    var desiredClipLeft = targetBox.left - ((slot.rotation === 180) ? bR : bL);
    var desiredClipTop = targetBox.top + ((slot.rotation === 180) ? bB : bT);
    grp.translate(desiredClipLeft - cb[0], desiredClipTop - cb[1]);
  }
}

function _formaPlaceSlotFromPdf(pdfFile, pageNum, spreadHalf, targetDoc, pagesLayer, abRect, slot, embedPdf) {
  var grp = pagesLayer.groupItems.add();
  var placed = grp.placedItems.add();
  placed.file = pdfFile;

  // Position placed PDF at origin then mask with Trim + Per-Edge Bleed
  var bL = (slot.spineEdge === "left") ? slot.bleedPt.spine : slot.bleedPt.outer;
  var bR = (slot.spineEdge === "right") ? slot.bleedPt.spine : slot.bleedPt.outer;
  var bT = (slot.rotation === 180) ? slot.bleedPt.foot : slot.bleedPt.head;
  var bB = (slot.rotation === 180) ? slot.bleedPt.head : slot.bleedPt.foot;

  var pW = placed.width;
  var pH = placed.height;
  var trimW = slot.wPt;
  var trimH = slot.hPt;

  // Support 2-up reader spread splitting (left or right half of PDF page)
  var trimLeftInPlaced = placed.left + (pW - trimW) / 2;
  if (spreadHalf === "left") {
    trimLeftInPlaced = placed.left;
  } else if (spreadHalf === "right") {
    trimLeftInPlaced = placed.left + (pW / 2);
  }
  var trimTopInPlaced = placed.top - (pH - trimH) / 2;

  var clipW = trimW + bL + bR;
  var clipH = trimH + bT + bB;
  var clipRect = grp.pathItems.rectangle(trimTopInPlaced + bT, trimLeftInPlaced - bL, clipW, clipH);
  clipRect.filled = false;
  clipRect.stroked = false;
  clipRect.clipping = true;
  clipRect.move(grp, ElementPlacement.PLACEATBEGINNING);
  grp.clipped = true;

  if (embedPdf) {
    try { placed.embed(); } catch (embErr) {}
  }

  var scalePct = (slot.scaleRatio && Math.abs(slot.scaleRatio - 1) > 0.002) ? (slot.scaleRatio * 100) : 100;
  if (scalePct !== 100) {
    grp.resize(scalePct, scalePct, true, true, true, true, scalePct, Transformation.CENTER);
  }

  var totalAngle = (slot.rotation || 0) + (slot.bottlingDeg || 0);
  if (Math.abs(totalAngle) > 0.001) {
    grp.rotate(totalAngle, true, true, true, true, Transformation.CENTER);
  }

  var targetBox = _formaSlotBounds(abRect, slot.xPt, slot.yPt, slot.wPt, slot.hPt);
  var cb = clipRect.geometricBounds;
  if (slot.rotation === 90 || slot.rotation === 270) {
    grp.translate(((targetBox.left + targetBox.right) / 2) - ((cb[0] + cb[2]) / 2), ((targetBox.top + targetBox.bottom) / 2) - ((cb[1] + cb[3]) / 2));
  } else {
    var desiredClipLeft = targetBox.left - ((slot.rotation === 180) ? bR : bL);
    var desiredClipTop = targetBox.top + ((slot.rotation === 180) ? bB : bT);
    grp.translate(desiredClipLeft - cb[0], desiredClipTop - cb[1]);
  }
}

function _formaDrawMarksForSide(doc, marksLayer, abRect, forma, sideName, markOpts) {
  var regColor = _formaGetRegColor(doc);
  var slots = (sideName === "back") ? forma.backSlots :
              ((sideName === "combined") ? forma.frontSlots.concat(forma.backSlots) : forma.frontSlots);
  var W = forma.sheetWPt;
  var H = forma.sheetHPt;

  // 1. Crop / Trim Marks around slots
  if (markOpts.cropMarks) {
    var mLen = 9;
    var mOff = 6;
    for (var i = 0; i < slots.length; i++) {
      var s = slots[i];
      var bx = _formaSlotBounds(abRect, s.xPt, s.yPt, s.wPt, s.hPt);
      _formaDrawLine(marksLayer, bx.left - mOff - mLen, bx.top, bx.left - mOff, bx.top, regColor, 0.25, false);
      _formaDrawLine(marksLayer, bx.left, bx.top + mOff, bx.left, bx.top + mOff + mLen, regColor, 0.25, false);
      _formaDrawLine(marksLayer, bx.right + mOff, bx.top, bx.right + mOff + mLen, bx.top, regColor, 0.25, false);
      _formaDrawLine(marksLayer, bx.right, bx.top + mOff, bx.right, bx.top + mOff + mLen, regColor, 0.25, false);
      _formaDrawLine(marksLayer, bx.left - mOff - mLen, bx.bottom, bx.left - mOff, bx.bottom, regColor, 0.25, false);
      _formaDrawLine(marksLayer, bx.left, bx.bottom - mOff, bx.left, bx.bottom - mOff - mLen, regColor, 0.25, false);
      _formaDrawLine(marksLayer, bx.right + mOff, bx.bottom, bx.right + mOff + mLen, bx.bottom, regColor, 0.25, false);
      _formaDrawLine(marksLayer, bx.right, bx.bottom - mOff, bx.right, bx.bottom - mOff - mLen, regColor, 0.25, false);
    }
  }

  // 2. Dashed Spine Fold Lines & Center Cut Line
  if (markOpts.foldLines) {
    for (var f = 0; f < slots.length; f++) {
      var sf = slots[f];
      if (sf.spineEdge === "left") {
        var fbx = _formaSlotBounds(abRect, sf.xPt, sf.yPt, sf.wPt, sf.hPt);
        _formaDrawLine(marksLayer, fbx.left, fbx.bottom - 4, fbx.left, fbx.top + 4, regColor, 0.25, true);
      }
    }
    if (forma.centerCutXPt !== null && typeof forma.centerCutXPt === "number") {
      _formaDrawLine(marksLayer, abRect[0] + forma.centerCutXPt, abRect[3], abRect[0] + forma.centerCutXPt, abRect[1], regColor, 0.35, true);
    }
  }

  // 3. 4-Side Registration Targets
  if (markOpts.regTargets) {
    _formaDrawRegTarget(marksLayer, abRect[0] + W / 2, abRect[1] - 10, regColor);
    _formaDrawRegTarget(marksLayer, abRect[0] + W / 2, abRect[3] + 10, regColor);
    _formaDrawRegTarget(marksLayer, abRect[0] + 10, abRect[3] + H / 2, regColor);
    _formaDrawRegTarget(marksLayer, abRect[2] - 10, abRect[3] + H / 2, regColor);
  }

  // 4. Stepped Spine Collation (Back-Step) Mark + Master Guide Bar
  if (markOpts.collation && forma.collationMark && sideName !== "back") {
    var cm = forma.collationMark;
    var cmX = abRect[0] + cm.xPt - 2.5;
    var masterBar = marksLayer.pathItems.rectangle(abRect[3] + cm.masterBarYTopPt, cmX, 5, Math.max(4, cm.masterBarYTopPt - cm.masterBarYBotPt));
    masterBar.filled = true;
    masterBar.fillColor = regColor;
    masterBar.stroked = false;

    var stepTick = marksLayer.pathItems.rectangle(abRect[3] + cm.tickYTopPt, cmX, 5, Math.max(4, cm.tickYTopPt - cm.tickYBotPt));
    stepTick.filled = true;
    stepTick.fillColor = regColor;
    stepTick.stroked = false;
  }

  // 5. Side-Lay Guide Mark (Mirrored on Back)
  if (markOpts.sideLay) {
    var layOnLeft = (sideName === "back") ? (markOpts.sideLaySide !== "left") : (markOpts.sideLaySide === "left");
    var layY = abRect[3] + forma.gripperBotPt + H * 0.15;
    var tri = marksLayer.pathItems.add();
    var lx = layOnLeft ? abRect[0] : abRect[2];
    var dir = layOnLeft ? 1 : -1;
    tri.setEntirePath([[lx, layY - 6], [lx + dir * 8, layY], [lx, layY + 6]]);
    tri.closed = true;
    tri.filled = true;
    tri.fillColor = regColor;
    tri.stroked = false;
  }

  // 6. Color-Separated Plate Slug + Tail-Edge CMYK Color Bar
  if (markOpts.slug) {
    var slugTxt = marksLayer.textFrames.add();
    slugTxt.contents = (markOpts.jobName || "ArtisForma") + "  |  Forma " + forma.formaNumber + " of " + markOpts.totalFormas +
      "  |  " + sideName.toUpperCase() + "  |  " + (markOpts.direction || "LTR").toUpperCase();
    slugTxt.textRange.characterAttributes.size = 7;
    slugTxt.textRange.characterAttributes.fillColor = regColor;
    slugTxt.left = abRect[0] + 18;
    slugTxt.top = abRect[3] + 12;

    var sepLetters = [
      { ch: "C", col: _makeCmyk(100, 0, 0, 0) },
      { ch: "M", col: _makeCmyk(0, 100, 0, 0) },
      { ch: "Y", col: _makeCmyk(0, 0, 100, 0) },
      { ch: "K", col: _makeCmyk(0, 0, 0, 100) }
    ];
    for (var sl = 0; sl < sepLetters.length; sl++) {
      var stf = marksLayer.textFrames.add();
      stf.contents = sepLetters[sl].ch;
      stf.textRange.characterAttributes.size = 8;
      stf.textRange.characterAttributes.fillColor = sepLetters[sl].col;
      stf.left = slugTxt.left + slugTxt.width + 12 + sl * 11;
      stf.top = abRect[3] + 13;
    }
  }

  if (markOpts.colorBar) {
    var barColors = [
      _makeCmyk(100, 0, 0, 0), _makeCmyk(40, 0, 0, 0),
      _makeCmyk(0, 100, 0, 0), _makeCmyk(0, 40, 0, 0),
      _makeCmyk(0, 0, 100, 0), _makeCmyk(0, 0, 40, 0),
      _makeCmyk(0, 0, 0, 100), _makeCmyk(0, 0, 0, 50),
      _makeCmyk(100, 100, 0, 0), _makeCmyk(100, 0, 100, 0), _makeCmyk(0, 100, 100, 0),
      _makeCmyk(50, 40, 40, 0)
    ];
    var patchSz = 10;
    var barStartX = abRect[0] + 24;
    var barTopY = abRect[1] - 4;
    var count = Math.min(36, Math.floor((W - 48) / patchSz));
    for (var cb = 0; cb < count; cb++) {
      var pRect = marksLayer.pathItems.rectangle(barTopY, barStartX + cb * patchSz, patchSz, patchSz);
      pRect.filled = true;
      pRect.fillColor = barColors[cb % barColors.length];
      pRect.stroked = false;
    }
  }
}

function Artis_Forma_placeFormaSide(payload) {
  var prevAlert = app.userInteractionLevel;
  var prevBox = null;
  var prevPdfPage = null;
  try {
    var p = payload || {};
    var ctx = _artisFormaDocs[p.token];
    if (!ctx || !ctx.targetDoc) return _err("Invalid forma batch token.");

    var targetDoc = ctx.targetDoc;
    var abIdx = parseInt(p.artboardIndex, 10) || 0;
    var abRect = targetDoc.artboards[abIdx].artboardRect;
    var forma = p.forma;
    var sideName = p.side || "front";
    var slots = (sideName === "back") ? forma.backSlots :
                ((sideName === "combined") ? forma.frontSlots.concat(forma.backSlots) : forma.frontSlots);

    app.activeDocument = targetDoc;

    if (p.sourceType === "pdf") {
      var pdfFile = new File(p.pdfPath);
      if (!pdfFile.exists) return _err("Source PDF not found: " + p.pdfPath);

      app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
      var pdfOpts = app.preferences.PDFFileOptions;
      prevBox = pdfOpts.pDFCropToBox;
      prevPdfPage = pdfOpts.pageToOpen;
      pdfOpts.pDFCropToBox = PDFBoxType.PDFTRIMBOX;

      for (var i = 0; i < slots.length; i++) {
        var sl = slots[i];
        if (sl.page === null) continue;
        var mapped = p.pdfPageMap ? p.pdfPageMap[String(sl.page)] : { pdfPage: sl.page, spreadHalf: "full" };
        if (!mapped) continue;
        pdfOpts.pageToOpen = mapped.pdfPage;
        _formaPlaceSlotFromPdf(pdfFile, mapped.pdfPage, mapped.spreadHalf, targetDoc, ctx.pagesLayer, abRect, sl, !!p.embedPdf);
      }
    } else {
      var srcDoc = _formaFindDocByName(ctx.sourceDocName);
      if (!srcDoc) return _err("Source .ai document no longer open: " + ctx.sourceDocName);
      for (var j = 0; j < slots.length; j++) {
        var sj = slots[j];
        if (sj.page === null) continue;
        _formaPlaceSlotFromAi(srcDoc, sj.page, targetDoc, ctx.pagesLayer, abRect, sj);
      }
    }

    _formaDrawMarksForSide(targetDoc, ctx.marksLayer, abRect, forma, sideName, p.marks || {});
    return _ok("Placed Forma " + forma.formaNumber + " (" + sideName + ").");
  } catch (e) {
    return _err("Place forma failed: " + e.message);
  } finally {
    app.userInteractionLevel = prevAlert;
    try {
      if (prevBox !== null) app.preferences.PDFFileOptions.pDFCropToBox = prevBox;
      if (prevPdfPage !== null) app.preferences.PDFFileOptions.pageToOpen = prevPdfPage;
    } catch (rErr) {}
  }
}

function Artis_Forma_finalizeBatch(token) {
  try {
    var ctx = _artisFormaDocs[token];
    if (!ctx || !ctx.targetDoc) return _err("Invalid forma batch token.");
    ctx.marksLayer.locked = true;
    app.activeDocument = ctx.targetDoc;
    _refocusDoc(ctx.targetDoc);
    delete _artisFormaDocs[token];
    return _ok("Forma imposition complete (" + ctx.targetDoc.name + ").");
  } catch (e) {
    return _err("Finalize forma failed: " + e.message);
  }
}

function Artis_Forma_cancelBatch(token) {
  try {
    var ctx = token ? _artisFormaDocs[token] : null;
    if (ctx) {
      try { if (ctx.marksLayer) ctx.marksLayer.locked = true; } catch (e1) {}
      delete _artisFormaDocs[token];
    }
    return _ok("Forma imposition cancelled.");
  } catch (e) {
    return _ok("Forma imposition cancelled.");
  }
}
