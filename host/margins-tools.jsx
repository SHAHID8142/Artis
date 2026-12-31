/* ============================================================================
 * ARTIS — ARTBOARD MARGINS & FACING-PAGES ENGINE (Strict ES3 ExtendScript)
 * Automates single-page and multi-page artboard margin guides, Odd/Even facing
 * spine mirroring (LTR & RTL), custom independent Odd/Even margins, column/row
 * modular grids, header/footer lines, center crosshairs, and bleed guides.
 *
 * All public functions are namespaced `Artis_Margins_*`.
 * Depends on _ok / _err / _requireDoc / _refocusDoc from host/index.jsx.
 * ========================================================================== */

var _ARTIS_MARGINS_LAYER = "ARTIS_MARGINS";
var _ARTIS_MARGINS_TAG = "ARTIS_MARGIN_AB:";

/* ---------- ES3 Unit, Color & Geometry Helpers ---------- */

function _mrgToPt(val, unit) {
  var n = Number(val);
  if (isNaN(n) || !isFinite(n)) return 0;
  if (unit === "mm") return n * (72 / 25.4);
  if (unit === "cm") return n * (72 / 2.54);
  if (unit === "in") return n * 72;
  return n;
}

function _mrgDocUnit(doc) {
  try {
    var ru = doc.rulerUnits;
    if (ru === RulerUnits.Millimeters) return "mm";
    if (ru === RulerUnits.Centimeters) return "cm";
    if (ru === RulerUnits.Inches) return "in";
    if (ru === RulerUnits.Pixels) return "px";
    return "pt";
  } catch (e) {
    return "mm";
  }
}

function _mrgMakeColor(doc, c, m, y, k, r, g, b) {
  if (doc.documentColorSpace === DocumentColorSpace.CMYK) {
    var col = new CMYKColor();
    col.cyan = c; col.magenta = m; col.yellow = y; col.black = k;
    return col;
  }
  var rgb = new RGBColor();
  rgb.red = r; rgb.green = g; rgb.blue = b;
  return rgb;
}

function _mrgParseRange(rangeStr, total) {
  if (total <= 0) return [];
  var s = String(rangeStr || "").replace(/\s+/g, "");
  if (!s) {
    var all = [];
    for (var i = 0; i < total; i++) all.push(i);
    return all;
  }
  var seen = {};
  var parts = s.split(",");
  for (var p = 0; p < parts.length; p++) {
    var tok = parts[p];
    if (!tok) continue;
    var dash = tok.indexOf("-");
    if (dash >= 0) {
      var aStr = tok.substring(0, dash);
      var bStr = tok.substring(dash + 1);
      var a = aStr ? parseInt(aStr, 10) : 1;
      var b = bStr ? parseInt(bStr, 10) : total;
      if (isNaN(a) || isNaN(b)) continue;
      if (a > b) { var t = a; a = b; b = t; }
      if (a < 1) a = 1;
      if (b > total) b = total;
      for (var k = a; k <= b; k++) seen[k - 1] = true;
    } else {
      var v = parseInt(tok, 10);
      if (!isNaN(v) && v >= 1 && v <= total) seen[v - 1] = true;
    }
  }
  var out = [];
  for (var idx = 0; idx < total; idx++) {
    if (seen[idx]) out.push(idx);
  }
  return out;
}

function _mrgResolveTargets(o, doc) {
  var total = doc.artboards.length;
  if (total <= 0) return [];
  var scope = o.scope || "active";
  var act = doc.artboards.getActiveArtboardIndex();
  if (act < 0 || act >= total) act = 0;
  var startPage = parseInt(o.startPage, 10);
  if (isNaN(startPage) || startPage < 1) startPage = 1;

  if (scope === "active") return [act];

  var base = [];
  if (scope === "range") {
    base = _mrgParseRange(o.range, total);
  } else {
    for (var i = 0; i < total; i++) base.push(i);
  }

  if (scope === "odd" || scope === "even") {
    var filt = [];
    for (var j = 0; j < base.length; j++) {
      var pg = startPage + base[j];
      var isOdd = (pg % 2) === 1;
      if ((scope === "odd" && isOdd) || (scope === "even" && !isOdd)) {
        filt.push(base[j]);
      }
    }
    return filt;
  }

  if (scope === "range" && (o.rangeParity === "odd" || o.rangeParity === "even")) {
    var rf = [];
    for (var r = 0; r < base.length; r++) {
      var rpg = startPage + base[r];
      var rodd = (rpg % 2) === 1;
      if ((o.rangeParity === "odd" && rodd) || (o.rangeParity === "even" && !rodd)) {
        rf.push(base[r]);
      }
    }
    return rf;
  }

  return base;
}

function _mrgResolveMarginsPt(o, unit, pageNumber) {
  var mode = o.layoutMode || "uniform";
  var dir = (o.direction === "rtl") ? "rtl" : "ltr";
  var isOdd = (pageNumber % 2) === 1;
  var top = 0, bottom = 0, left = 0, right = 0;

  if (mode === "facing") {
    top = Math.max(0, _mrgToPt(o.top, unit));
    bottom = Math.max(0, _mrgToPt(o.bottom, unit));
    var inside = Math.max(0, _mrgToPt(o.inside, unit));
    var outside = Math.max(0, _mrgToPt(o.outside, unit));
    var spineLeft = (dir === "ltr") ? isOdd : !isOdd;
    left = spineLeft ? inside : outside;
    right = spineLeft ? outside : inside;
  } else if (mode === "custom") {
    if (isOdd) {
      top = Math.max(0, _mrgToPt(o.oddTop, unit));
      bottom = Math.max(0, _mrgToPt(o.oddBottom, unit));
      left = Math.max(0, _mrgToPt(o.oddLeft, unit));
      right = Math.max(0, _mrgToPt(o.oddRight, unit));
    } else {
      top = Math.max(0, _mrgToPt(o.evenTop, unit));
      bottom = Math.max(0, _mrgToPt(o.evenBottom, unit));
      left = Math.max(0, _mrgToPt(o.evenLeft, unit));
      right = Math.max(0, _mrgToPt(o.evenRight, unit));
    }
  } else {
    top = Math.max(0, _mrgToPt(o.top, unit));
    bottom = Math.max(0, _mrgToPt(o.bottom, unit));
    left = Math.max(0, _mrgToPt(o.left, unit));
    right = Math.max(0, _mrgToPt(o.right, unit));
  }

  return { top: top, bottom: bottom, left: left, right: right, isOdd: isOdd };
}

function _mrgFindLayer(doc) {
  for (var i = 0; i < doc.layers.length; i++) {
    if (doc.layers[i].name === _ARTIS_MARGINS_LAYER) return doc.layers[i];
  }
  return null;
}

function _mrgEnsureLayer(doc) {
  var lyr = _mrgFindLayer(doc);
  if (!lyr) {
    lyr = doc.layers.add();
    lyr.name = _ARTIS_MARGINS_LAYER;
    try { lyr.move(doc, ElementPlacement.PLACEATBEGINNING); } catch (e) {}
  }
  lyr.visible = true;
  lyr.locked = false;
  try { lyr.printable = false; } catch (ep) {}
  return lyr;
}

function _mrgClearArtboardItems(lyr, targetMap) {
  var removed = 0;
  for (var i = lyr.pageItems.length - 1; i >= 0; i--) {
    var it = lyr.pageItems[i];
    try {
      if (!targetMap) {
        it.locked = false;
        it.hidden = false;
        it.remove();
        removed++;
      } else {
        var note = String(it.note || "");
        if (note.indexOf(_ARTIS_MARGINS_TAG) === 0) {
          var abIdx = parseInt(note.substring(_ARTIS_MARGINS_TAG.length), 10);
          if (targetMap[abIdx]) {
            it.locked = false;
            it.hidden = false;
            it.remove();
            removed++;
          }
        }
      }
    } catch (e) {}
  }
  return removed;
}

function _mrgStylePath(pathItem, isGuide, strokeCol, weightPt, dashed, tag) {
  pathItem.filled = false;
  if (isGuide) {
    pathItem.stroked = false;
    pathItem.guides = true;
  } else {
    pathItem.guides = false;
    pathItem.stroked = true;
    pathItem.strokeColor = strokeCol;
    pathItem.strokeWidth = weightPt || 0.35;
    if (dashed) {
      try { pathItem.strokeDashes = [3, 2]; } catch (e) {}
    }
  }
  try { pathItem.note = tag; } catch (en) {}
}

function _mrgAddLine(lyr, x1, y1, x2, y2, isGuide, strokeCol, weightPt, dashed, tag) {
  var p = lyr.pathItems.add();
  p.setEntirePath([[x1, y1], [x2, y2]]);
  p.closed = false;
  _mrgStylePath(p, isGuide, strokeCol, weightPt, dashed, tag);
  return p;
}

function _mrgAddRect(lyr, left, top, w, h, isGuide, strokeCol, weightPt, dashed, tag) {
  var r = lyr.pathItems.rectangle(top, left, w, h);
  _mrgStylePath(r, isGuide, strokeCol, weightPt, dashed, tag);
  return r;
}

/* ============================================================================
 * PUBLIC API (Artis_Margins_*)
 * ========================================================================== */

function Artis_Margins_inspect() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var total = doc.artboards.length;
    var act = doc.artboards.getActiveArtboardIndex();
    if (act < 0 || act >= total) act = 0;
    var ab = doc.artboards[act];
    var rc = ab.artboardRect;
    var wPt = Math.round(Math.abs(rc[2] - rc[0]) * 100) / 100;
    var hPt = Math.round(Math.abs(rc[1] - rc[3]) * 100) / 100;
    var lyr = _mrgFindLayer(doc);
    var unit = _mrgDocUnit(doc);

    return _ok(
      total + " artboard(s) · Active #" + (act + 1),
      [],
      {
        unit: unit,
        totalArtboards: total,
        activeIndex: act,
        activeName: ab.name || ("Artboard " + (act + 1)),
        activeW: wPt,
        activeH: hPt,
        hasLayer: !!lyr,
        layerLocked: lyr ? !!lyr.locked : false,
        layerVisible: lyr ? !!lyr.visible : true,
        itemCount: lyr ? lyr.pageItems.length : 0
      }
    );
  } catch (e) {
    return _err("Margins inspect error: " + e.message);
  }
}

function Artis_Margins_apply(opts) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var o = opts || {};
    var unit = (o.unit && o.unit !== "auto") ? o.unit : _mrgDocUnit(doc);
    var indices = _mrgResolveTargets(o, doc);
    if (indices.length === 0) {
      return _err("No artboards match the selected page scope / range.");
    }

    var startPage = parseInt(o.startPage, 10);
    if (isNaN(startPage) || startPage < 1) startPage = 1;
    var isGuide = (o.guideStyle !== "lines");
    var isEdges = (o.guideShape === "edges");
    var replaceExisting = (o.replaceExisting !== false);
    var lockLayer = (o.lockLayer !== false);

    var cols = parseInt(o.cols, 10);
    if (isNaN(cols) || cols < 1) cols = 1;
    if (cols > 24) cols = 24;
    var colGutterPt = Math.max(0, _mrgToPt(o.colGutter, unit));

    var rows = parseInt(o.rows, 10);
    if (isNaN(rows) || rows < 1) rows = 1;
    if (rows > 24) rows = 24;
    var rowGutterPt = Math.max(0, _mrgToPt(o.rowGutter, unit));

    var showHeaderFooter = !!o.showHeaderFooter;
    var headerOffPt = Math.max(0, _mrgToPt(o.headerOffset, unit));
    var footerOffPt = Math.max(0, _mrgToPt(o.footerOffset, unit));

    var showBleed = !!o.showBleed;
    var bleedPt = Math.max(0, _mrgToPt(o.bleed, unit));
    var showCenter = !!o.showCenter;
    var centerTo = o.centerTo || "margins";

    // Preserve previous layer and selection
    var prevLayer = null;
    try { prevLayer = doc.activeLayer; } catch (e0) {}
    var prevSel = [];
    try {
      if (doc.selection && doc.selection.typename !== "TextRange" && doc.selection.length) {
        for (var si = 0; si < doc.selection.length; si++) prevSel.push(doc.selection[si]);
      }
    } catch (e1) {}

    var lyr = _mrgEnsureLayer(doc);
    doc.activeLayer = lyr;

    if (replaceExisting) {
      var targetMap = {};
      for (var ti = 0; ti < indices.length; ti++) targetMap[indices[ti]] = true;
      _mrgClearArtboardItems(lyr, targetMap);
    }

    var colMargin = _mrgMakeColor(doc, 100, 0, 0, 0, 0, 174, 239);
    var colGrid   = _mrgMakeColor(doc, 65, 0, 0, 0, 72, 198, 245);
    var colBleed  = _mrgMakeColor(doc, 0, 100, 0, 0, 236, 0, 140);
    var colAux    = _mrgMakeColor(doc, 0, 55, 100, 0, 242, 140, 38);

    var appliedCount = 0;
    var guideCount = 0;
    var warnings = [];

    for (var k = 0; k < indices.length; k++) {
      var abIdx = indices[k];
      var ab = doc.artboards[abIdx];
      var rc = ab.artboardRect; // [left, top, right, bottom] Y-up
      var abL = rc[0], abT = rc[1], abR = rc[2], abB = rc[3];
      var abW = abR - abL;
      var abH = abT - abB;
      var pgNum = startPage + abIdx;
      var m = _mrgResolveMarginsPt(o, unit, pgNum);

      var liveW = abW - m.left - m.right;
      var liveH = abH - m.top - m.bottom;
      if (liveW <= 0.5 || liveH <= 0.5) {
        warnings.push("Skipped Artboard #" + (abIdx + 1) + " (margins exceed artboard size).");
        continue;
      }

      var tag = _ARTIS_MARGINS_TAG + abIdx;
      var boxL = abL + m.left;
      var boxT = abT - m.top;
      var boxR = abR - m.right;
      var boxB = abB + m.bottom;

      // 1. Margin boundary (closed box OR 4 full-edge cross lines)
      if (isEdges) {
        _mrgAddLine(lyr, abL, boxT, abR, boxT, isGuide, colMargin, 0.4, false, tag);
        _mrgAddLine(lyr, abL, boxB, abR, boxB, isGuide, colMargin, 0.4, false, tag);
        _mrgAddLine(lyr, boxL, abT, boxL, abB, isGuide, colMargin, 0.4, false, tag);
        _mrgAddLine(lyr, boxR, abT, boxR, abB, isGuide, colMargin, 0.4, false, tag);
        guideCount += 4;
      } else {
        _mrgAddRect(lyr, boxL, boxT, liveW, liveH, isGuide, colMargin, 0.4, false, tag);
        guideCount += 1;
      }

      // 2. Column vertical guides inside live area
      if (cols > 1) {
        var totalCG = colGutterPt * (cols - 1);
        if (totalCG < liveW - 1) {
          var colW = (liveW - totalCG) / cols;
          for (var c = 1; c < cols; c++) {
            var x1 = boxL + c * colW + (c - 1) * colGutterPt;
            _mrgAddLine(lyr, x1, boxT, x1, boxB, isGuide, colGrid, 0.3, false, tag);
            guideCount++;
            if (colGutterPt > 0.01) {
              var x2 = x1 + colGutterPt;
              _mrgAddLine(lyr, x2, boxT, x2, boxB, isGuide, colGrid, 0.3, false, tag);
              guideCount++;
            }
          }
        } else {
          warnings.push("Artboard #" + (abIdx + 1) + ": column gutters exceed live width.");
        }
      }

      // 3. Row horizontal guides inside live area
      if (rows > 1) {
        var totalRG = rowGutterPt * (rows - 1);
        if (totalRG < liveH - 1) {
          var rowH = (liveH - totalRG) / rows;
          for (var r = 1; r < rows; r++) {
            var y1 = boxT - (r * rowH + (r - 1) * rowGutterPt);
            _mrgAddLine(lyr, boxL, y1, boxR, y1, isGuide, colGrid, 0.3, false, tag);
            guideCount++;
            if (rowGutterPt > 0.01) {
              var y2 = y1 - rowGutterPt;
              _mrgAddLine(lyr, boxL, y2, boxR, y2, isGuide, colGrid, 0.3, false, tag);
              guideCount++;
            }
          }
        } else {
          warnings.push("Artboard #" + (abIdx + 1) + ": row gutters exceed live height.");
        }
      }

      // 4. Optional Header & Footer safe lines
      if (showHeaderFooter) {
        if (headerOffPt > 0.1 && (boxT - headerOffPt) > (boxB + 0.5)) {
          var hy = boxT - headerOffPt;
          _mrgAddLine(lyr, boxL, hy, boxR, hy, isGuide, colAux, 0.3, true, tag);
          guideCount++;
        }
        if (footerOffPt > 0.1 && (boxB + footerOffPt) < (boxT - 0.5)) {
          var fy = boxB + footerOffPt;
          _mrgAddLine(lyr, boxL, fy, boxR, fy, isGuide, colAux, 0.3, true, tag);
          guideCount++;
        }
      }

      // 5. Optional Center Crosshairs
      if (showCenter) {
        var cx = (centerTo === "artboard") ? (abL + abW * 0.5) : (boxL + liveW * 0.5);
        var cy = (centerTo === "artboard") ? (abT - abH * 0.5) : (boxT - liveH * 0.5);
        var cL = (centerTo === "artboard") ? abL : boxL;
        var cR = (centerTo === "artboard") ? abR : boxR;
        var cT = (centerTo === "artboard") ? abT : boxT;
        var cB = (centerTo === "artboard") ? abB : boxB;
        _mrgAddLine(lyr, cx, cT, cx, cB, isGuide, colAux, 0.25, true, tag);
        _mrgAddLine(lyr, cL, cy, cR, cy, isGuide, colAux, 0.25, true, tag);
        guideCount += 2;
      }

      // 6. Optional Bleed Box outside artboard
      if (showBleed && bleedPt > 0.05) {
        _mrgAddRect(lyr, abL - bleedPt, abT + bleedPt, abW + bleedPt * 2, abH + bleedPt * 2, isGuide, colBleed, 0.35, true, tag);
        guideCount++;
      }

      appliedCount++;
    }

    // Lock margins layer if requested and restore user's previous active layer & selection
    if (prevLayer && prevLayer !== lyr) {
      try { doc.activeLayer = prevLayer; } catch (el) {}
    } else if (doc.layers.length > 1) {
      for (var li = 0; li < doc.layers.length; li++) {
        if (doc.layers[li] !== lyr && !doc.layers[li].locked && doc.layers[li].visible) {
          try { doc.activeLayer = doc.layers[li]; } catch (el2) {}
          break;
        }
      }
    }
    lyr.locked = lockLayer;
    try {
      doc.selection = null;
      if (prevSel.length > 0) doc.selection = prevSel;
    } catch (es) {}

    if (appliedCount === 0) {
      return _err(warnings.length ? warnings[0] : "Margins could not be applied to any artboard.");
    }

    var modeLbl = (o.layoutMode === "facing")
      ? ("Facing " + ((o.direction === "rtl") ? "RTL" : "LTR"))
      : ((o.layoutMode === "custom") ? "Custom Odd/Even" : "Uniform");
    _refocusDoc(doc);
    return _ok(
      "Applied " + modeLbl + " margins to " + appliedCount + " artboard(s) (" + guideCount + " guide(s)).",
      warnings,
      {
        artboards: appliedCount,
        guides: guideCount,
        layerLocked: !!lyr.locked,
        layerVisible: !!lyr.visible
      }
    );
  } catch (e) {
    return _err("Apply margins failed: " + e.message);
  }
}

function Artis_Margins_clear(opts) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var lyr = _mrgFindLayer(doc);
    if (!lyr) return _ok("No Artis margins layer to clear.");

    var o = opts || {};
    var clearAll = (o.clearMode === "all");
    var wasLocked = !!lyr.locked;
    var wasVisible = !!lyr.visible;

    lyr.visible = true;
    lyr.locked = false;

    var removed = 0;
    if (clearAll) {
      removed = lyr.pageItems.length;
      if (doc.layers.length > 1) {
        lyr.remove();
        _refocusDoc(doc);
        return _ok("Cleared all Artis margins (" + removed + " item(s)).", [], { hasLayer: false });
      }
      removed = _mrgClearArtboardItems(lyr, null);
    } else {
      var indices = _mrgResolveTargets(o, doc);
      var map = {};
      for (var i = 0; i < indices.length; i++) map[indices[i]] = true;
      removed = _mrgClearArtboardItems(lyr, map);
      if (lyr.pageItems.length === 0 && doc.layers.length > 1) {
        lyr.remove();
        _refocusDoc(doc);
        return _ok("Cleared " + removed + " margin item(s) and removed empty layer.", [], { hasLayer: false });
      }
    }

    lyr.visible = wasVisible;
    lyr.locked = wasLocked;
    _refocusDoc(doc);
    return _ok("Cleared " + removed + " margin item(s).", [], { hasLayer: true, remaining: lyr.pageItems.length });
  } catch (e) {
    return _err("Clear margins failed: " + e.message);
  }
}

function Artis_Margins_toggleLayer(action) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var lyr = _mrgFindLayer(doc);
    if (!lyr) return _err("No ARTIS_MARGINS layer exists yet.");

    if (action === "lock") {
      lyr.locked = !lyr.locked;
      return _ok(lyr.locked ? "ARTIS_MARGINS locked." : "ARTIS_MARGINS unlocked.", [], {
        layerLocked: !!lyr.locked,
        layerVisible: !!lyr.visible
      });
    }
    lyr.visible = !lyr.visible;
    return _ok(lyr.visible ? "ARTIS_MARGINS shown." : "ARTIS_MARGINS hidden.", [], {
      layerLocked: !!lyr.locked,
      layerVisible: !!lyr.visible
    });
  } catch (e) {
    return _err("Toggle margins layer failed: " + e.message);
  }
}
