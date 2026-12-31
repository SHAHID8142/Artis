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

    // Quick plate scan of first 4 artboards (fast preview of active CMYK & Spot plates)
    var samplePlates = { hasC: false, hasM: false, hasY: false, hasK: false, hasRaster: false, spots: [], spotMap: {} };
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

    var spotList = [];
    for (var sp = 0; sp < samplePlates.spots.length; sp++) {
      spotList.push({ name: samplePlates.spots[sp].name, cmyk: samplePlates.spots[sp].cmykStr });
    }

    var warnings = [];
    if (mixed) {
      warnings.push("Mixed artboard sizes detected; using Artboard 1 (" + Math.round((w0 * 25.4 / 72) * 10) / 10 + "x" + Math.round((h0 * 25.4 / 72) * 10) / 10 + " mm) as trim reference.");
    }

    var docUnit = _formaDocUnit(doc);
    return _ok("Inspected .ai source (" + count + " artboards).", warnings, {
      docName: doc.name,
      docUnit: docUnit,
      pageCount: count,
      trimWMm: Math.round((w0 * 25.4 / 72) * 100) / 100,
      trimHMm: Math.round((h0 * 25.4 / 72) * 100) / 100,
      mixedSizes: mixed,
      detectedPlates: {
        c: !!samplePlates.hasC,
        m: !!samplePlates.hasM,
        y: !!samplePlates.hasY,
        k: !!samplePlates.hasK,
        spots: spotList
      }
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
  if (lyr.name === "ARTIS_MARGINS" || lyr.name === "ARTIS_MARKS" || lyr.name === "ARTIS_PROOF") return 0;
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

/* ----------------------------------------------------------------------------
 * 4B. 1-COLOR K-ONLY GRAYSCALE CONVERSION (NON-DESTRUCTIVE ON IMPOSED COPY)
 * -------------------------------------------------------------------------- */

function _formaColorToKOnly(col) {
  if (!col || col.typename === "NoColor") return null;
  var t = col.typename;
  var kPct = 0;
  if (t === "GrayColor") {
    kPct = col.gray;
  } else if (t === "RGBColor") {
    var lum = (0.299 * col.red + 0.587 * col.green + 0.114 * col.blue) / 255;
    kPct = (1 - lum) * 100;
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
    try {
      if (col.spot.colorType === ColorModel.REGISTRATION) return col;
    } catch (eR) {}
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

function _formaConvertGradientToKOnly(gradColor) {
  try {
    if (!gradColor || !gradColor.gradient || !gradColor.gradient.gradientStops) return;
    var stops = gradColor.gradient.gradientStops;
    for (var i = 0; i < stops.length; i++) {
      var kCol = _formaColorToKOnly(stops[i].color);
      if (kCol) stops[i].color = kCol;
    }
  } catch (e) {}
}

function _formaConvertItemToKOnly(item, rasterList) {
  if (!item || item.hidden) return;
  var t = item.typename;
  if (t === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) {
      _formaConvertItemToKOnly(item.pageItems[i], rasterList);
    }
  } else if (t === "CompoundPathItem") {
    for (var j = 0; j < item.pathItems.length; j++) {
      _formaConvertItemToKOnly(item.pathItems[j], rasterList);
    }
  } else if (t === "PathItem") {
    if (item.clipping || item.guides) return;
    try {
      if (item.filled && item.fillColor) {
        if (item.fillColor.typename === "GradientColor") {
          _formaConvertGradientToKOnly(item.fillColor);
        } else {
          var fk = _formaColorToKOnly(item.fillColor);
          if (fk) item.fillColor = fk;
        }
      }
    } catch (ef) {}
    try {
      if (item.stroked && item.strokeColor) {
        if (item.strokeColor.typename === "GradientColor") {
          _formaConvertGradientToKOnly(item.strokeColor);
        } else {
          var sk = _formaColorToKOnly(item.strokeColor);
          if (sk) item.strokeColor = sk;
        }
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

function _formaConvertGroupsToGrayscale(doc, groups) {
  if (!groups || groups.length === 0) return;
  var rasters = [];
  for (var i = 0; i < groups.length; i++) {
    _formaConvertItemToKOnly(groups[i], rasters);
  }
  if (rasters.length > 0) {
    try {
      doc.selection = null;
      for (var r = 0; r < rasters.length; r++) {
        try { rasters[r].selected = true; } catch (eSel) {}
      }
      if (doc.selection && doc.selection.length > 0) {
        app.executeMenuCommand("Colors7"); // Edit > Edit Colors > Convert to Grayscale
      }
      doc.selection = null;
    } catch (eGray) {}
  }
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
  return grp;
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
  var scaleRatio = (slot.scaleRatio && slot.scaleRatio > 0.01) ? slot.scaleRatio : 1;
  var trimW = slot.wPt / scaleRatio;
  var trimH = slot.hPt / scaleRatio;
  var unscaledBL = bL / scaleRatio;
  var unscaledBR = bR / scaleRatio;
  var unscaledBT = bT / scaleRatio;
  var unscaledBB = bB / scaleRatio;

  // Support 2-up reader spread splitting (left or right half of PDF page)
  var trimLeftInPlaced = placed.left + (pW - trimW) / 2;
  if (spreadHalf === "left") {
    trimLeftInPlaced = placed.left;
  } else if (spreadHalf === "right") {
    trimLeftInPlaced = placed.left + (pW / 2);
  }
  var trimTopInPlaced = placed.top - (pH - trimH) / 2;

  var clipW = trimW + unscaledBL + unscaledBR;
  var clipH = trimH + unscaledBT + unscaledBB;
  var clipRect = grp.pathItems.rectangle(trimTopInPlaced + unscaledBT, trimLeftInPlaced - unscaledBL, clipW, clipH);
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
  return grp;
}

function _formaResolveActivePlates(doc, abRect, sideGroups, colorOpts, sourceType) {
  var co = colorOpts || {};
  var mode = co.mode || "auto";
  var plates = { hasC: false, hasM: false, hasY: false, hasK: false, spots: [], spotMap: {} };

  if (mode === "k1") {
    plates.hasK = true;
    return plates;
  }
  if (mode === "cmyk") {
    plates.hasC = true; plates.hasM = true; plates.hasY = true; plates.hasK = true;
    return plates;
  }
  if (mode === "custom" || mode === "2color") {
    var ch = co.channels || {};
    plates.hasC = !!ch.c;
    plates.hasM = !!ch.m;
    plates.hasY = !!ch.y;
    plates.hasK = !!ch.k;
    if (!plates.hasC && !plates.hasM && !plates.hasY && !plates.hasK) plates.hasK = true;
    if (sourceType !== "pdf" && sourceType !== "eps" && sideGroups && sideGroups.length > 0) {
      var spotScan = _regDetectTargetPlates(doc, abRect, sideGroups);
      plates.spots = spotScan.spots || [];
    }
    return plates;
  }

  // Fast path: linked external PDF/EPS defaults to full 4-color CMYK unless embedded
  if (sourceType === "pdf" || sourceType === "eps") {
    plates.hasC = true; plates.hasM = true; plates.hasY = true; plates.hasK = true;
    return plates;
  }

  // Auto-detect exact used CMYK + Spot plates on this forma side
  return _regDetectTargetPlates(doc, abRect, sideGroups);
}

function _formaFormatDateStamp() {
  var d = new Date();
  var yr = d.getFullYear();
  var mo = d.getMonth() + 1;
  var dy = d.getDate();
  return yr + "-" + (mo < 10 ? "0" : "") + mo + "-" + (dy < 10 ? "0" : "") + dy;
}

function _formaFmtDim(pt, unit) {
  var u = (unit === "in") ? "in" : "mm";
  var v = (u === "in") ? (pt / 72) : (pt * 25.4 / 72);
  return (Math.round(v * 100) / 100) + "";
}

function _formaCollectSlotPagesText(slots) {
  var nums = [];
  for (var i = 0; i < slots.length; i++) {
    if (slots[i].page !== null && slots[i].page !== undefined) nums.push(slots[i].page);
  }
  if (nums.length === 0) return "Blank";
  nums.sort(function (a, b) { return a - b; });
  return nums.join(",");
}

function _formaDrawMarksForSide(doc, marksLayer, abRect, forma, sideName, markOpts, sideGroups, colorOpts, sourceType) {
  var mo = markOpts || {};
  var plates = _formaResolveActivePlates(doc, abRect, sideGroups, colorOpts, sourceType);
  var badgeItems = _regBuildBadgeItems(plates, true);

  // Marks ink policy:
  //   "registration" -> Always [Registration] swatch (prints on ALL separation plates)
  //   "k100"         -> Always pure K100
  //   "auto" (def)   -> True [Registration] on 4C CMYK or Spot jobs; pure K100 on 1C Gray; active CMYK composite on 2C/3C
  var marksInk = mo.marksInk || "auto";
  var regColor = _formaGetRegColor(doc);
  if (marksInk === "k100") {
    regColor = _makeCmyk(0, 0, 0, 100);
  } else if (marksInk !== "registration") {
    var allFour = plates.hasC && plates.hasM && plates.hasY && plates.hasK;
    var hasAny = plates.hasC || plates.hasM || plates.hasY || plates.hasK;
    if (hasAny && !allFour && plates.spots.length === 0) {
      regColor = _makeCmyk(
        plates.hasC ? 100 : 0,
        plates.hasM ? 100 : 0,
        plates.hasY ? 100 : 0,
        plates.hasK ? 100 : 0
      );
    }
  }

  var slots = (sideName === "back") ? forma.backSlots :
              ((sideName === "combined") ? forma.frontSlots.concat(forma.backSlots) : forma.frontSlots);
  var W = forma.sheetWPt;
  var H = forma.sheetHPt;
  var bb = forma.blockBoundsPt || { left: 18, bottom: forma.gripperBotPt || 18, right: W - 18, top: H - 18 };
  var blkL = abRect[0] + bb.left;
  var blkR = abRect[0] + bb.right;
  var blkB = abRect[3] + bb.bottom;
  var blkT = abRect[3] + bb.top;
  var blkCx = (blkL + blkR) * 0.5;
  var blkCy = (blkB + blkT) * 0.5;

  var wt = 0.25;
  var mLen = 10;
  var mOff = 6;

  // 1. Outer Trim / Crop Marks (L-Bracket Press style OR Split Crop)
  if (mo.cropMarks !== false) {
    var trimStyle = mo.cropStyle || "bracket";
    if (trimStyle === "bracket") {
      // Press-standard connected L-Brackets on outer imposed block corners
      _regCornerBracket(marksLayer, blkL - mOff, blkT + mOff, -1, 1, mLen, regColor, wt);
      _regCornerBracket(marksLayer, blkR + mOff, blkT + mOff, 1, 1, mLen, regColor, wt);
      _regCornerBracket(marksLayer, blkL - mOff, blkB - mOff, -1, -1, mLen, regColor, wt);
      _regCornerBracket(marksLayer, blkR + mOff, blkB - mOff, 1, -1, mLen, regColor, wt);
    } else {
      for (var i = 0; i < slots.length; i++) {
        var s = slots[i];
        var bx = _formaSlotBounds(abRect, s.xPt, s.yPt, s.wPt, s.hPt);
        _regCornerSplit(marksLayer, bx.left, bx.top, -1, 1, mOff, mLen, regColor, wt);
        _regCornerSplit(marksLayer, bx.right, bx.top, 1, 1, mOff, mLen, regColor, wt);
        _regCornerSplit(marksLayer, bx.left, bx.bottom, -1, -1, mOff, mLen, regColor, wt);
        _regCornerSplit(marksLayer, bx.right, bx.bottom, 1, -1, mOff, mLen, regColor, wt);
      }
    }
  }

  // 2. Middle Marks (Outer gap ticks + inner intersection crosses between columns & rows)
  if (mo.middleMarks !== false) {
    var midXs = forma.midXMarks || [];
    var midYs = forma.midYMarks || [];
    for (var mx = 0; mx < midXs.length; mx++) {
      var xPos = abRect[0] + midXs[mx].xPt;
      var isSpine = (midXs[mx].kind === "spine");
      // Top & bottom outer tick marks at every column divider
      _formaDrawLine(marksLayer, xPos, blkT + mOff, xPos, blkT + mOff + mLen, regColor, wt, isSpine);
      _formaDrawLine(marksLayer, xPos, blkB - mOff, xPos, blkB - mOff - mLen, regColor, wt, isSpine);
    }
    for (var my = 0; my < midYs.length; my++) {
      var yPos = abRect[3] + midYs[my].yPt;
      // Left & right outer tick marks at every row divider
      _formaDrawLine(marksLayer, blkL - mOff - mLen, yPos, blkL - mOff, yPos, regColor, wt, false);
      _formaDrawLine(marksLayer, blkR + mOff, yPos, blkR + mOff + mLen, yPos, regColor, wt, false);
      // Clean interior "+" cross ticks at every column x row gap intersection
      for (var mx2 = 0; mx2 < midXs.length; mx2++) {
        var ix = abRect[0] + midXs[mx2].xPt;
        _formaDrawLine(marksLayer, ix - 4, yPos, ix + 4, yPos, regColor, wt, false);
        _formaDrawLine(marksLayer, ix, yPos - 4, ix, yPos + 4, regColor, wt, false);
      }
    }
  }

  // 3. Sheet / Block Center Crosshair (+)
  if (mo.centerCross) {
    _formaDrawLine(marksLayer, blkCx - 7, blkCy, blkCx + 7, blkCy, regColor, 0.35, false);
    _formaDrawLine(marksLayer, blkCx, blkCy - 7, blkCx, blkCy + 7, regColor, 0.35, false);
    var cc = marksLayer.pathItems.ellipse(blkCy + 3.5, blkCx - 3.5, 7, 7);
    cc.filled = false;
    cc.stroked = true;
    cc.strokeColor = regColor;
    cc.strokeWidth = 0.25;
  }

  // 4. Outer Dashed Spine Fold Ticks (kept cleanly OUTSIDE live artwork — never prints across pages!)
  //    + Center Cut Line for Work & Turn
  if (mo.foldLines) {
    var foldSeen = {};
    for (var f = 0; f < slots.length; f++) {
      var sf = slots[f];
      if (sf.spineEdge === "left") {
        var fbx = _formaSlotBounds(abRect, sf.xPt, sf.yPt, sf.wPt, sf.hPt);
        var fk = String(Math.round(fbx.left * 10));
        if (!foldSeen[fk]) {
          foldSeen[fk] = true;
          _formaDrawLine(marksLayer, fbx.left, blkT + mOff, fbx.left, blkT + mOff + mLen + 3, regColor, 0.3, true);
          _formaDrawLine(marksLayer, fbx.left, blkB - mOff, fbx.left, blkB - mOff - mLen - 3, regColor, 0.3, true);
        }
      }
    }
    if (forma.centerCutXPt !== null && typeof forma.centerCutXPt === "number") {
      _formaDrawLine(marksLayer, abRect[0] + forma.centerCutXPt, blkT + mOff + mLen, abRect[0] + forma.centerCutXPt, blkB - mOff - mLen, regColor, 0.35, true);
    }
  }

  // 5. G▼P Gripper Mark (matches press reference)
  if (mo.gripperMark !== false) {
    var gpEdge = mo.gripperEdge || "bottom";
    var gpW = Math.min(110, Math.max(48, (blkR - blkL) * 0.18));
    if (gpEdge === "top") {
      _regDrawGripperMark(marksLayer, blkCx, blkT + mOff + 5, gpW, regColor, 0.4, true);
    } else {
      var gpY = Math.max(abRect[3] + 12, blkB - mOff - 4);
      _regDrawGripperMark(marksLayer, blkCx, gpY, gpW, regColor, 0.4, false);
    }
  }

  // 6. 4-Side Bullseye Registration Targets
  if (mo.regTargets) {
    _formaDrawRegTarget(marksLayer, blkCx, abRect[1] - 10, regColor);
    _formaDrawRegTarget(marksLayer, blkCx, abRect[3] + 10, regColor);
    _formaDrawRegTarget(marksLayer, abRect[0] + 10, blkCy, regColor);
    _formaDrawRegTarget(marksLayer, abRect[2] - 10, blkCy, regColor);
  }

  // 7. Stepped Spine Collation (Back-Step) Mark + Master Guide Bar
  if (mo.collation && forma.collationMark && sideName !== "back") {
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

  // 8. Side-Lay Guide Mark (Mirrored on Back)
  if (mo.sideLay) {
    var layOnLeft = (sideName === "back") ? (mo.sideLaySide !== "left") : (mo.sideLaySide === "left");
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

  // 9. Color Marks (Press-Standard [C][M][Y][K] + Spot Badges OR Tail Color Bar)
  var showColorBadges = (mo.colorBadges !== false);
  var colorPos = mo.colorMarkPos || "4corners";
  if (showColorBadges && badgeItems.length > 0) {
    var bSz = 9;
    var bGap = Math.max(1.2, bSz * 0.16);
    var stackH = badgeItems.length * bSz + (badgeItems.length - 1) * bGap;
    var leftBadgeX = Math.max(abRect[0] + bSz / 2 + 2, blkL - mOff - bSz / 2 - 2);
    var rightBadgeX = Math.min(abRect[2] - bSz / 2 - 2, blkR + mOff + bSz / 2 + 2);

    if (colorPos === "4corners" || colorPos === "top") {
      _regDrawCmykBadges(marksLayer, leftBadgeX, blkT, bSz, regColor, badgeItems);
      _regDrawCmykBadges(marksLayer, rightBadgeX, blkT, bSz, regColor, badgeItems);
    }
    if (colorPos === "4corners" || colorPos === "bottom") {
      _regDrawCmykBadges(marksLayer, leftBadgeX, blkB + stackH, bSz, regColor, badgeItems);
      _regDrawCmykBadges(marksLayer, rightBadgeX, blkB + stackH, bSz, regColor, badgeItems);
    }
    if (colorPos === "sides") {
      _regDrawCmykBadges(marksLayer, leftBadgeX, blkCy + stackH / 2, bSz, regColor, badgeItems);
      _regDrawCmykBadges(marksLayer, rightBadgeX, blkCy + stackH / 2, bSz, regColor, badgeItems);
    }
    if (colorPos === "tailbar" || mo.colorBar) {
      var barColors = [];
      if (plates.hasC) { barColors.push(_makeCmyk(100, 0, 0, 0)); barColors.push(_makeCmyk(40, 0, 0, 0)); }
      if (plates.hasM) { barColors.push(_makeCmyk(0, 100, 0, 0)); barColors.push(_makeCmyk(0, 40, 0, 0)); }
      if (plates.hasY) { barColors.push(_makeCmyk(0, 0, 100, 0)); barColors.push(_makeCmyk(0, 0, 40, 0)); }
      if (plates.hasK) { barColors.push(_makeCmyk(0, 0, 0, 100)); barColors.push(_makeCmyk(0, 0, 0, 50)); }
      for (var spb = 0; spb < plates.spots.length; spb++) {
        barColors.push(plates.spots[spb].fill);
      }
      if (barColors.length > 0) {
        var patchSz = 9;
        var barStartX = blkL + 16;
        var barTopY = Math.min(abRect[1] - 3, blkT + mOff + patchSz + 2);
        var count = Math.min(36, Math.floor(Math.max(patchSz, (blkR - blkL - 32)) / patchSz));
        for (var cb = 0; cb < count; cb++) {
          var pRect = marksLayer.pathItems.rectangle(barTopY, barStartX + cb * patchSz, patchSz, patchSz);
          pRect.filled = true;
          pRect.fillColor = barColors[cb % barColors.length];
          pRect.stroked = false;
        }
      }
    }
  }

  // 10. Full Forma & Print Information Slug + Custom Press Instructions + Separation Letters
  if (mo.slug !== false) {
    var plateSummary = [];
    for (var bi = 0; bi < badgeItems.length; bi++) {
      if (badgeItems[bi].spotInfo) {
        plateSummary.push(badgeItems[bi].spotInfo.name + " (" + badgeItems[bi].spotInfo.cmykStr + ")");
      } else {
        plateSummary.push(badgeItems[bi].ch);
      }
    }
    var uSlug = (mo.unit === "in") ? "in" : "mm";
    var shWStr = _formaFmtDim(W, uSlug);
    var shHStr = _formaFmtDim(H, uSlug);
    var trWStr = mo.trimWMm ? _formaFmtDim(mo.trimWMm * (72 / 25.4), uSlug) : "";
    var trHStr = mo.trimHMm ? _formaFmtDim(mo.trimHMm * (72 / 25.4), uSlug) : "";
    var trimInfo = (trWStr && trHStr) ? ("  |  Page: " + trWStr + "x" + trHStr + " " + uSlug) : "";
    var folioList = _formaCollectSlotPagesText(slots);
    var line1 = (mo.jobName || "ArtisForma") +
      "  |  Forma " + forma.formaNumber + "/" + (mo.totalFormas || 1) + " (" + (forma.signatureSize || (slots.length * 2)) + "p)" +
      "  |  " + sideName.toUpperCase() +
      "  |  Folios: [" + folioList + "]" +
      trimInfo +
      "  |  Sheet: " + shWStr + "x" + shHStr + " " + uSlug +
      "  |  " + (mo.direction || "LTR").toUpperCase() +
      "  |  " + _formaFormatDateStamp();

    var pressNotesStr = mo.pressNotes ? String(mo.pressNotes).replace(/^\s+|\s+$/g, "") : "";
    var line2 = (pressNotesStr ? ("Press Info: " + pressNotesStr + "  |  ") : "") +
      "Plates: " + plateSummary.join(" ");

    var slugTxt = marksLayer.textFrames.add();
    slugTxt.contents = line1 + "\r" + line2;
    slugTxt.textRange.characterAttributes.size = 6.2;
    slugTxt.textRange.characterAttributes.leading = 7.6;
    slugTxt.textRange.characterAttributes.fillColor = regColor;
    slugTxt.left = abRect[0] + 14;
    slugTxt.top = abRect[3] + 18;

    var sepX = slugTxt.left + slugTxt.width + 10;
    for (var sl = 0; sl < badgeItems.length; sl++) {
      var stf = marksLayer.textFrames.add();
      stf.contents = badgeItems[sl].ch;
      stf.textRange.characterAttributes.size = 8;
      stf.textRange.characterAttributes.fillColor = badgeItems[sl].fill;
      stf.left = sepX + sl * 12;
      stf.top = abRect[3] + 14;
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
    var colorOpts = p.colorOpts || { mode: "auto" };

    app.activeDocument = targetDoc;
    var placedGroups = [];

    if (p.sourceType === "pdf" || p.sourceType === "eps") {
      var extFile = new File(p.pdfPath);
      if (!extFile.exists) return _err("Source file not found: " + p.pdfPath);

      app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
      var isPdf = (p.sourceType === "pdf");
      var pdfOpts = null;
      if (isPdf) {
        pdfOpts = app.preferences.PDFFileOptions;
        prevBox = pdfOpts.pDFCropToBox;
        prevPdfPage = pdfOpts.pageToOpen;
        pdfOpts.pDFCropToBox = PDFBoxType.PDFTRIMBOX;
      }

      // When 1-Color Grayscale is requested on external PDF/EPS, embed on the imposed copy so Illustrator can convert every vector/image inside to K-only Grayscale (source file untouched!)
      var effectiveEmbed = !!p.embedPdf || (colorOpts.mode === "k1");

      for (var i = 0; i < slots.length; i++) {
        var sl = slots[i];
        if (sl.page === null) continue;
        var mapped = (isPdf && p.pdfPageMap) ? p.pdfPageMap[String(sl.page)] : { pdfPage: sl.page, spreadHalf: "full" };
        if (!mapped) continue;
        if (isPdf && pdfOpts) pdfOpts.pageToOpen = mapped.pdfPage;
        var pgExt = _formaPlaceSlotFromPdf(extFile, mapped.pdfPage, mapped.spreadHalf, targetDoc, ctx.pagesLayer, abRect, sl, effectiveEmbed);
        if (pgExt) placedGroups.push(pgExt);
      }
    } else {
      var srcDoc = _formaFindDocByName(ctx.sourceDocName);
      if (!srcDoc) return _err("Source .ai document no longer open: " + ctx.sourceDocName);
      for (var j = 0; j < slots.length; j++) {
        var sj = slots[j];
        if (sj.page === null) continue;
        var pgAi = _formaPlaceSlotFromAi(srcDoc, sj.page, targetDoc, ctx.pagesLayer, abRect, sj);
        if (pgAi) placedGroups.push(pgAi);
      }
    }

    // 1-Color K Auto-Grayscale conversion on the imposed copy (master file stays untouched!)
    if (colorOpts.mode === "k1" && placedGroups.length > 0) {
      app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
      _formaConvertGroupsToGrayscale(targetDoc, placedGroups);
    }

    _formaDrawMarksForSide(targetDoc, ctx.marksLayer, abRect, forma, sideName, p.marks || {}, placedGroups, colorOpts, p.sourceType);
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
