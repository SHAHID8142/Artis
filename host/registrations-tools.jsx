/* ============================================================================
 * ARTIS REGISTRATIONS — PRESS & FINISHING MARKS ENGINE (Strict ES3)
 * Matches real offset press standards: L-Bracket cuts, 4-corner CMYK badges,
 * G▼P Gripper mark, Center +, Dotted/Dashed Creases, Bullseyes, Bar & Details.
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

// Smart Plate & Spot Color Detector (scans target items/artboard, skips ARTIS_MARKS)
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
    if (sName === "[Registration]" || sName === "ARTIS_CREASE") return;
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
      var chars = item.textRange.characters;
      for (var k = 0; k < chars.length; k++) {
        var ca = chars[k].characterAttributes;
        if (ca.fillColor) _regRecordColor(ca.fillColor, plates);
        if (ca.strokeColor) _regRecordColor(ca.strokeColor, plates);
      }
    } catch (e1) {}
  } else if (t === "RasterItem") {
    plates.hasRaster = true;
    var rcs = null;
    try { rcs = item.imageColorSpace; } catch (erc) { rcs = null; }
    if (rcs === ImageColorSpace.GRAYSCALE) {
      plates.hasK = true;
    } else {
      plates.hasC = true; plates.hasM = true; plates.hasY = true; plates.hasK = true;
    }
  } else if (t === "PlacedItem") {
    plates.hasRaster = true;
    // Linked photos/PDFs can use all 4 process plates — never falsely drop K plate
    plates.hasC = true; plates.hasM = true; plates.hasY = true; plates.hasK = true;
  }
}

function _regRectIntersects(a, b) {
  return (a[2] >= b[0]) && (a[0] <= b[2]) && (a[1] >= b[3]) && (a[3] <= b[1]);
}

function _regScanLayerPlates(layer, rect, plates) {
  if (!layer || !layer.visible || layer.name === "ARTIS_MARKS") return;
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

// Rounded [C][M][Y][K] + Spot vertical badge stack (matches reference Image 1 & 3)
function _regDrawCmykBadges(layer, xCenter, yTop, badgeSz, borderColor, badgeItems) {
  if (!badgeItems || badgeItems.length === 0) return;
  var white = _makeCmyk(0, 0, 0, 0);
  var gap = Math.max(1.2, badgeSz * 0.16);
  var rad = Math.max(1, badgeSz * 0.22);
  var xLeft = xCenter - badgeSz / 2;

  for (var i = 0; i < badgeItems.length; i++) {
    var topY = yTop - i * (badgeSz + gap);
    var r = layer.pathItems.roundedRectangle(topY, xLeft, badgeSz, badgeSz, rad, rad);
    r.filled = true;
    r.fillColor = badgeItems[i].fill;
    r.stroked = true;
    r.strokeColor = borderColor;
    r.strokeWidth = Math.max(0.35, badgeSz * 0.08);

    var tf = layer.textFrames.add();
    tf.contents = badgeItems[i].ch;
    tf.textRange.characterAttributes.size = (badgeItems[i].ch.length > 1) ? (badgeSz * 0.56) : (badgeSz * 0.72);
    tf.textRange.characterAttributes.fillColor = white;
    tf.left = xCenter - tf.width / 2;
    tf.top = topY - (badgeSz - tf.height) / 2;
  }
}

// Gripper Mark: ———— G ▼ P ———— (matches reference Image 2 & 3)
function _regDrawGripperMark(layer, cx, yLine, lineW, regColor, wt, isTop) {
  var halfW = lineW / 2;
  var dir = isTop ? 1 : -1;
  _regLine(layer, cx - halfW, yLine, cx + halfW, yLine, regColor, Math.max(0.4, wt), null, false);

  // Short vertical stem + sharp arrow pointing outward (down for bottom gripper, up for top)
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

  var gTf = layer.textFrames.add();
  gTf.contents = "G";
  gTf.textRange.characterAttributes.size = 7.5;
  gTf.textRange.characterAttributes.fillColor = regColor;
  gTf.left = cx - arrowHalfW - gTf.width - 2.5;
  gTf.top = isTop ? (yLine + arrowH + 3) : (yLine - 1.5);

  var pTf = layer.textFrames.add();
  pTf.contents = "P";
  pTf.textRange.characterAttributes.size = 7.5;
  pTf.textRange.characterAttributes.fillColor = regColor;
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
  var cutOff = Math.max(0, _regUnitToPt(o.cutOffset, unit));
  var bleedPt = Math.max(0, _regUnitToPt(o.bleed, unit));
  var gap = Math.max(cutOff, bleedPt + 1.5);

  var smartPlates = (o.smartPlates !== false);
  var plates = _regDetectTargetPlates(doc, rect, scopeItems);
  var badgeItems = _regBuildBadgeItems(plates, smartPlates);

  // Keep registration/marks strictly on active process plates when smartPlates is on
  // (e.g. 3-color CMY job with K=0% uses C100 M100 Y100 K0 so K plate stays 0%)
  var regColor = _regGetColor(doc, "registration", null, null);
  var hasAnyProcess = plates.hasC || plates.hasM || plates.hasY || plates.hasK;
  var allFourProcess = plates.hasC && plates.hasM && plates.hasY && plates.hasK;
  if (smartPlates && hasAnyProcess && !allFourProcess && plates.spots.length === 0) {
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
      var cellW = (W - (cutX - 1) * cutGapPt) / cutX;
      var sheetCx = (L + R) / 2;
      for (var cxIdx = 1; cxIdx < cutX; cxIdx++) {
        var xLeft = L + cxIdx * cellW + (cxIdx - 1) * cutGapPt;
        var xRight = xLeft + cutGapPt;
        var isCenterX = Math.abs(xLeft - sheetCx) < 2;

        if (!(hasTopGripper && isCenterX)) {
          _regLine(layer, xLeft, T + gap, xLeft, T + gap + cutLen, cutColor, wt, null, false);
        }
        if (!(hasBottomGripper && isCenterX)) {
          _regLine(layer, xLeft, B - gap, xLeft, B - gap - cutLen, cutColor, wt, null, false);
        }
        if (style === "full_box") _regLine(layer, xLeft, B, xLeft, T, cutColor, wt, null, false);

        if (cutGapPt > 0.01) {
          _regLine(layer, xRight, T + gap, xRight, T + gap + cutLen, cutColor, wt, null, false);
          _regLine(layer, xRight, B - gap, xRight, B - gap - cutLen, cutColor, wt, null, false);
          if (style === "full_box") _regLine(layer, xRight, B, xRight, T, cutColor, wt, null, false);
        }
      }
    }

    if (cutY > 1) {
      var cellH = (H - (cutY - 1) * cutGapPt) / cutY;
      for (var cyIdx = 1; cyIdx < cutY; cyIdx++) {
        var yTop = T - cyIdx * cellH - (cyIdx - 1) * cutGapPt;
        var yBot = yTop - cutGapPt;
        _regLine(layer, L - gap, yTop, L - gap - cutLen, yTop, cutColor, wt, null, false);
        _regLine(layer, R + gap, yTop, R + gap + cutLen, yTop, cutColor, wt, null, false);
        if (style === "full_box") _regLine(layer, L, yTop, R, yTop, cutColor, wt, null, false);
        if (cutGapPt > 0.01) {
          _regLine(layer, L - gap, yBot, L - gap - cutLen, yBot, cutColor, wt, null, false);
          _regLine(layer, R + gap, yBot, R + gap + cutLen, yBot, cutColor, wt, null, false);
          if (style === "full_box") _regLine(layer, L, yBot, R, yBot, cutColor, wt, null, false);
        }
      }
    }

    if (style === "corners_center") {
      var mx = (L + R) / 2;
      var my = (T + B) / 2;
      if (!hasTopGripper) _regLine(layer, mx, T + gap, mx, T + gap + cutLen, cutColor, wt, null, false);
      if (!hasBottomGripper) _regLine(layer, mx, B - gap, mx, B - gap - cutLen, cutColor, wt, null, false);
      _regLine(layer, L - gap, my, L - gap - cutLen, my, cutColor, wt, null, false);
      _regLine(layer, R + gap, my, R + gap + cutLen, my, cutColor, wt, null, false);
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
    _regCornerSplit(layer, L - bleedPt, T + bleedPt, -1, 1, 2, cutLen * 0.7, cutColor, wt);
    _regCornerSplit(layer, R + bleedPt, T + bleedPt, 1, 1, 2, cutLen * 0.7, cutColor, wt);
    _regCornerSplit(layer, L - bleedPt, B - bleedPt, -1, -1, 2, cutLen * 0.7, cutColor, wt);
    _regCornerSplit(layer, R + bleedPt, B - bleedPt, 1, -1, 2, cutLen * 0.7, cutColor, wt);

    if (o.bleedGuide) {
      var bGuide = layer.pathItems.rectangle(T + bleedPt, L - bleedPt, W + bleedPt * 2, H + bleedPt * 2);
      bGuide.filled = false;
      bGuide.stroked = false;
      bGuide.guides = true;
    }
  }

  // 3. Creasing / Folding Marks (Dotted / Dashed)
  if (o.creaseEnabled && o.creases && o.creases.length > 0) {
    var cStyle = o.creaseStyle || "ticks";
    var dashPattern = (o.creaseDash === "dotted") ? [1.2, 2] : ((o.creaseDash === "long") ? [6, 3] : [3, 2]);
    for (var ci = 0; ci < o.creases.length; ci++) {
      var cr = o.creases[ci];
      if (!cr) continue;
      var isPct = (cr.mode === "pct");
      if (cr.axis === "V") {
        var dx = isPct ? (W * (Number(cr.val) / 100)) : _regUnitToPt(cr.val, unit);
        var cx = L + dx;
        if (cStyle === "ticks" || cStyle === "both") {
          _regLine(layer, cx, T + gap, cx, T + gap + cutLen, creaseColor, wt, dashPattern, true);
          _regLine(layer, cx, B - gap, cx, B - gap - cutLen, creaseColor, wt, dashPattern, true);
        }
        if (cStyle === "dashed" || cStyle === "both") {
          _regLine(layer, cx, B, cx, T, creaseColor, wt, dashPattern, true);
        }
      } else if (cr.axis === "H") {
        var dy = isPct ? (H * (Number(cr.val) / 100)) : _regUnitToPt(cr.val, unit);
        var cy = T - dy;
        if (cStyle === "ticks" || cStyle === "both") {
          _regLine(layer, L - gap, cy, L - gap - cutLen, cy, creaseColor, wt, dashPattern, true);
          _regLine(layer, R + gap, cy, R + gap + cutLen, cy, creaseColor, wt, dashPattern, true);
        }
        if (cStyle === "dashed" || cStyle === "both") {
          _regLine(layer, L, cy, R, cy, creaseColor, wt, dashPattern, true);
        }
      }
    }
  }

  // 4. 4-Corner Rounded Active Plate [C][M][Y][K] + Spot Badges
  var badgeMode = o.cmykBadges || "4corners";
  if (badgeMode !== "off" && badgeItems.length > 0) {
    var bSz = Math.max(5.5, Math.min(11, cutLen * 0.55));
    var stackH = bSz * badgeItems.length + Math.max(1.2, bSz * 0.16) * (badgeItems.length - 1);
    var leftBadgeX = L - gap - cutLen * 0.45;
    var rightBadgeX = R + gap + cutLen * 0.45;
    if (badgeMode === "4corners" || badgeMode === "top2") {
      _regDrawCmykBadges(layer, leftBadgeX, T - 4, bSz, regColor, badgeItems);
      _regDrawCmykBadges(layer, rightBadgeX, T - 4, bSz, regColor, badgeItems);
    }
    if (badgeMode === "4corners" || badgeMode === "bottom2") {
      _regDrawCmykBadges(layer, leftBadgeX, B + stackH + 4, bSz, regColor, badgeItems);
      _regDrawCmykBadges(layer, rightBadgeX, B + stackH + 4, bSz, regColor, badgeItems);
    }
  }

  // 5. Gripper Mark (———— G ▼ P ————)
  if (o.gripperEnabled) {
    var gLineW = Math.max(48, Math.min(140, W * 0.18));
    var gY = hasTopGripper ? (T + gap + cutLen * 0.4) : (B - gap - cutLen * 0.4);
    _regDrawGripperMark(layer, (L + R) / 2, gY, gLineW, regColor, wt, hasTopGripper);
  }

  // 6. Sheet Center Crosshair (+)
  if (o.centerCross) {
    var midX = (L + R) / 2;
    var midY = (T + B) / 2;
    var crossR = Math.max(6, cutLen * 0.6);
    _regLine(layer, midX - crossR, midY, midX + crossR, midY, regColor, wt, null, false);
    _regLine(layer, midX, midY - crossR, midX, midY + crossR, regColor, wt, null, false);
  }

  // 7. Bullseye Registration Targets (optional)
  if (o.regEnabled) {
    var rSize = Math.max(2.5, _regUnitToPt(o.regSize, unit) / 2);
    var rOff = gap + cutLen * 0.65;
    var rPlace = o.regPlace || "4sides";
    if (rPlace === "4sides" || rPlace === "all8" || rPlace === "tb") {
      if (!hasTopGripper) _regBullseye(layer, (L + R) / 2, T + rOff, rSize, regColor, wt);
      if (!hasBottomGripper) _regBullseye(layer, (L + R) / 2, B - rOff, rSize, regColor, wt);
    }
    if (rPlace === "4sides" || rPlace === "all8" || rPlace === "lr") {
      _regBullseye(layer, L - rOff, (T + B) / 2, rSize, regColor, wt);
      _regBullseye(layer, R + rOff, (T + B) / 2, rSize, regColor, wt);
    }
    if (rPlace === "4corners" || rPlace === "all8") {
      _regBullseye(layer, L - rOff, T + rOff, rSize, regColor, wt);
      _regBullseye(layer, R + rOff, T + rOff, rSize, regColor, wt);
      _regBullseye(layer, L - rOff, B - rOff, rSize, regColor, wt);
      _regBullseye(layer, R + rOff, B - rOff, rSize, regColor, wt);
    }
  }

  // 8. Color Control Bar (respects active plates + detected Spots)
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
      var byTop = (bEdge === "top") ? (T + gap + cutLen + pSz + 2) : (B - gap - cutLen - 2);
      var cnt = Math.max(4, Math.min(24, Math.floor((W - 32) / pSz)));
      for (var bi = 0; bi < cnt; bi++) {
        var pr = layer.pathItems.rectangle(byTop, bx + bi * pSz, pSz, pSz);
        pr.filled = true; pr.fillColor = patches[bi % patches.length]; pr.stroked = false;
      }
    } else {
      var bxLeft = (bEdge === "left") ? (L - gap - cutLen - pSz - 2) : (R + gap + cutLen + 2);
      var byStart = T - 16;
      var cntV = Math.max(4, Math.min(24, Math.floor((H - 32) / pSz)));
      for (var bv = 0; bv < cntV; bv++) {
        var prv = layer.pathItems.rectangle(byStart - bv * pSz, bxLeft, pSz, pSz);
        prv.filled = true; prv.fillColor = patches[bv % patches.length]; prv.stroked = false;
      }
    }
  }

  // 9. Press Details / Instructions Slug (bottom-left matching reference Image 3)
  if (o.slugEnabled) {
    var wU = Math.round(_regPtToUnit(W, unit) * 100) / 100;
    var hU = Math.round(_regPtToUnit(H, unit) * 100) / 100;
    var modeStr = (doc.documentColorSpace === DocumentColorSpace.CMYK) ? "CMYK" : "RGB";
    var now = new Date();
    var dateStr = now.getFullYear() + "-" + ("0" + (now.getMonth() + 1)).slice(-2) + "-" + ("0" + now.getDate()).slice(-2);
    var note = o.slugNote || "Details/instructions for the press.";
    var sEdge = o.slugEdge || "bottom";
    var slugY = (sEdge === "top") ? (T + gap + cutLen + 9) : (B - gap - 2);

    var spotParts = [];
    for (var spI = 0; spI < plates.spots.length; spI++) {
      spotParts.push("S" + (spI + 1) + ": " + plates.spots[spI].name + " (" + plates.spots[spI].cmykStr + ")");
    }
    var spotSuffix = spotParts.length > 0 ? ("  |  " + spotParts.join("  ")) : "";

    var slugTxt = layer.textFrames.add();
    slugTxt.contents = note + spotSuffix + (o.slugMeta ? ("  |  " + doc.name + "  |  " + wU + "x" + hU + " " + unit + "  |  " + modeStr + "  |  " + dateStr) : "");
    slugTxt.textRange.characterAttributes.size = 6.5;
    slugTxt.textRange.characterAttributes.fillColor = regColor;
    slugTxt.left = L + 4;
    slugTxt.top = slugY;
  }
  return { badgeCount: badgeItems.length, spotCount: plates.spots.length };
}

function Artis_Reg_apply(opts) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");

    var o = opts || {};
    var scope = o.scope || "auto";
    var targets = [];
    var hasSel = (doc.selection && doc.selection.typename !== "TextRange" && doc.selection.length > 0);
    var activeIdx = doc.artboards.getActiveArtboardIndex();

    if (scope === "auto") {
      if (hasSel) {
        targets.push({ rect: _regCombinedBounds(doc.selection), label: "Selection", items: doc.selection });
      } else {
        targets.push({ rect: doc.artboards[activeIdx].artboardRect, label: "AB " + (activeIdx + 1), items: null });
      }
    } else if (scope === "both") {
      targets.push({ rect: doc.artboards[activeIdx].artboardRect, label: "AB " + (activeIdx + 1), items: null });
      if (hasSel) {
        targets.push({ rect: _regCombinedBounds(doc.selection), label: "Selection", items: doc.selection });
      }
    } else if (scope === "selection") {
      if (!hasSel) return _err("Select at least one object for Selection scope.");
      targets.push({ rect: _regCombinedBounds(doc.selection), label: "Selection", items: doc.selection });
    } else if (scope === "each_selected") {
      if (!hasSel) return _err("Select one or more objects for Each Selected scope.");
      for (var s = 0; s < doc.selection.length; s++) {
        targets.push({ rect: _regItemBounds(doc.selection[s]), label: "Item " + (s + 1), items: [doc.selection[s]] });
      }
    } else if (scope === "all") {
      for (var i = 0; i < doc.artboards.length; i++) {
        targets.push({ rect: doc.artboards[i].artboardRect, label: "AB " + (i + 1), items: null });
      }
    } else {
      targets.push({ rect: doc.artboards[activeIdx].artboardRect, label: "AB " + (activeIdx + 1), items: null });
    }

    for (var li = doc.layers.length - 1; li >= 0; li--) {
      if (doc.layers[li].name === "ARTIS_MARKS") {
        doc.layers[li].locked = false;
        doc.layers[li].remove();
      }
    }

    var marksLayer = doc.layers.add();
    marksLayer.name = "ARTIS_MARKS";

    var totalSpots = 0;
    for (var t = 0; t < targets.length; t++) {
      var resInfo = _regDrawOnRect(doc, marksLayer, targets[t].rect, o, targets[t].label, targets[t].items);
      if (resInfo && resInfo.spotCount) totalSpots += resInfo.spotCount;
    }

    marksLayer.locked = (o.lockLayer !== false);
    _refocusDoc(doc);
    return _ok("Applied press marks on " + targets.length + " target(s)" + (totalSpots > 0 ? (" + " + totalSpots + " Spot(s) with CMYK.") : " (ARTIS_MARKS)."));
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

function Artis_Reg_creasesFromSelection(unit) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    if (!doc.selection || doc.selection.typename === "TextRange" || doc.selection.length === 0) {
      return _err("Select vertical/horizontal line(s) or guide(s) on the artboard first.");
    }
    var u = unit || "mm";
    var ab = doc.artboards[doc.artboards.getActiveArtboardIndex()].artboardRect;
    var abL = ab[0], abT = ab[1];
    var found = [];

    for (var i = 0; i < doc.selection.length; i++) {
      var b = _regItemBounds(doc.selection[i]);
      var w = b[2] - b[0];
      var h = b[1] - b[3];
      if (h >= w) {
        var cx = (b[0] + b[2]) / 2;
        var dxU = Math.round(_regPtToUnit(cx - abL, u) * 100) / 100;
        if (dxU > 0) found.push({ axis: "V", mode: "unit", val: dxU });
      } else {
        var cy = (b[1] + b[3]) / 2;
        var dyU = Math.round(_regPtToUnit(abT - cy, u) * 100) / 100;
        if (dyU > 0) found.push({ axis: "H", mode: "unit", val: dyU });
      }
    }

    if (found.length === 0) return _err("No valid crease lines inside active artboard.");
    _refocusDoc(doc);
    return _ok("Imported " + found.length + " crease position(s) from selection.", [], { creases: found });
  } catch (e) {
    return _err("Import creases failed: " + e.message);
  }
}

function Artis_Reg_clear() {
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
