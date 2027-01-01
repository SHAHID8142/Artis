/* ============================================================================
 * ARTIS REGISTRATIONS — PRESS & FINISHING MARKS ENGINE (Strict ES3)
 * Matches real offset press standards: L-Bracket & Split cuts, 4-corner bold
 * outlined CMYK/Spot badges, G▼P Gripper mark, Center +, Dotted/Dashed Creases,
 * Bullseyes, Color Bar & Press Details with unified Mark Distance control.
 * Namespace: Artis_Reg_*
 * ========================================================================== */

function _regUnitToPt(val, unit) {
  var n = Number(val) || 0;
  if (unit === "mm") return n * (72 / 25.4);
  if (unit === "cm") return n * (72 / 2.54);
  if (unit === "in") return n * 72;
  return n;
}

function _regPtToUnit(pt, unit) {
  if (unit === "mm") return pt * (25.4 / 72);
  if (unit === "cm") return pt * (2.54 / 72);
  if (unit === "in") return pt / 72;
  return pt;
}

function _regApplyFontSafe(tf, sizePt, color, bold) {
  var ca = tf.textRange.characterAttributes;
  ca.size = sizePt;
  ca.fillColor = color;
  var candidates = bold
    ? ["Helvetica-Bold", "Arial-BoldMT", "MyriadPro-Bold", "HelveticaNeue-Bold", "ArialMT"]
    : ["Helvetica", "ArialMT", "MyriadPro-Regular", "HelveticaNeue"];
  for (var i = 0; i < candidates.length; i++) {
    try {
      ca.textFont = app.textFonts.getByName(candidates[i]);
      return;
    } catch (eF) {}
  }
}

function _regGetColor(doc, colorKind, spotName, fallbackCmyk) {
  if (colorKind === "k100") return _makeCmyk(0, 0, 0, 100);
  if (colorKind === "cyan") return _makeCmyk(100, 0, 0, 0);
  if (colorKind === "magenta") return _makeCmyk(0, 100, 0, 0);
  if (colorKind === "white") return _makeCmyk(0, 0, 0, 0);
  if (colorKind === "spot" && spotName) {
    try {
      var sp = doc.spots.getByName(spotName);
      var sc = new SpotColor();
      sc.spot = sp;
      sc.tint = 100;
      return sc;
    } catch (e1) {
      try {
        var nsp = doc.spots.add();
        nsp.name = spotName;
        nsp.colorType = ColorModel.SPOT;
        nsp.color = fallbackCmyk || _makeCmyk(0, 100, 0, 0);
        var sc2 = new SpotColor();
        sc2.spot = nsp;
        sc2.tint = 100;
        return sc2;
      } catch (e2) {
        return fallbackCmyk || _makeCmyk(0, 100, 0, 0);
      }
    }
  }
  try {
    for (var i = 0; i < doc.spots.length; i++) {
      if (doc.spots[i].colorType === ColorModel.REGISTRATION) {
        var rsc = new SpotColor();
        rsc.spot = doc.spots[i];
        rsc.tint = 100;
        return rsc;
      }
    }
  } catch (e3) {}
  try {
    var rs = doc.spots.getByName("[Registration]");
    var rsc2 = new SpotColor();
    rsc2.spot = rs;
    rsc2.tint = 100;
    return rsc2;
  } catch (e4) {}
  return _makeCmyk(100, 100, 100, 100);
}

function _regLine(layer, x1, y1, x2, y2, color, wt, dashArr, overprint) {
  var p = layer.pathItems.add();
  p.setEntirePath([[x1, y1], [x2, y2]]);
  p.filled = false;
  p.stroked = true;
  p.strokeColor = color;
  p.strokeWidth = wt || 0.25;
  if (dashArr && dashArr.length) p.strokeDashes = dashArr;
  if (overprint) {
    try { p.strokeOverprint = true; } catch (eOv) {}
  }
  return p;
}

function _regCornerSplit(layer, x, y, dxSign, dySign, gap, len, color, wt) {
  _regLine(layer, x + dxSign * gap, y, x + dxSign * (gap + len), y, color, wt, null, false);
  _regLine(layer, x, y + dySign * gap, x, y + dySign * (gap + len), color, wt, null, false);
}

// Connected L-Bracket corner mark (matches press reference: ┘ └ ┐ ┌)
function _regCornerBracket(layer, x, y, dxSign, dySign, len, color, wt) {
  var p = layer.pathItems.add();
  p.setEntirePath([
    [x + dxSign * len, y],
    [x, y],
    [x, y + dySign * len]
  ]);
  p.filled = false;
  p.stroked = true;
  p.strokeColor = color;
  p.strokeWidth = wt || 0.25;
  return p;
}

function _regBullseye(layer, cx, cy, r, color, wt) {
  var c = layer.pathItems.ellipse(cy + r, cx - r, r * 2, r * 2);
  c.filled = false;
  c.stroked = true;
  c.strokeColor = color;
  c.strokeWidth = wt || 0.25;
  _regLine(layer, cx - r - 2.5, cy, cx + r + 2.5, cy, color, wt, null, false);
  _regLine(layer, cx, cy - r - 2.5, cx, cy + r + 2.5, color, wt, null, false);
}

// Smart Plate & Spot Color Detector (skips all non-artwork Artis utility layers)
function _regRecordColor(c, plates) {
  if (!c || c.typename === "NoColor") return;
  if (c.typename === "GradientColor" && c.gradient) {
    var stops = c.gradient.gradientStops;
    for (var i = 0; i < stops.length; i++) _regRecordColor(stops[i].color, plates);
    return;
  }
  if (c.typename === "SpotColor" && c.spot) {
    try {
      if (c.spot.colorType === ColorModel.REGISTRATION) return;
    } catch (eR) {}
    var sName = String(c.spot.name || "Spot");
    if (sName === "[Registration]" || sName === "ARTIS_CREASE" || sName === "ARTIS_PERF" || sName === "ARTIS_DIECUT") return;
    if (!plates.spotMap[sName]) {
      var cm = _toCmykColor(c.spot.color);
      var cmykStr = cm
        ? ("C" + Math.round(cm.cyan) + " M" + Math.round(cm.magenta) + " Y" + Math.round(cm.yellow) + " K" + Math.round(cm.black))
        : "Spot";
      var sc = new SpotColor();
      sc.spot = c.spot;
      sc.tint = 100;
      plates.spotMap[sName] = true;
      plates.spots.push({ name: sName, spot: c.spot, cmykStr: cmykStr, fill: sc });
    }
    return;
  }
  var cmVal = _toCmykColor(c);
  if (!cmVal) return;
  if (cmVal.cyan > 0.1) plates.hasC = true;
  if (cmVal.magenta > 0.1) plates.hasM = true;
  if (cmVal.yellow > 0.1) plates.hasY = true;
  if (cmVal.black > 0.1) plates.hasK = true;
}

function _regScanItemPlates(item, plates) {
  // Read-only plate scan: intentionally includes locked visible artwork on artboard
  if (!item || item.hidden || item.guides) return;
  var t = item.typename;
  if (t === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) _regScanItemPlates(item.pageItems[i], plates);
  } else if (t === "CompoundPathItem") {
    for (var j = 0; j < item.pathItems.length; j++) _regScanItemPlates(item.pathItems[j], plates);
  } else if (t === "PathItem") {
    if (item.filled) _regRecordColor(item.fillColor, plates);
    if (item.stroked) _regRecordColor(item.strokeColor, plates);
  } else if (t === "TextFrame") {
    try {
      // Fast textRanges scan (50x faster than character-by-character on large text blocks)
      var trs = item.textRanges;
      if (trs && trs.length > 0) {
        var step = (trs.length > 250) ? Math.ceil(trs.length / 250) : 1;
        for (var k = 0; k < trs.length; k += step) {
          var ca = trs[k].characterAttributes;
          if (ca.fillColor) _regRecordColor(ca.fillColor, plates);
          if (ca.strokeColor) _regRecordColor(ca.strokeColor, plates);
        }
      } else {
        var ca0 = item.textRange.characterAttributes;
        if (ca0.fillColor) _regRecordColor(ca0.fillColor, plates);
        if (ca0.strokeColor) _regRecordColor(ca0.strokeColor, plates);
      }
    } catch (e1) {}
  } else if (t === "RasterItem") {
    plates.hasRaster = true;
    var rcs = _artisGetRasterColorSpace(item);
    if (rcs === "grayscale") {
      plates.hasK = true;
    } else {
      plates.hasC = true; plates.hasM = true; plates.hasY = true; plates.hasK = true;
    }
  } else if (t === "PlacedItem" || t === "MeshItem" || t === "PluginItem" || t === "SymbolItem") {
    if (t === "PlacedItem") plates.hasRaster = true;
    // Linked assets, meshes, plugins & symbols can use all 4 process plates — never falsely drop a plate
    plates.hasC = true; plates.hasM = true; plates.hasY = true; plates.hasK = true;
  }
}

function _regRectIntersects(a, b) {
  return (a[2] >= b[0]) && (a[0] <= b[2]) && (a[1] >= b[3]) && (a[3] <= b[1]);
}

function _regScanLayerPlates(layer, rect, plates) {
  if (!layer || !layer.visible || layer.template) return;
  var lName = String(layer.name || "");
  if (lName === "ARTIS_MARKS" || lName === "ARTIS_MARGINS" || lName === "ARTIS_PROOF" || lName === "Page Numbers") return;
  for (var p = 0; p < layer.pageItems.length; p++) {
    var it = layer.pageItems[p];
    try {
      if (_regRectIntersects(_regItemBounds(it), rect)) {
        _regScanItemPlates(it, plates);
      }
    } catch (eI) {}
  }
  if (layer.layers && layer.layers.length > 0) {
    for (var s = 0; s < layer.layers.length; s++) {
      _regScanLayerPlates(layer.layers[s], rect, plates);
    }
  }
}

function _regDetectTargetPlates(doc, rect, scopeItems) {
  var plates = { hasC: false, hasM: false, hasY: false, hasK: false, hasRaster: false, spots: [], spotMap: {} };
  if (scopeItems && scopeItems.length > 0) {
    for (var s = 0; s < scopeItems.length; s++) _regScanItemPlates(scopeItems[s], plates);
  } else {
    for (var l = 0; l < doc.layers.length; l++) {
      _regScanLayerPlates(doc.layers[l], rect, plates);
    }
  }
  if (!plates.hasC && !plates.hasM && !plates.hasY && !plates.hasK && plates.spots.length === 0) {
    plates.hasC = true; plates.hasM = true; plates.hasY = true; plates.hasK = true;
  }
  return plates;
}

function _regBuildBadgeItems(plates, smartPlates) {
  var items = [];
  if (!smartPlates) {
    items.push({ ch: "C", fill: _makeCmyk(100, 0, 0, 0) });
    items.push({ ch: "M", fill: _makeCmyk(0, 100, 0, 0) });
    items.push({ ch: "Y", fill: _makeCmyk(0, 0, 100, 0) });
    items.push({ ch: "K", fill: _makeCmyk(0, 0, 0, 100) });
  } else {
    if (plates.hasC) items.push({ ch: "C", fill: _makeCmyk(100, 0, 0, 0) });
    if (plates.hasM) items.push({ ch: "M", fill: _makeCmyk(0, 100, 0, 0) });
    if (plates.hasY) items.push({ ch: "Y", fill: _makeCmyk(0, 0, 100, 0) });
    if (plates.hasK) items.push({ ch: "K", fill: _makeCmyk(0, 0, 0, 100) });
  }
  for (var s = 0; s < plates.spots.length; s++) {
    items.push({ ch: "S" + (s + 1), fill: plates.spots[s].fill, spotInfo: plates.spots[s] });
  }
  return items;
}

// Rounded [C][M][Y][K] + Spot vertical badge stack with bold optically centered outlined letters
function _regDrawCmykBadges(layer, xCenter, yTop, badgeSz, borderColor, badgeItems, outlineText) {
  if (!badgeItems || badgeItems.length === 0) return;
  var white = _makeCmyk(0, 0, 0, 0);
  var gap = Math.max(1.0, badgeSz * 0.16);
  var rad = Math.max(1.0, badgeSz * 0.22);
  var xLeft = xCenter - badgeSz * 0.5;

  for (var i = 0; i < badgeItems.length; i++) {
    var topY = yTop - i * (badgeSz + gap);
    var boxCy = topY - badgeSz * 0.5;
    var r = layer.pathItems.roundedRectangle(topY, xLeft, badgeSz, badgeSz, rad, rad);
    r.filled = true;
    r.fillColor = badgeItems[i].fill;
    r.stroked = true;
    r.strokeColor = borderColor;
    r.strokeWidth = Math.max(0.35, badgeSz * 0.08);

    var tf = layer.textFrames.add();
    tf.contents = badgeItems[i].ch;
    var fSize = (badgeItems[i].ch.length > 1) ? (badgeSz * 0.54) : (badgeSz * 0.72);
    _regApplyFontSafe(tf, fSize, white, true);

    if (outlineText === true) {
      try {
        var outGrp = tf.createOutline();
        var gb = outGrp.geometricBounds;
        var gCx = (gb[0] + gb[2]) * 0.5;
        var gCy = (gb[1] + gb[3]) * 0.5;
        outGrp.translate(xCenter - gCx, boxCy - gCy);
        continue;
      } catch (eOutB) {}
    }
    tf.left = xCenter - tf.width * 0.5;
    tf.top = topY - (badgeSz - tf.height) * 0.5 - (badgeSz * 0.05);
  }
}

// Gripper Mark: ———— G ▼ P ———— (matches reference Image 2 & Registrattion_sample.pdf)
function _regDrawGripperMark(layer, cx, yLine, lineW, regColor, wt, isTop, outlineText) {
  var halfW = lineW * 0.5;
  var dir = isTop ? 1 : -1;
  _regLine(layer, cx - halfW, yLine, cx + halfW, yLine, regColor, Math.max(0.4, wt), null, false);

  var stemLen = 4;
  var arrowH = 6.5;
  var arrowHalfW = 3.2;
  _regLine(layer, cx, yLine, cx, yLine + dir * stemLen, regColor, Math.max(0.4, wt), null, false);

  var tipY = yLine + dir * (stemLen + arrowH);
  var baseY = yLine + dir * stemLen;
  var arrow = layer.pathItems.add();
  arrow.setEntirePath([
    [cx, tipY],
    [cx - arrowHalfW, baseY - dir * 1.2],
    [cx, baseY + dir * 1.4],
    [cx + arrowHalfW, baseY - dir * 1.2]
  ]);
  arrow.closed = true;
  arrow.filled = true;
  arrow.fillColor = regColor;
  arrow.stroked = false;

  var labelCy = yLine + dir * (stemLen + arrowH * 0.42);
  var gTf = layer.textFrames.add();
  gTf.contents = "G";
  _regApplyFontSafe(gTf, 7.5, regColor, true);
  var pTf = layer.textFrames.add();
  pTf.contents = "P";
  _regApplyFontSafe(pTf, 7.5, regColor, true);

  if (outlineText === true) {
    try {
      var gOut = gTf.createOutline();
      var gbG = gOut.geometricBounds;
      gOut.translate((cx - arrowHalfW - 2.6) - gbG[2], labelCy - ((gbG[1] + gbG[3]) * 0.5));
      var pOut = pTf.createOutline();
      var gbP = pOut.geometricBounds;
      pOut.translate((cx + arrowHalfW + 2.6) - gbP[0], labelCy - ((gbP[1] + gbP[3]) * 0.5));
      return;
    } catch (eOutG) {}
  }

  gTf.left = cx - arrowHalfW - gTf.width - 2.5;
  gTf.top = isTop ? (yLine + arrowH + 3) : (yLine - 1.5);
  pTf.left = cx + arrowHalfW + 2.5;
  pTf.top = gTf.top;
}

function _regItemBounds(item) {
  try {
    if (item.typename === "GroupItem" && item.clipped) {
      for (var i = 0; i < item.pathItems.length; i++) {
        if (item.pathItems[i].clipping) return item.pathItems[i].geometricBounds;
      }
    }
  } catch (e1) {}
  return item.geometricBounds;
}

function _regCombinedBounds(sel) {
  var left = Infinity, top = -Infinity, right = -Infinity, bottom = Infinity;
  for (var i = 0; i < sel.length; i++) {
    var b = _regItemBounds(sel[i]);
    if (b[0] < left) left = b[0];
    if (b[1] > top) top = b[1];
    if (b[2] > right) right = b[2];
    if (b[3] < bottom) bottom = b[3];
  }
  return [left, top, right, bottom];
}

function _regDrawOnRect(doc, layer, rect, o, targetLabel, scopeItems) {
  var L = rect[0], T = rect[1], R = rect[2], B = rect[3];
  var W = R - L;
  var H = T - B;
  if (W <= 0 || H <= 0) return;

  var unit = o.unit || "mm";
  var wt = Math.max(0.1, Number(o.strokePt) || 0.25);
  var cutLen = Math.max(3, _regUnitToPt(o.cutLen, unit));
  var rawDist = (o.markDist !== undefined) ? o.markDist : o.cutOffset;
  var cutOff = Math.max(0, _regUnitToPt(rawDist, unit));
  var bleedPt = (o.bleedEnabled) ? Math.max(0, _regUnitToPt(o.bleed, unit)) : 0;
  var gap = o.bleedEnabled ? Math.max(cutOff, bleedPt + 1.5) : cutOff;
  var outlineText = !!o.outlineText;

  var smartPlates = (o.smartPlates !== false);
  var plates = _regDetectTargetPlates(doc, rect, scopeItems);
  var badgeItems = _regBuildBadgeItems(plates, smartPlates);

  // Plate-saving registration ink:
  // - Pure 1-Spot job (0 process inks, 1 spot) -> pure 100% Spot ink (1 CTP plate instead of 5!)
  // - Process subset (e.g. K-only or 3-color CMY with K=0%) -> exact active process channels only!
  var regColor = _regGetColor(doc, "registration", null, null);
  var hasAnyProcess = plates.hasC || plates.hasM || plates.hasY || plates.hasK;
  var allFourProcess = plates.hasC && plates.hasM && plates.hasY && plates.hasK;
  if (smartPlates && !hasAnyProcess && plates.spots.length === 1) {
    regColor = plates.spots[0].fill;
  } else if (smartPlates && hasAnyProcess && !allFourProcess && plates.spots.length === 0) {
    regColor = _makeCmyk(
      plates.hasC ? 100 : 0,
      plates.hasM ? 100 : 0,
      plates.hasY ? 100 : 0,
      plates.hasK ? 100 : 0
    );
  }
  var cutColor = (o.cutColor === "k100") ? _makeCmyk(0, 0, 0, 100) : regColor;
  var creaseColor = _regGetColor(doc, o.creaseColor || "spot", "ARTIS_CREASE", _makeCmyk(0, 100, 0, 0));

  var hasBottomGripper = (o.gripperEnabled && (o.gripperEdge || "bottom") === "bottom");
  var hasTopGripper = (o.gripperEnabled && o.gripperEdge === "top");
  var sheetCx = (L + R) * 0.5;
  var sheetCy = (T + B) * 0.5;

  // 1. Cutting / Trim Marks (L-Bracket press style or Split Corners + manual X x Y Cut Grid)
  if (o.cutEnabled) {
    var style = o.cutStyle || "bracket";
    var cutX = Math.max(1, Math.min(50, parseInt(o.cutX, 10) || 1));
    var cutY = Math.max(1, Math.min(50, parseInt(o.cutY, 10) || 1));
    var cutGapPt = Math.max(0, _regUnitToPt(o.cutGap, unit));

    if (style === "bracket") {
      // Connected L-Bracket corners matching press reference
      _regCornerBracket(layer, L - gap, T + gap, -1, 1, cutLen, cutColor, wt);
      _regCornerBracket(layer, R + gap, T + gap, 1, 1, cutLen, cutColor, wt);
      _regCornerBracket(layer, L - gap, B - gap, -1, -1, cutLen, cutColor, wt);
      _regCornerBracket(layer, R + gap, B - gap, 1, -1, cutLen, cutColor, wt);
    } else {
      _regCornerSplit(layer, L, T, -1, 1, gap, cutLen, cutColor, wt);
      _regCornerSplit(layer, R, T, 1, 1, gap, cutLen, cutColor, wt);
      _regCornerSplit(layer, L, B, -1, -1, gap, cutLen, cutColor, wt);
      _regCornerSplit(layer, R, B, 1, -1, gap, cutLen, cutColor, wt);
    }

    if (cutX > 1) {
      var effGapX = cutGapPt;
      var cellW = (W - (cutX - 1) * effGapX) / cutX;
      if (cellW <= 0.5) {
        effGapX = 0;
        cellW = W / cutX;
      }
      for (var cxIdx = 1; cxIdx < cutX; cxIdx++) {
        var xLeft = L + cxIdx * cellW + (cxIdx - 1) * effGapX;
        var xRight = xLeft + effGapX;
        var isCenterL = Math.abs(xLeft - sheetCx) < 2;
        var isCenterR = Math.abs(xRight - sheetCx) < 2;

        if (!(hasTopGripper && isCenterL)) {
          _regLine(layer, xLeft, T + gap, xLeft, T + gap + cutLen, cutColor, wt, null, false);
        }
        if (!(hasBottomGripper && isCenterL)) {
          _regLine(layer, xLeft, B - gap, xLeft, B - gap - cutLen, cutColor, wt, null, false);
        }
        if (style === "full_box") _regLine(layer, xLeft, B, xLeft, T, cutColor, wt, null, false);

        if (effGapX > 0.01) {
          if (!(hasTopGripper && isCenterR)) {
            _regLine(layer, xRight, T + gap, xRight, T + gap + cutLen, cutColor, wt, null, false);
          }
          if (!(hasBottomGripper && isCenterR)) {
            _regLine(layer, xRight, B - gap, xRight, B - gap - cutLen, cutColor, wt, null, false);
          }
          if (style === "full_box") _regLine(layer, xRight, B, xRight, T, cutColor, wt, null, false);
        }
      }
    }

    if (cutY > 1) {
      var effGapY = cutGapPt;
      var cellH = (H - (cutY - 1) * effGapY) / cutY;
      if (cellH <= 0.5) {
        effGapY = 0;
        cellH = H / cutY;
      }
      for (var cyIdx = 1; cyIdx < cutY; cyIdx++) {
        var yTop = T - cyIdx * cellH - (cyIdx - 1) * effGapY;
        var yBot = yTop - effGapY;
        _regLine(layer, L - gap, yTop, L - gap - cutLen, yTop, cutColor, wt, null, false);
        _regLine(layer, R + gap, yTop, R + gap + cutLen, yTop, cutColor, wt, null, false);
        if (style === "full_box") _regLine(layer, L, yTop, R, yTop, cutColor, wt, null, false);
        if (effGapY > 0.01) {
          _regLine(layer, L - gap, yBot, L - gap - cutLen, yBot, cutColor, wt, null, false);
          _regLine(layer, R + gap, yBot, R + gap + cutLen, yBot, cutColor, wt, null, false);
          if (style === "full_box") _regLine(layer, L, yBot, R, yBot, cutColor, wt, null, false);
        }
      }
    }

    if (style === "corners_center") {
      if (!hasTopGripper) _regLine(layer, sheetCx, T + gap, sheetCx, T + gap + cutLen, cutColor, wt, null, false);
      if (!hasBottomGripper) _regLine(layer, sheetCx, B - gap, sheetCx, B - gap - cutLen, cutColor, wt, null, false);
      _regLine(layer, L - gap, sheetCy, L - gap - cutLen, sheetCy, cutColor, wt, null, false);
      _regLine(layer, R + gap, sheetCy, R + gap + cutLen, sheetCy, cutColor, wt, null, false);
    } else if (style === "full_box") {
      var box = layer.pathItems.rectangle(T, L, W, H);
      box.filled = false;
      box.stroked = true;
      box.strokeColor = cutColor;
      box.strokeWidth = wt;
    }
  }

  // 2. Bleed Marks & Guide
  if (o.bleedEnabled && bleedPt > 0) {
    var bTickGap = Math.max(1.5, gap - bleedPt);
    _regCornerSplit(layer, L - bleedPt, T + bleedPt, -1, 1, bTickGap, cutLen * 0.7, cutColor, wt);
    _regCornerSplit(layer, R + bleedPt, T + bleedPt, 1, 1, bTickGap, cutLen * 0.7, cutColor, wt);
    _regCornerSplit(layer, L - bleedPt, B - bleedPt, -1, -1, bTickGap, cutLen * 0.7, cutColor, wt);
    _regCornerSplit(layer, R + bleedPt, B - bleedPt, 1, -1, bTickGap, cutLen * 0.7, cutColor, wt);

    if (o.bleedGuide) {
      var bGuide = layer.pathItems.rectangle(T + bleedPt, L - bleedPt, W + bleedPt * 2, H + bleedPt * 2);
      bGuide.filled = false;
      bGuide.stroked = false;
      bGuide.guides = true;
    }
  }

  // 3. Finishing Lines: Crease / Perforation / Die-Cut / Fold (each line can carry its own spot type!)
  if (o.creaseEnabled && o.creases && o.creases.length > 0) {
    var cStyle = o.creaseStyle || "ticks";
    var defDash = (o.creaseDash === "dotted") ? [1.2, 2] : ((o.creaseDash === "long") ? [6, 3] : [3, 2]);
    var defKind = o.creaseColor || "spot";
    var colorPerf = null;
    var colorDie = null;
    var colorCyan = null;
    for (var ci = 0; ci < o.creases.length; ci++) {
      var cr = o.creases[ci];
      if (!cr) continue;
      var lineKind = cr.kind || defKind;
      var lineCol = creaseColor;
      var lineDash = defDash;
      if (lineKind === "perf") {
        if (!colorPerf) colorPerf = _regGetColor(doc, "spot", "ARTIS_PERF", _makeCmyk(100, 0, 0, 0));
        lineCol = colorPerf;
        lineDash = [1.2, 2.0];
      } else if (lineKind === "diecut") {
        if (!colorDie) colorDie = _regGetColor(doc, "spot", "ARTIS_DIECUT", _makeCmyk(0, 100, 100, 0));
        lineCol = colorDie;
        lineDash = null; // Solid overprint die-cut rule
      } else if (lineKind === "registration" || lineKind === "fold") {
        lineCol = regColor;
      } else if (lineKind === "cyan") {
        if (!colorCyan) colorCyan = _makeCmyk(100, 0, 0, 0);
        lineCol = colorCyan;
      }
      var isPct = (cr.mode === "pct");
      if (cr.axis === "V") {
        var dx = isPct ? (W * (Math.max(0, Math.min(100, Number(cr.val) || 0)) / 100)) : _regUnitToPt(cr.val, unit);
        var cx = L + dx;
        var hitCenter = Math.abs(cx - sheetCx) < 2;
        if (cStyle === "ticks" || cStyle === "both") {
          if (!(hasTopGripper && hitCenter)) {
            _regLine(layer, cx, T + gap, cx, T + gap + cutLen, lineCol, wt, lineDash, true);
          }
          if (!(hasBottomGripper && hitCenter)) {
            _regLine(layer, cx, B - gap, cx, B - gap - cutLen, lineCol, wt, lineDash, true);
          }
        }
        if (cStyle === "dashed" || cStyle === "both") {
          _regLine(layer, cx, B, cx, T, lineCol, wt, lineDash, true);
        }
      } else if (cr.axis === "H") {
        var dy = isPct ? (H * (Math.max(0, Math.min(100, Number(cr.val) || 0)) / 100)) : _regUnitToPt(cr.val, unit);
        var cy = T - dy;
        if (cStyle === "ticks" || cStyle === "both") {
          _regLine(layer, L - gap, cy, L - gap - cutLen, cy, lineCol, wt, lineDash, true);
          _regLine(layer, R + gap, cy, R + gap + cutLen, cy, lineCol, wt, lineDash, true);
        }
        if (cStyle === "dashed" || cStyle === "both") {
          _regLine(layer, L, cy, R, cy, lineCol, wt, lineDash, true);
        }
      }
    }
  }

  // 4. 4-Corner Rounded Active Plate [C][M][Y][K] + Spot Badges (auto-scales on short cards to prevent overlap!)
  var badgeMode = o.cmykBadges || "4corners";
  var usedBadgeW = 0;
  if (badgeMode !== "off" && badgeItems.length > 0) {
    var bSz = Math.max(5.5, Math.min(10.5, cutLen * 0.55));
    var nBadges = badgeItems.length;
    function calcStackH(sz) {
      return sz * nBadges + Math.max(1.0, sz * 0.16) * (nBadges - 1);
    }
    var stackH = calcStackH(bSz);
    var singleCentered = false;
    if (badgeMode === "4corners" && H < (stackH * 2 + 16)) {
      // Auto-shrink badge size smoothly down to 4.5pt to fit; if still too tight, place 1 centered stack per side
      var availHalf = Math.max(10, (H - 16) * 0.5);
      var fitSz = availHalf / (nBadges + 0.16 * (nBadges - 1));
      if (fitSz >= 4.5) {
        bSz = Math.min(bSz, fitSz);
        stackH = calcStackH(bSz);
      } else {
        bSz = Math.max(4.5, Math.min(bSz, (H - 6) / (nBadges + 0.16 * (nBadges - 1))));
        stackH = calcStackH(bSz);
        singleCentered = true;
      }
    }
    usedBadgeW = bSz;
    var badgeHalfOff = o.cutEnabled ? Math.max(cutLen * 0.5, bSz * 0.5 + 1.5) : (bSz * 0.5 + 1.5);
    var leftBadgeX = L - gap - badgeHalfOff;
    var rightBadgeX = R + gap + badgeHalfOff;
    if (singleCentered) {
      var midTopY = sheetCy + stackH * 0.5;
      _regDrawCmykBadges(layer, leftBadgeX, midTopY, bSz, regColor, badgeItems, outlineText);
      _regDrawCmykBadges(layer, rightBadgeX, midTopY, bSz, regColor, badgeItems, outlineText);
    } else {
      if (badgeMode === "4corners" || badgeMode === "top2") {
        _regDrawCmykBadges(layer, leftBadgeX, T - 4, bSz, regColor, badgeItems, outlineText);
        _regDrawCmykBadges(layer, rightBadgeX, T - 4, bSz, regColor, badgeItems, outlineText);
      }
      if (badgeMode === "4corners" || badgeMode === "bottom2") {
        _regDrawCmykBadges(layer, leftBadgeX, B + stackH + 4, bSz, regColor, badgeItems, outlineText);
        _regDrawCmykBadges(layer, rightBadgeX, B + stackH + 4, bSz, regColor, badgeItems, outlineText);
      }
    }
  }

  // 5. Gripper Mark (———— G ▼ P ————) aligned cleanly on the Mark Dist band!
  var gLineW = Math.max(46, Math.min(136, W * 0.22));
  if (o.gripperEnabled) {
    var gY = hasTopGripper ? (T + gap) : (B - gap);
    _regDrawGripperMark(layer, sheetCx, gY, gLineW, regColor, wt, hasTopGripper, outlineText);
  }

  // 5b. Sheetfed Offset Side-Lay Guide Mark (Operator / Drive Side bar + inward pointer at ~1/3 from gripper)
  var sideLay = o.sideLay || "off";
  if (sideLay === "left" || sideLay === "right") {
    var slBarH = Math.max(9, Math.min(16, H * 0.08));
    var slBarW = 3.2;
    // Place ~30% up from bottom gripper (or 30% down from top gripper) so it stays clear of corner badges & center Y ticks!
    var slCy = hasTopGripper ? (T - Math.max(36, H * 0.30)) : (B + Math.max(36, H * 0.30));
    if (H < 90) slCy = sheetCy;
    var isLeftLay = (sideLay === "left");
    var slEdgeX = isLeftLay ? (L - gap - 1.5) : (R + gap + 1.5);
    var slBarLeft = isLeftLay ? (slEdgeX - slBarW) : slEdgeX;
    var slRect = layer.pathItems.rectangle(slCy + slBarH * 0.5, slBarLeft, slBarW, slBarH);
    slRect.filled = true;
    slRect.fillColor = regColor;
    slRect.stroked = false;

    // Small inward-pointing triangle right beside the solid lay bar
    var triBaseX = isLeftLay ? (slBarLeft - 1.2) : (slBarLeft + slBarW + 1.2);
    var triTipX = isLeftLay ? (slBarLeft - 5.2) : (slBarLeft + slBarW + 5.2);
    var tri = layer.pathItems.add();
    tri.setEntirePath([
      [triBaseX, slCy],
      [triTipX, slCy + 3.0],
      [triTipX, slCy - 3.0]
    ]);
    tri.closed = true;
    tri.filled = true;
    tri.fillColor = regColor;
    tri.stroked = false;
  }

  // 6. Sheet Center Crosshair (+)
  if (o.centerCross) {
    var crossR = Math.max(6, cutLen * 0.6);
    _regLine(layer, sheetCx - crossR, sheetCy, sheetCx + crossR, sheetCy, regColor, wt, null, false);
    _regLine(layer, sheetCx, sheetCy - crossR, sheetCx, sheetCy + crossR, regColor, wt, null, false);
  }

  // 7. Bullseye Registration Targets (optional — avoids corner bracket overlap)
  if (o.regEnabled) {
    var rSize = Math.max(2.5, _regUnitToPt(o.regSize, unit) * 0.5);
    var rOff = gap + Math.max(cutLen * 0.65, rSize + 3);
    var rPlace = o.regPlace || "4sides";
    if (rPlace === "4sides" || rPlace === "all8" || rPlace === "tb") {
      if (!hasTopGripper) _regBullseye(layer, sheetCx, T + rOff, rSize, regColor, wt);
      if (!hasBottomGripper) _regBullseye(layer, sheetCx, B - rOff, rSize, regColor, wt);
    }
    if (rPlace === "4sides" || rPlace === "all8" || rPlace === "lr") {
      _regBullseye(layer, L - rOff, sheetCy, rSize, regColor, wt);
      _regBullseye(layer, R + rOff, sheetCy, rSize, regColor, wt);
    }
    if (rPlace === "4corners" || rPlace === "all8") {
      var cornerOff = gap + cutLen + rSize + 4;
      _regBullseye(layer, L - cornerOff, T + cornerOff, rSize, regColor, wt);
      _regBullseye(layer, R + cornerOff, T + cornerOff, rSize, regColor, wt);
      _regBullseye(layer, L - cornerOff, B - cornerOff, rSize, regColor, wt);
      _regBullseye(layer, R + cornerOff, B - cornerOff, rSize, regColor, wt);
    }
  }

  // 8. Press Details / Instructions Slug (aligned cleanly with corner/gripper band, auto-clamped to never hit G▼P!)
  var slugEdge = o.slugEdge || "bottom";
  if (o.slugEnabled) {
    var wU = Math.round(_regPtToUnit(W, unit) * 100) / 100;
    var hU = Math.round(_regPtToUnit(H, unit) * 100) / 100;
    var modeStr = (doc.documentColorSpace === DocumentColorSpace.CMYK) ? "CMYK" : "RGB";
    var now = new Date();
    var dateStr = now.getFullYear() + "-" + ("0" + (now.getMonth() + 1)).slice(-2) + "-" + ("0" + now.getDate()).slice(-2);
    var note = o.slugNote || "Details/instructions for the press.";

    var spotParts = [];
    for (var spI = 0; spI < plates.spots.length; spI++) {
      spotParts.push("S" + (spI + 1) + ": " + plates.spots[spI].name + " (" + plates.spots[spI].cmykStr + ")");
    }
    var spotSuffix = spotParts.length > 0 ? ("  |  " + spotParts.join("  ")) : "";
    var slugStr = note + spotSuffix + (o.slugMeta ? ("  |  " + doc.name + "  |  " + wU + "x" + hU + " " + unit + "  |  " + modeStr + "  |  " + dateStr) : "");

    var slugStartX = L + 6;
    var sameEdgeGripper = (slugEdge === "bottom" && hasBottomGripper) || (slugEdge === "top" && hasTopGripper);
    var maxSlugW = sameEdgeGripper
      ? Math.max(36, (sheetCx - gLineW * 0.5 - 10) - slugStartX)
      : Math.max(48, W - 12);

    var slugTxt = layer.textFrames.add();
    slugTxt.contents = slugStr;
    var sFontSz = 6.5;
    _regApplyFontSafe(slugTxt, sFontSz, regColor, false);
    while (slugTxt.width > maxSlugW && sFontSz > 4.2) {
      sFontSz = Math.round((sFontSz - 0.4) * 10) / 10;
      _regApplyFontSafe(slugTxt, sFontSz, regColor, false);
    }
    var slugY = (slugEdge === "top") ? (T + gap + slugTxt.height + 2.5) : (B - gap - 2.5);
    slugTxt.left = slugStartX;
    slugTxt.top = slugY;

    if (outlineText === true) {
      try { slugTxt.createOutline(); } catch (eOutS) {}
    }
  }

  // 9. Color Control Bar (auto-stacks outward cleanly whenever sharing an edge with Gripper/Details/Badges!)
  if (o.barEnabled) {
    var bStyle = o.barStyle || "cmyk_tints";
    var patches = [];
    var useC = !smartPlates || plates.hasC;
    var useM = !smartPlates || plates.hasM;
    var useY = !smartPlates || plates.hasY;
    var useK = !smartPlates || plates.hasK;

    if (useC) { patches.push(_makeCmyk(100,0,0,0)); if (bStyle === "cmyk_tints") patches.push(_makeCmyk(50,0,0,0)); }
    if (useM) { patches.push(_makeCmyk(0,100,0,0)); if (bStyle === "cmyk_tints") patches.push(_makeCmyk(0,50,0,0)); }
    if (useY) { patches.push(_makeCmyk(0,0,100,0)); if (bStyle === "cmyk_tints") patches.push(_makeCmyk(0,0,50,0)); }
    if (useK) { patches.push(_makeCmyk(0,0,0,100)); if (bStyle === "cmyk_tints" || bStyle === "cmyk_gray") patches.push(_makeCmyk(0,0,0,50)); }
    if (bStyle === "cmyk_gray" && useC && useM && useY) {
      patches.push(_makeCmyk(50,40,40,0)); patches.push(_makeCmyk(25,19,19,0));
    }
    for (var spB = 0; spB < plates.spots.length; spB++) {
      patches.push(plates.spots[spB].fill);
    }
    if (patches.length === 0) patches.push(regColor);
    var pSz = 9;
    var bEdge = o.barEdge || "top";
    if (bEdge === "top" || bEdge === "bottom") {
      var bx = L + 16;
      var extraClear = 3;
      if ((bEdge === "top" && (hasTopGripper || (o.slugEnabled && slugEdge === "top"))) ||
          (bEdge === "bottom" && (hasBottomGripper || (o.slugEnabled && slugEdge === "bottom")))) {
        extraClear = Math.max(cutLen, 15) + 4;
      } else {
        extraClear = (o.cutEnabled ? cutLen : 0) + 3;
      }
      var byTop = (bEdge === "top") ? (T + gap + extraClear + pSz) : (B - gap - extraClear);
      var cnt = Math.max(4, Math.min(24, Math.floor((W - 32) / pSz)));
      for (var bi = 0; bi < cnt; bi++) {
        var pr = layer.pathItems.rectangle(byTop, bx + bi * pSz, pSz, pSz);
        pr.filled = true; pr.fillColor = patches[bi % patches.length]; pr.stroked = false;
      }
    } else {
      var sideClear = Math.max(o.cutEnabled ? cutLen : 0, usedBadgeW + 4) + 4;
      var bxLeft = (bEdge === "left") ? (L - gap - sideClear - pSz) : (R + gap + sideClear);
      var byStart = T - 16;
      var cntV = Math.max(4, Math.min(24, Math.floor((H - 32) / pSz)));
      for (var bv = 0; bv < cntV; bv++) {
        var prv = layer.pathItems.rectangle(byStart - bv * pSz, bxLeft, pSz, pSz);
        prv.filled = true; prv.fillColor = patches[bv % patches.length]; prv.stroked = false;
      }
    }
  }
  return { badgeCount: badgeItems.length, spotCount: plates.spots.length };
}

function _regRemoveNamedGroup(layer, grpName) {
  if (!layer || !grpName) return false;
  var removed = false;
  for (var i = layer.groupItems.length - 1; i >= 0; i--) {
    if (layer.groupItems[i].name === grpName) {
      try { layer.groupItems[i].remove(); removed = true; } catch (eR) {}
    }
  }
  return removed;
}

function Artis_Reg_apply(opts) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");

    var o = opts || {};
    var scope = o.scope || "auto";
    var replaceTarget = (o.replaceTarget !== false);
    var targets = [];
    var hasSel = (doc.selection && doc.selection.typename !== "TextRange" && doc.selection.length > 0);
    var activeIdx = doc.artboards.getActiveArtboardIndex();

    if (scope === "auto") {
      if (hasSel) {
        targets.push({ rect: _regCombinedBounds(doc.selection), label: "Selection", groupName: "Marks_Sel", items: doc.selection });
      } else {
        targets.push({ rect: doc.artboards[activeIdx].artboardRect, label: "AB " + (activeIdx + 1), groupName: "Marks_AB_" + (activeIdx + 1), items: null });
      }
    } else if (scope === "both") {
      targets.push({ rect: doc.artboards[activeIdx].artboardRect, label: "AB " + (activeIdx + 1), groupName: "Marks_AB_" + (activeIdx + 1), items: null });
      if (hasSel) {
        targets.push({ rect: _regCombinedBounds(doc.selection), label: "Selection", groupName: "Marks_Sel", items: doc.selection });
      }
    } else if (scope === "selection") {
      if (!hasSel) return _err("Select at least one object for Selection scope.");
      targets.push({ rect: _regCombinedBounds(doc.selection), label: "Selection", groupName: "Marks_Sel", items: doc.selection });
    } else if (scope === "each_selected") {
      if (!hasSel) return _err("Select one or more objects for Each Selected scope.");
      for (var s = 0; s < doc.selection.length; s++) {
        targets.push({ rect: _regItemBounds(doc.selection[s]), label: "Item " + (s + 1), groupName: "Marks_Item_" + (s + 1), items: [doc.selection[s]] });
      }
    } else if (scope === "all") {
      for (var i = 0; i < doc.artboards.length; i++) {
        targets.push({ rect: doc.artboards[i].artboardRect, label: "AB " + (i + 1), groupName: "Marks_AB_" + (i + 1), items: null });
      }
    } else {
      targets.push({ rect: doc.artboards[activeIdx].artboardRect, label: "AB " + (activeIdx + 1), groupName: "Marks_AB_" + (activeIdx + 1), items: null });
    }

    var prevActiveLayer = null;
    try {
      if (doc.activeLayer && doc.activeLayer.name !== "ARTIS_MARKS") {
        prevActiveLayer = doc.activeLayer;
      }
    } catch (eAct) {}

    // Reuse existing ARTIS_MARKS layer so different Artboards / Selections can hold different Mark Styles simultaneously!
    var marksLayer = null;
    for (var li = 0; li < doc.layers.length; li++) {
      if (doc.layers[li].name === "ARTIS_MARKS") {
        marksLayer = doc.layers[li];
        marksLayer.visible = true;
        marksLayer.locked = false;
        break;
      }
    }
    if (!marksLayer) {
      marksLayer = doc.layers.add();
      marksLayer.name = "ARTIS_MARKS";
    } else if (scope === "all" && replaceTarget) {
      // Full-doc refresh replaces all previous marks cleanly
      for (var ci = marksLayer.pageItems.length - 1; ci >= 0; ci--) {
        try { marksLayer.pageItems[ci].remove(); } catch (eClr) {}
      }
    }

    var totalSpots = 0;
    for (var t = 0; t < targets.length; t++) {
      if (replaceTarget && targets[t].groupName) {
        _regRemoveNamedGroup(marksLayer, targets[t].groupName);
      }
      var tGrp = marksLayer.groupItems.add();
      tGrp.name = targets[t].groupName || ("Marks_" + (t + 1));
      var resInfo = _regDrawOnRect(doc, tGrp, targets[t].rect, o, targets[t].label, targets[t].items);
      if (resInfo && resInfo.spotCount) totalSpots += resInfo.spotCount;
    }

    marksLayer.locked = (o.lockLayer !== false);
    if (prevActiveLayer) {
      try { doc.activeLayer = prevActiveLayer; } catch (eResL) {}
    } else if (doc.layers.length > 1) {
      try { doc.activeLayer = doc.layers[1]; } catch (eResL2) {}
    }
    _refocusDoc(doc);
    var outTag = o.outlineText ? " · outlined" : "";
    return _ok("Applied press marks on " + targets.length + " target(s)" + (totalSpots > 0 ? (" + " + totalSpots + " Spot(s) with CMYK") : "") + outTag + ".");
  } catch (e) {
    return _err("Registrations apply failed: " + e.message);
  }
}

function Artis_Reg_toggle() {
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

function Artis_Reg_creasesFromSelection(unit, scope) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    if (!doc.selection || doc.selection.typename === "TextRange" || doc.selection.length === 0) {
      return _err("Select vertical/horizontal line(s) or guide(s) first.");
    }
    var u = unit || "mm";
    var refRect = doc.artboards[doc.artboards.getActiveArtboardIndex()].artboardRect;

    // Find the artboard enclosing the first selected line if not inside active artboard
    var b0 = _regItemBounds(doc.selection[0]);
    var cx0 = (b0[0] + b0[2]) * 0.5;
    var cy0 = (b0[1] + b0[3]) * 0.5;
    if (!(cx0 >= refRect[0] && cx0 <= refRect[2] && cy0 <= refRect[1] && cy0 >= refRect[3])) {
      for (var ai = 0; ai < doc.artboards.length; ai++) {
        var ar = doc.artboards[ai].artboardRect;
        if (cx0 >= ar[0] && cx0 <= ar[2] && cy0 <= ar[1] && cy0 >= ar[3]) {
          refRect = ar;
          break;
        }
      }
    }
    // If user explicitly targeted Selection with >1 items (e.g. box + fold lines), measure relative to combined bounds
    if ((scope === "selection" || scope === "both") && doc.selection.length > 1) {
      var comb = _regCombinedBounds(doc.selection);
      if ((comb[2] - comb[0]) > 20 && (comb[1] - comb[3]) > 20) refRect = comb;
    }

    var refL = refRect[0], refT = refRect[1];
    var refW = refRect[2] - refRect[0], refH = refRect[1] - refRect[3];
    var found = [];
    var seen = {};

    for (var i = 0; i < doc.selection.length; i++) {
      var b = _regItemBounds(doc.selection[i]);
      var w = b[2] - b[0];
      var h = b[1] - b[3];
      // Skip outer container box when measuring against combined selection bounds
      if (Math.abs(w - refW) < 1 && Math.abs(h - refH) < 1) continue;
      if (h >= w) {
        var cx = (b[0] + b[2]) * 0.5;
        var dxU = Math.round(_regPtToUnit(cx - refL, u) * 100) / 100;
        var keyV = "V_" + dxU;
        if (dxU > 0 && cx < refRect[2] - 0.5 && !seen[keyV]) {
          seen[keyV] = true;
          found.push({ axis: "V", mode: "unit", val: dxU });
        }
      } else {
        var cy = (b[1] + b[3]) * 0.5;
        var dyU = Math.round(_regPtToUnit(refT - cy, u) * 100) / 100;
        var keyH = "H_" + dyU;
        if (dyU > 0 && cy > refRect[3] + 0.5 && !seen[keyH]) {
          seen[keyH] = true;
          found.push({ axis: "H", mode: "unit", val: dyU });
        }
      }
    }

    if (found.length === 0) return _err("No valid crease lines found inside target bounds.");
    _refocusDoc(doc);
    return _ok("Imported " + found.length + " crease position(s) from selection.", [], { creases: found });
  } catch (e) {
    return _err("Import creases failed: " + e.message);
  }
}

function Artis_Reg_clear(opts) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var o = opts || {};
    var clearMode = o.clearMode || "all";

    if (clearMode === "target") {
      var marksLyr = null;
      for (var m = 0; m < doc.layers.length; m++) {
        if (doc.layers[m].name === "ARTIS_MARKS") { marksLyr = doc.layers[m]; break; }
      }
      if (!marksLyr) return _ok("No ARTIS_MARKS layer to clear.");
      var wasLocked = marksLyr.locked;
      marksLyr.locked = false;
      var activeIdx = doc.artboards.getActiveArtboardIndex();
      var hasSel = (doc.selection && doc.selection.typename !== "TextRange" && doc.selection.length > 0);
      var sc = o.scope || "auto";
      var cleared = 0;
      if (sc === "selection" || (sc === "auto" && hasSel)) {
        if (_regRemoveNamedGroup(marksLyr, "Marks_Sel")) cleared++;
      } else if (sc === "both") {
        if (_regRemoveNamedGroup(marksLyr, "Marks_AB_" + (activeIdx + 1))) cleared++;
        if (_regRemoveNamedGroup(marksLyr, "Marks_Sel")) cleared++;
      } else {
        if (_regRemoveNamedGroup(marksLyr, "Marks_AB_" + (activeIdx + 1))) cleared++;
      }
      if (marksLyr.pageItems.length === 0) {
        marksLyr.remove();
      } else {
        marksLyr.locked = wasLocked;
      }
      _refocusDoc(doc);
      return cleared > 0 ? _ok("Cleared marks on current target (kept other artboards).") : _ok("No target marks found to clear.");
    }

    var removed = 0;
    for (var i = doc.layers.length - 1; i >= 0; i--) {
      if (doc.layers[i].name === "ARTIS_MARKS") {
        doc.layers[i].visible = true;
        doc.layers[i].locked = false;
        doc.layers[i].remove();
        removed++;
      }
    }
    _refocusDoc(doc);
    return removed > 0 ? _ok("Removed all ARTIS_MARKS.") : _ok("No ARTIS_MARKS layer to remove.");
  } catch (e) {
    return _err("Clear marks failed: " + e.message);
  }
}
