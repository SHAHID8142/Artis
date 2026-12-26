/* ============================================================================
 * ARTIS REGISTRATIONS — PRESS & FINISHING MARKS ENGINE (Strict ES3)
 * Namespace: Artis_Reg_*
 * ========================================================================== */

function _regUnitToPt(val, unit) {
  var n = Number(val) || 0;
  if (unit === "mm") return n * (72 / 25.4);
  if (unit === "cm") return n * (72 / 2.54);
  if (unit === "in") return n * 72;
  return n; // pt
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
  // Registration default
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

function _regLine(layer, x1, y1, x2, y2, color, wt, dashed, overprint) {
  var p = layer.pathItems.add();
  p.setEntirePath([[x1, y1], [x2, y2]]);
  p.filled = false;
  p.stroked = true;
  p.strokeColor = color;
  p.strokeWidth = wt || 0.25;
  if (dashed) p.strokeDashes = [3, 2];
  if (overprint) {
    try { p.strokeOverprint = true; } catch (eOv) {}
  }
  return p;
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

function _regCorner(layer, x, y, dxSign, dySign, gap, len, color, wt) {
  _regLine(layer, x + dxSign * gap, y, x + dxSign * (gap + len), y, color, wt, false);
  _regLine(layer, x, y + dySign * gap, x, y + dySign * (gap + len), color, wt, false);
}

function _regBullseye(layer, cx, cy, r, color, wt) {
  var c = layer.pathItems.ellipse(cy + r, cx - r, r * 2, r * 2);
  c.filled = false;
  c.stroked = true;
  c.strokeColor = color;
  c.strokeWidth = wt || 0.25;
  _regLine(layer, cx - r - 2.5, cy, cx + r + 2.5, cy, color, wt, false);
  _regLine(layer, cx, cy - r - 2.5, cx, cy + r + 2.5, color, wt, false);
}

function _regDrawOnRect(doc, layer, rect, o, targetLabel) {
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

  var regColor = _regGetColor(doc, "registration", null, null);
  var cutColor = _regGetColor(doc, o.cutColor || "registration", null, null);
  var creaseColor = _regGetColor(doc, o.creaseColor || "spot", "ARTIS_CREASE", _makeCmyk(0, 100, 0, 0));

  // 1. Cutting / Trim Marks (with manual X x Y Cut Grid support)
  if (o.cutEnabled) {
    var style = o.cutStyle || "corners";
    var cutX = Math.max(1, Math.min(50, parseInt(o.cutX, 10) || 1));
    var cutY = Math.max(1, Math.min(50, parseInt(o.cutY, 10) || 1));
    var cutGapPt = Math.max(0, _regUnitToPt(o.cutGap, unit));

    _regCorner(layer, L, T, -1, 1, gap, cutLen, cutColor, wt);
    _regCorner(layer, R, T, 1, 1, gap, cutLen, cutColor, wt);
    _regCorner(layer, L, B, -1, -1, gap, cutLen, cutColor, wt);
    _regCorner(layer, R, B, 1, -1, gap, cutLen, cutColor, wt);

    if (cutX > 1) {
      var cellW = (W - (cutX - 1) * cutGapPt) / cutX;
      for (var cxIdx = 1; cxIdx < cutX; cxIdx++) {
        var xLeft = L + cxIdx * cellW + (cxIdx - 1) * cutGapPt;
        var xRight = xLeft + cutGapPt;
        _regLine(layer, xLeft, T + gap, xLeft, T + gap + cutLen, cutColor, wt, false);
        _regLine(layer, xLeft, B - gap, xLeft, B - gap - cutLen, cutColor, wt, false);
        if (style === "full_box") _regLine(layer, xLeft, B, xLeft, T, cutColor, wt, false);
        if (cutGapPt > 0.01) {
          _regLine(layer, xRight, T + gap, xRight, T + gap + cutLen, cutColor, wt, false);
          _regLine(layer, xRight, B - gap, xRight, B - gap - cutLen, cutColor, wt, false);
          if (style === "full_box") _regLine(layer, xRight, B, xRight, T, cutColor, wt, false);
        }
      }
    }

    if (cutY > 1) {
      var cellH = (H - (cutY - 1) * cutGapPt) / cutY;
      for (var cyIdx = 1; cyIdx < cutY; cyIdx++) {
        var yTop = T - cyIdx * cellH - (cyIdx - 1) * cutGapPt;
        var yBot = yTop - cutGapPt;
        _regLine(layer, L - gap, yTop, L - gap - cutLen, yTop, cutColor, wt, false);
        _regLine(layer, R + gap, yTop, R + gap + cutLen, yTop, cutColor, wt, false);
        if (style === "full_box") _regLine(layer, L, yTop, R, yTop, cutColor, wt, false);
        if (cutGapPt > 0.01) {
          _regLine(layer, L - gap, yBot, L - gap - cutLen, yBot, cutColor, wt, false);
          _regLine(layer, R + gap, yBot, R + gap + cutLen, yBot, cutColor, wt, false);
          if (style === "full_box") _regLine(layer, L, yBot, R, yBot, cutColor, wt, false);
        }
      }
    }

    if (style === "corners_center") {
      var mx = (L + R) / 2;
      var my = (T + B) / 2;
      _regLine(layer, mx, T + gap, mx, T + gap + cutLen, cutColor, wt, false);
      _regLine(layer, mx, B - gap, mx, B - gap - cutLen, cutColor, wt, false);
      _regLine(layer, L - gap, my, L - gap - cutLen, my, cutColor, wt, false);
      _regLine(layer, R + gap, my, R + gap + cutLen, my, cutColor, wt, false);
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
    _regCorner(layer, L - bleedPt, T + bleedPt, -1, 1, 2, cutLen * 0.7, cutColor, wt);
    _regCorner(layer, R + bleedPt, T + bleedPt, 1, 1, 2, cutLen * 0.7, cutColor, wt);
    _regCorner(layer, L - bleedPt, B - bleedPt, -1, -1, 2, cutLen * 0.7, cutColor, wt);
    _regCorner(layer, R + bleedPt, B - bleedPt, 1, -1, 2, cutLen * 0.7, cutColor, wt);

    if (o.bleedGuide) {
      var bGuide = layer.pathItems.rectangle(T + bleedPt, L - bleedPt, W + bleedPt * 2, H + bleedPt * 2);
      bGuide.filled = false;
      bGuide.stroked = false;
      bGuide.guides = true;
    }
  }

  // 3. Creasing / Folding / Scoring Marks (Managed Crease List)
  if (o.creaseEnabled && o.creases && o.creases.length > 0) {
    var cStyle = o.creaseStyle || "ticks"; // "ticks" | "dashed" | "both"
    for (var ci = 0; ci < o.creases.length; ci++) {
      var cr = o.creases[ci];
      if (!cr) continue;
      var isPct = (cr.mode === "pct");
      if (cr.axis === "V") {
        var dx = isPct ? (W * (Number(cr.val) / 100)) : _regUnitToPt(cr.val, unit);
        var cx = L + dx;
        if (cStyle === "ticks" || cStyle === "both") {
          _regLine(layer, cx, T + gap, cx, T + gap + cutLen, creaseColor, wt, true, true);
          _regLine(layer, cx, B - gap, cx, B - gap - cutLen, creaseColor, wt, true, true);
        }
        if (cStyle === "dashed" || cStyle === "both") {
          _regLine(layer, cx, B, cx, T, creaseColor, wt, true, true);
        }
      } else if (cr.axis === "H") {
        var dy = isPct ? (H * (Number(cr.val) / 100)) : _regUnitToPt(cr.val, unit);
        var cy = T - dy;
        if (cStyle === "ticks" || cStyle === "both") {
          _regLine(layer, L - gap, cy, L - gap - cutLen, cy, creaseColor, wt, true, true);
          _regLine(layer, R + gap, cy, R + gap + cutLen, cy, creaseColor, wt, true, true);
        }
        if (cStyle === "dashed" || cStyle === "both") {
          _regLine(layer, L, cy, R, cy, creaseColor, wt, true, true);
        }
      }
    }
  }

  // 4. Color Registration Targets
  if (o.regEnabled) {
    var rSize = Math.max(2.5, _regUnitToPt(o.regSize, unit) / 2);
    var rOff = gap + cutLen * 0.65;
    var rPlace = o.regPlace || "4sides"; // "4sides" | "4corners" | "all8" | "lr" | "tb"
    if (rPlace === "4sides" || rPlace === "all8" || rPlace === "tb") {
      _regBullseye(layer, (L + R) / 2, T + rOff, rSize, regColor, wt);
      _regBullseye(layer, (L + R) / 2, B - rOff, rSize, regColor, wt);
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

  // 5. Color Control Bar
  if (o.barEnabled) {
    var bStyle = o.barStyle || "cmyk_tints";
    var patches = [];
    if (bStyle === "cmyk_solids") {
      patches = [_makeCmyk(100,0,0,0), _makeCmyk(0,100,0,0), _makeCmyk(0,0,100,0), _makeCmyk(0,0,0,100)];
    } else if (bStyle === "cmyk_gray") {
      patches = [
        _makeCmyk(100,0,0,0), _makeCmyk(0,100,0,0), _makeCmyk(0,0,100,0), _makeCmyk(0,0,0,100),
        _makeCmyk(50,40,40,0), _makeCmyk(25,19,19,0), _makeCmyk(75,64,64,0), _makeCmyk(0,0,0,50)
      ];
    } else {
      patches = [
        _makeCmyk(100,0,0,0), _makeCmyk(50,0,0,0),
        _makeCmyk(0,100,0,0), _makeCmyk(0,50,0,0),
        _makeCmyk(0,0,100,0), _makeCmyk(0,0,50,0),
        _makeCmyk(0,0,0,100), _makeCmyk(0,0,0,50),
        _makeCmyk(100,100,0,0), _makeCmyk(100,0,100,0), _makeCmyk(0,100,100,0)
      ];
    }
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

  // 6. Job Slug
  if (o.slugEnabled) {
    var wU = Math.round(_regPtToUnit(W, unit) * 100) / 100;
    var hU = Math.round(_regPtToUnit(H, unit) * 100) / 100;
    var modeStr = (doc.documentColorSpace === DocumentColorSpace.CMYK) ? "CMYK" : "RGB";
    var now = new Date();
    var dateStr = now.getFullYear() + "-" + ("0" + (now.getMonth() + 1)).slice(-2) + "-" + ("0" + now.getDate()).slice(-2);
    var note = o.slugNote ? (o.slugNote + "  |  ") : "";
    var sEdge = o.slugEdge || "bottom";
    var slugY = (sEdge === "top") ? (T + gap + cutLen + 11) : (B - gap - cutLen - 3);

    var slugTxt = layer.textFrames.add();
    slugTxt.contents = note + doc.name + "  |  " + targetLabel + "  |  " + wU + " x " + hU + " " + unit + "  |  " + modeStr + "  |  " + dateStr;
    slugTxt.textRange.characterAttributes.size = 6.5;
    slugTxt.textRange.characterAttributes.fillColor = regColor;
    slugTxt.left = L + 12;
    slugTxt.top = slugY;

    if (o.slugPlates !== false) {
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
        targets.push({ rect: _regCombinedBounds(doc.selection), label: "Selection" });
      } else {
        targets.push({ rect: doc.artboards[activeIdx].artboardRect, label: "AB " + (activeIdx + 1) });
      }
    } else if (scope === "both") {
      targets.push({ rect: doc.artboards[activeIdx].artboardRect, label: "AB " + (activeIdx + 1) });
      if (hasSel) {
        targets.push({ rect: _regCombinedBounds(doc.selection), label: "Selection" });
      }
    } else if (scope === "selection") {
      if (!hasSel) {
        return _err("Select at least one object for Selection scope.");
      }
      targets.push({ rect: _regCombinedBounds(doc.selection), label: "Selection" });
    } else if (scope === "each_selected") {
      if (!hasSel) {
        return _err("Select one or more objects for Each Selected scope.");
      }
      for (var s = 0; s < doc.selection.length; s++) {
        targets.push({ rect: _regItemBounds(doc.selection[s]), label: "Item " + (s + 1) });
      }
    } else if (scope === "all") {
      for (var i = 0; i < doc.artboards.length; i++) {
        targets.push({ rect: doc.artboards[i].artboardRect, label: "AB " + (i + 1) });
      }
    } else {
      targets.push({ rect: doc.artboards[activeIdx].artboardRect, label: "AB " + (activeIdx + 1) });
    }

    for (var li = doc.layers.length - 1; li >= 0; li--) {
      if (doc.layers[li].name === "ARTIS_MARKS") {
        doc.layers[li].locked = false;
        doc.layers[li].remove();
      }
    }

    var marksLayer = doc.layers.add();
    marksLayer.name = "ARTIS_MARKS";

    for (var t = 0; t < targets.length; t++) {
      _regDrawOnRect(doc, marksLayer, targets[t].rect, o, targets[t].label);
    }

    marksLayer.locked = (o.lockLayer !== false);
    _refocusDoc(doc);
    return _ok("Applied marks on " + targets.length + " target(s) (ARTIS_MARKS).");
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

    if (found.length === 0) {
      return _err("No valid crease lines inside active artboard.");
    }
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
