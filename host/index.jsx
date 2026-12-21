#target illustrator

/* ============================================================================
 * Workflow Boost — Cross-Version & Cross-OS ExtendScript Engine (ES3-safe)
 * Compatible with Adobe Illustrator CC 2014+ on Windows & macOS
 * ========================================================================== */

function _esc(str) {
  return String(str)
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n");
}

function _json(ok, message) {
  return '{"ok":' + (ok ? "true" : "false") + ',"message":"' + _esc(message) + '"}';
}

function _refocusDoc(doc) {
  try {
    if (doc && typeof doc.activate === "function") {
      doc.activate();
    }
  } catch (e) {}
}

function _getDoc() {
  if (app.documents.length === 0) {
    return null;
  }
  return app.activeDocument;
}

function _getSel(doc, minCount) {
  if (!doc || !doc.selection || doc.selection.length < (minCount || 1)) {
    return null;
  }
  return doc.selection;
}

function _getSelectionBounds(sel) {
  var left = Infinity, top = -Infinity, right = -Infinity, bottom = Infinity;
  for (var i = 0; i < sel.length; i++) {
    var b = sel[i].geometricBounds;
    if (b[0] < left) left = b[0];
    if (b[1] > top) top = b[1];
    if (b[2] > right) right = b[2];
    if (b[3] < bottom) bottom = b[3];
  }
  return [left, top, right, bottom];
}

function _sanitizeName(name) {
  return String(name).replace(/[\\\/:\*\?"<>\|]/g, "_").replace(/^\s+|\s+$/g, "") || "artboard";
}

function _getRulerUnitInfo(doc) {
  if (!doc) return { label: "pt", ptFactor: 1 };
  var u = doc.rulerUnits;
  if (u === RulerUnits.Inches) return { label: "in", ptFactor: 72 };
  if (u === RulerUnits.Millimeters) return { label: "mm", ptFactor: 72 / 25.4 };
  if (u === RulerUnits.Centimeters) return { label: "cm", ptFactor: 72 / 2.54 };
  if (u === RulerUnits.Picas) return { label: "pc", ptFactor: 12 };
  if (u === RulerUnits.Pixels) return { label: "px", ptFactor: 1 };
  if (typeof RulerUnits.Qs !== "undefined" && u === RulerUnits.Qs) return { label: "Q", ptFactor: 72 / 101.6 };
  return { label: "pt", ptFactor: 1 };
}

function WB_getDocumentUnits() {
  try {
    var doc = _getDoc();
    var info = _getRulerUnitInfo(doc);
    return '{"ok":true,"unit":"' + _esc(info.label) + '"}';
  } catch (e) {
    return '{"ok":false,"unit":"pt"}';
  }
}

/* ============================================================================
 * 1. QUICK MACROS
 * ========================================================================== */

function WB_openFindAndReplace() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var cmds = ["Find and Replace", "Find and Replace...", "Find..."];
    for (var i = 0; i < cmds.length; i++) {
      try {
        app.executeMenuCommand(cmds[i]);
        return _json(true, "Opened Find and Replace.");
      } catch (innerErr) {}
    }
    return _json(false, "Could not open Find and Replace in this Illustrator version.");
  } catch (e) {
    return _json(false, "Find and Replace failed: " + e.message);
  }
}

function WB_fitArtboardToArtwork() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var idx = doc.artboards.getActiveArtboardIndex();
    if (doc.selection && doc.selection.length > 0) {
      doc.fitArtboardToSelectedArt(idx);
      return _json(true, "Fit active artboard to selection.");
    }
    app.executeMenuCommand("Fit Artboard to artwork bounds");
    return _json(true, "Fit active artboard to artwork.");
  } catch (e) {
    return _json(false, "Could not fit artboard: " + e.message);
  }
}

function WB_expandAppearance() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 1);
    if (!sel) return _json(false, "Select objects first.");
    app.executeMenuCommand("expandStyle");
    return _json(true, "Expanded appearance.");
  } catch (e) {
    return _json(false, "Expand appearance failed: " + e.message);
  }
}

function WB_selectSameFill() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 1);
    if (!sel) return _json(false, "Select one object with a fill first.");
    app.executeMenuCommand("Find Fill Color menu item");
    return _json(true, "Selected " + doc.selection.length + " matching object(s).");
  } catch (e) {
    return _json(false, "Select same fill failed: " + e.message);
  }
}

function WB_selectSameStroke() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 1);
    if (!sel) return _json(false, "Select one object with a stroke first.");
    app.executeMenuCommand("Find Stroke Color menu item");
    return _json(true, "Selected " + doc.selection.length + " matching object(s).");
  } catch (e) {
    return _json(false, "Select same stroke failed: " + e.message);
  }
}

function WB_selectSameFillAndStroke() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 1);
    if (!sel) return _json(false, "Select one object first.");
    app.executeMenuCommand("Find Fill & Stroke menu item");
    return _json(true, "Selected " + doc.selection.length + " matching object(s).");
  } catch (e) {
    return _json(false, "Select same fill & stroke failed: " + e.message);
  }
}

function WB_removeEmptyTextFrames() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var removed = 0;
    for (var i = doc.textFrames.length - 1; i >= 0; i--) {
      var tf = doc.textFrames[i];
      if (!tf.locked && !tf.hidden) {
        var txt = String(tf.contents).replace(/^\s+|\s+$/g, "");
        if (txt.length === 0) {
          tf.remove();
          removed++;
        }
      }
    }
    return _json(true, "Removed " + removed + " empty text frame(s).");
  } catch (e) {
    return _json(false, "Cleanup failed: " + e.message);
  }
}

function WB_removeAllGuides() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var prevLevel = app.userInteractionLevel;
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    try {
      app.executeMenuCommand("clearguide");
    } finally {
      app.userInteractionLevel = prevLevel;
    }
    return _json(true, "Removed all guides.");
  } catch (e) {
    return _json(false, "Remove guides failed: " + e.message);
  }
}

function WB_togglePageTiling() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    app.executeMenuCommand("pagetiling");
    return _json(true, "Toggled page tiling.");
  } catch (e) {
    return _json(false, "Toggle page tiling failed: " + e.message);
  }
}

function WB_applyDropShadow() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 1);
    if (!sel) return _json(false, "Select at least one object first.");
    var xml = '<LiveEffect name="Adobe Drop Shadow"><Dict data="I blrs 5 R opcn 75 R xoff 4 R yoff 4 R uneo 0"/></LiveEffect>';
    for (var i = 0; i < sel.length; i++) {
      sel[i].applyEffect(xml);
    }
    return _json(true, "Applied drop shadow to " + sel.length + " object(s).");
  } catch (e) {
    return _json(false, "Drop shadow failed: " + e.message);
  }
}

function WB_offsetPath() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 1);
    if (!sel) return _json(false, "Select at least one path first.");
    var cmds = ["OffsetPath v23", "OffsetPath v22", "OffsetPath"];
    for (var i = 0; i < cmds.length; i++) {
      try {
        app.executeMenuCommand(cmds[i]);
        return _json(true, "Opened Object > Path > Offset Path.");
      } catch (innerErr) {}
    }
    return _json(false, "Could not open Object > Path > Offset Path in this Illustrator version.");
  } catch (e) {
    return _json(false, "Offset Path failed: " + e.message);
  }
}

/* ============================================================================
 * 2. ALIGN & SIZE
 * ========================================================================== */

function _alignToArtboard(mode) {
  var doc = _getDoc();
  if (!doc) return _json(false, "Open a document first.");
  var sel = _getSel(doc, 1);
  if (!sel) return _json(false, "Select at least one object first.");

  var ab = doc.artboards[doc.artboards.getActiveArtboardIndex()].artboardRect;
  var abCx = (ab[0] + ab[2]) / 2;
  var abCy = (ab[1] + ab[3]) / 2;

  var sb = _getSelectionBounds(sel);
  var selCx = (sb[0] + sb[2]) / 2;
  var selCy = (sb[1] + sb[3]) / 2;

  var dx = (mode === "both" || mode === "h") ? (abCx - selCx) : 0;
  var dy = (mode === "both" || mode === "v") ? (abCy - selCy) : 0;

  for (var i = 0; i < sel.length; i++) {
    sel[i].translate(dx, dy);
  }
  return _json(true, "Aligned selection to active artboard.");
}

function WB_centerOnArtboard() {
  try { return _alignToArtboard("both"); } catch (e) { return _json(false, e.message); }
}
function WB_alignToArtboardH() {
  try { return _alignToArtboard("h"); } catch (e) { return _json(false, e.message); }
}
function WB_alignToArtboardV() {
  try { return _alignToArtboard("v"); } catch (e) { return _json(false, e.message); }
}

function WB_alignToArtboardAnchor(pos) {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 1);
    if (!sel) return _json(false, "Select at least one object first.");

    var ab = doc.artboards[doc.artboards.getActiveArtboardIndex()].artboardRect;
    var abL = ab[0], abT = ab[1], abR = ab[2], abB = ab[3];
    var abCx = (abL + abR) / 2;
    var abCy = (abT + abB) / 2;

    var sb = _getSelectionBounds(sel);
    var sL = sb[0], sT = sb[1], sR = sb[2], sB = sb[3];
    var sCx = (sL + sR) / 2;
    var sCy = (sT + sB) / 2;

    var p = String(pos || "mc");
    var v = p.charAt(0); // t, m, b
    var h = p.charAt(1); // l, c, r

    var dx = 0;
    if (h === "l") dx = abL - sL;
    else if (h === "r") dx = abR - sR;
    else dx = abCx - sCx;

    var dy = 0;
    if (v === "t") dy = abT - sT;
    else if (v === "b") dy = abB - sB;
    else dy = abCy - sCy;

    for (var i = 0; i < sel.length; i++) {
      sel[i].translate(dx, dy);
    }
    return _json(true, "Aligned to artboard (" + p.toUpperCase() + ").");
  } catch (e) {
    return _json(false, "Align anchor failed: " + e.message);
  }
}

function WB_matchWidthToFirst(keepProportions) {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 2);
    if (!sel) return _json(false, "Select at least 2 objects first.");
    var targetW = sel[0].width;
    var lock = keepProportions === true || keepProportions === "true";
    for (var i = 1; i < sel.length; i++) {
      var oldW = sel[i].width;
      if (lock && oldW > 0) {
        var ratio = targetW / oldW;
        sel[i].width = targetW;
        sel[i].height = sel[i].height * ratio;
      } else {
        sel[i].width = targetW;
      }
    }
    return _json(true, "Matched width" + (lock ? " (proportions locked)." : "."));
  } catch (e) {
    return _json(false, "Match width failed: " + e.message);
  }
}

function WB_matchHeightToFirst(keepProportions) {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 2);
    if (!sel) return _json(false, "Select at least 2 objects first.");
    var targetH = sel[0].height;
    var lock = keepProportions === true || keepProportions === "true";
    for (var i = 1; i < sel.length; i++) {
      var oldH = sel[i].height;
      if (lock && oldH > 0) {
        var ratio = targetH / oldH;
        sel[i].height = targetH;
        sel[i].width = sel[i].width * ratio;
      } else {
        sel[i].height = targetH;
      }
    }
    return _json(true, "Matched height" + (lock ? " (proportions locked)." : "."));
  } catch (e) {
    return _json(false, "Match height failed: " + e.message);
  }
}

function WB_distributeHorizontal(gapStr) {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 2);
    if (!sel) return _json(false, "Select at least 2 objects first.");
    var info = _getRulerUnitInfo(doc);
    var gapInput = parseFloat(gapStr);
    if (isNaN(gapInput)) gapInput = 0;
    var gapPt = gapInput * info.ptFactor;

    var items = [];
    for (var i = 0; i < sel.length; i++) items.push(sel[i]);
    items.sort(function (a, b) { return a.left - b.left; });

    var cursor = items[0].left + items[0].width + gapPt;
    for (var j = 1; j < items.length; j++) {
      items[j].left = cursor;
      cursor += items[j].width + gapPt;
    }
    return _json(true, "Distributed " + items.length + " items with " + gapInput + " " + info.label + " X gap.");
  } catch (e) {
    return _json(false, "Distribute X failed: " + e.message);
  }
}

function WB_distributeVertical(gapStr) {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 2);
    if (!sel) return _json(false, "Select at least 2 objects first.");
    var info = _getRulerUnitInfo(doc);
    var gapInput = parseFloat(gapStr);
    if (isNaN(gapInput)) gapInput = 0;
    var gapPt = gapInput * info.ptFactor;

    var items = [];
    for (var i = 0; i < sel.length; i++) items.push(sel[i]);
    items.sort(function (a, b) { return b.top - a.top; });

    var cursor = items[0].top - items[0].height - gapPt;
    for (var j = 1; j < items.length; j++) {
      items[j].top = cursor;
      cursor -= items[j].height + gapPt;
    }
    return _json(true, "Distributed " + items.length + " items with " + gapInput + " " + info.label + " Y gap.");
  } catch (e) {
    return _json(false, "Distribute Y failed: " + e.message);
  }
}

/* ============================================================================
 * 3. LAYERS & ARTBOARDS
 * ========================================================================== */

function WB_artboardFromSelection() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 1);
    if (!sel) return _json(false, "Select objects to wrap in an artboard.");
    var bounds = _getSelectionBounds(sel);
    doc.artboards.add(bounds);
    return _json(true, "Created artboard #" + doc.artboards.length + ".");
  } catch (e) {
    return _json(false, "Create artboard failed: " + e.message);
  }
}

function WB_renameArtboards(prefix) {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var p = (prefix !== undefined && prefix !== null) ? String(prefix) : "Artboard-";
    var total = doc.artboards.length;
    for (var i = 0; i < total; i++) {
      var num = (total >= 10 && i + 1 < 10) ? "0" + (i + 1) : String(i + 1);
      doc.artboards[i].name = p + num;
    }
    return _json(true, "Renamed " + total + " artboard(s).");
  } catch (e) {
    return _json(false, "Rename failed: " + e.message);
  }
}

function _pruneEmptyLayers(container, doc) {
  var removed = 0;
  for (var i = container.layers.length - 1; i >= 0; i--) {
    var lyr = container.layers[i];
    removed += _pruneEmptyLayers(lyr, doc);
    if (lyr.pageItems.length === 0 && lyr.layers.length === 0) {
      if (container === doc && doc.layers.length <= 1) continue;
      lyr.locked = false;
      lyr.remove();
      removed++;
    }
  }
  return removed;
}

function WB_deleteEmptyLayers() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var removed = _pruneEmptyLayers(doc, doc);
    return _json(true, "Deleted " + removed + " empty layer(s).");
  } catch (e) {
    return _json(false, "Delete empty layers failed: " + e.message);
  }
}

function WB_sortLayersAZ() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var arr = [];
    for (var i = 0; i < doc.layers.length; i++) arr.push(doc.layers[i]);
    if (arr.length < 2) return _json(true, "Only one layer exists.");

    arr.sort(function (a, b) {
      var na = a.name.toLowerCase(), nb = b.name.toLowerCase();
      if (na < nb) return -1;
      if (na > nb) return 1;
      return 0;
    });

    for (var j = 0; j < arr.length; j++) {
      arr[j].move(doc, ElementPlacement.PLACEATEND);
    }
    return _json(true, "Sorted " + arr.length + " top-level layers A-Z.");
  } catch (e) {
    return _json(false, "Sort layers failed: " + e.message);
  }
}

function WB_groupSelection() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 1);
    if (!sel) return _json(false, "Select items to group first.");
    var grp = doc.activeLayer.groupItems.add();
    for (var i = sel.length - 1; i >= 0; i--) {
      sel[i].move(grp, ElementPlacement.PLACEATBEGINNING);
    }
    doc.selection = [grp];
    return _json(true, "Grouped selection.");
  } catch (e) {
    return _json(false, "Group failed: " + e.message);
  }
}

/* ============================================================================
 * 4. COLOR & SWATCHES
 * ========================================================================== */

function _unwrapColor(c) {
  if (!c) return null;
  if (c.typename === "SpotColor" && c.spot) return c.spot.color;
  return c;
}

function _colorKey(c) {
  if (c && c.typename === "SpotColor" && c.spot) {
    return "SPOT:" + c.spot.name;
  }
  c = _unwrapColor(c);
  if (!c) return null;
  if (c.typename === "RGBColor") {
    return "RGB(" + Math.round(c.red) + "," + Math.round(c.green) + "," + Math.round(c.blue) + ")";
  }
  if (c.typename === "CMYKColor") {
    return "CMYK(" + Math.round(c.cyan) + "," + Math.round(c.magenta) + "," + Math.round(c.yellow) + "," + Math.round(c.black) + ")";
  }
  if (c.typename === "GrayColor") {
    return "Gray(" + Math.round(c.gray) + ")";
  }
  return null;
}

function _colorToRgbTuple(c) {
  c = _unwrapColor(c);
  if (!c) return [0, 0, 0];
  if (c.typename === "RGBColor") {
    return [Math.round(c.red), Math.round(c.green), Math.round(c.blue)];
  }
  if (c.typename === "CMYKColor") {
    var r = Math.round(255 * (1 - c.cyan / 100) * (1 - c.black / 100));
    var g = Math.round(255 * (1 - c.magenta / 100) * (1 - c.black / 100));
    var b = Math.round(255 * (1 - c.yellow / 100) * (1 - c.black / 100));
    return [r, g, b];
  }
  if (c.typename === "GrayColor") {
    var v = Math.round(255 * (1 - c.gray / 100));
    return [v, v, v];
  }
  return [128, 128, 128];
}

function _isBlackColor(c) {
  c = _unwrapColor(c);
  if (!c) return false;
  if (c.typename === "CMYKColor") {
    return c.black >= 85 || (c.cyan >= 60 && c.magenta >= 60 && c.yellow >= 60 && c.black >= 50);
  }
  if (c.typename === "RGBColor") {
    return c.red <= 25 && c.green <= 25 && c.blue <= 25;
  }
  if (c.typename === "GrayColor") {
    return c.gray >= 85;
  }
  return false;
}

function _makeCmy100() {
  var c = new CMYKColor();
  c.cyan = 100;
  c.magenta = 100;
  c.yellow = 100;
  c.black = 0;
  return c;
}

function _collectColors(item, map, meta) {
  if (item.locked || item.hidden) return;
  if (item.typename === "PathItem") {
    if (item.filled) {
      var fk = _colorKey(item.fillColor);
      if (fk) {
        if (!map[fk]) map[fk] = { color: item.fillColor, count: 0, isSpot: item.fillColor.typename === "SpotColor" };
        map[fk].count++;
      }
    }
    if (item.stroked) {
      var sk = _colorKey(item.strokeColor);
      if (sk) {
        if (!map[sk]) map[sk] = { color: item.strokeColor, count: 0, isSpot: item.strokeColor.typename === "SpotColor" };
        map[sk].count++;
      }
    }
  } else if (item.typename === "TextFrame") {
    try {
      var ca = item.textRange.characterAttributes;
      if (ca.fillColor && ca.fillColor.typename !== "NoColor") {
        var tfk = _colorKey(ca.fillColor);
        if (tfk) {
          if (!map[tfk]) map[tfk] = { color: ca.fillColor, count: 0, isSpot: ca.fillColor.typename === "SpotColor" };
          map[tfk].count++;
        }
      }
      if (ca.strokeColor && ca.strokeColor.typename !== "NoColor") {
        var tsk = _colorKey(ca.strokeColor);
        if (tsk) {
          if (!map[tsk]) map[tsk] = { color: ca.strokeColor, count: 0, isSpot: ca.strokeColor.typename === "SpotColor" };
          map[tsk].count++;
        }
      }
    } catch (e1) {}
  } else if (item.typename === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) {
      _collectColors(item.pageItems[i], map, meta);
    }
  } else if (item.typename === "CompoundPathItem") {
    for (var j = 0; j < item.pathItems.length; j++) {
      _collectColors(item.pathItems[j], map, meta);
    }
  } else if (item.typename === "RasterItem" || item.typename === "PlacedItem") {
    meta.rasterCount++;
  }
}

function WB_scanDocumentColors() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var useSel = doc.selection && doc.selection.length > 0;
    var items = useSel ? doc.selection : doc.pageItems;
    var map = {};
    var meta = { rasterCount: 0 };

    if (useSel) {
      for (var i = 0; i < items.length; i++) _collectColors(items[i], map, meta);
    } else {
      for (var l = 0; l < doc.layers.length; l++) {
        if (doc.layers[l].locked || !doc.layers[l].visible) continue;
        for (var p = 0; p < doc.layers[l].pageItems.length; p++) {
          _collectColors(doc.layers[l].pageItems[p], map, meta);
        }
      }
    }

    var arr = [];
    for (var key in map) {
      if (map.hasOwnProperty(key)) {
        var rgb = _colorToRgbTuple(map[key].color);
        arr.push(
          '{"key":"' + _esc(key) + '","r":' + rgb[0] + ',"g":' + rgb[1] + ',"b":' + rgb[2] +
          ',"count":' + map[key].count + ',"isBlack":' + (_isBlackColor(map[key].color) ? "true" : "false") +
          ',"isSpot":' + (map[key].isSpot ? "true" : "false") + '}'
        );
      }
    }

    var spotsArr = [];
    for (var s = 0; s < doc.spots.length; s++) {
      var sp = doc.spots[s];
      if (sp.colorType === ColorModel.REGISTRATION) continue;
      var sKey = "SPOT:" + sp.name;
      if (map[sKey]) continue;
      var sRgb = _colorToRgbTuple(sp.color);
      spotsArr.push(
        '{"key":"' + _esc(sKey) + '","r":' + sRgb[0] + ',"g":' + sRgb[1] + ',"b":' + sRgb[2] +
        ',"count":0,"isBlack":' + (_isBlackColor(sp.color) ? "true" : "false") + ',"isSpot":true}'
      );
    }

    return '{"ok":true,"scope":"' + (useSel ? "selection" : "document") + '","rasterCount":' + meta.rasterCount + ',"colors":[' + arr.join(",") + '],"extraSpots":[' + spotsArr.join(",") + ']}';
  } catch (e) {
    return _json(false, "Scan colors failed: " + e.message);
  }
}

function _nearestColor(srcColor, keptList) {
  var sRgb = _colorToRgbTuple(srcColor);
  var best = keptList[0].color;
  var bestDist = Infinity;
  for (var i = 0; i < keptList.length; i++) {
    var kRgb = keptList[i].rgb;
    var dr = sRgb[0] - kRgb[0];
    var dg = sRgb[1] - kRgb[1];
    var db = sRgb[2] - kRgb[2];
    var d = dr * dr + dg * dg + db * db;
    if (d < bestDist) {
      bestDist = d;
      best = keptList[i].color;
    }
  }
  return best;
}

function _remapColorValue(c, keptMap, keptList, blackToCmy100) {
  var k = _colorKey(c);
  if (!k) return null;
  if (blackToCmy100 && _isBlackColor(c) && !keptMap[k]) {
    return _makeCmy100();
  }
  if (keptMap[k]) return null;
  if (keptList.length === 0) return blackToCmy100 && _isBlackColor(c) ? _makeCmy100() : null;
  return _nearestColor(c, keptList);
}

function _applyColorLimitToItem(item, keptMap, keptList, blackToCmy100, stats) {
  if (item.locked || item.hidden) return;
  if (item.typename === "PathItem") {
    if (item.filled) {
      var nf = _remapColorValue(item.fillColor, keptMap, keptList, blackToCmy100);
      if (nf) { item.fillColor = nf; stats.changed++; }
    }
    if (item.stroked) {
      var ns = _remapColorValue(item.strokeColor, keptMap, keptList, blackToCmy100);
      if (ns) { item.strokeColor = ns; stats.changed++; }
    }
  } else if (item.typename === "TextFrame") {
    try {
      var ca = item.textRange.characterAttributes;
      if (ca.fillColor && ca.fillColor.typename !== "NoColor") {
        var ntf = _remapColorValue(ca.fillColor, keptMap, keptList, blackToCmy100);
        if (ntf) { ca.fillColor = ntf; stats.changed++; }
      }
      if (ca.strokeColor && ca.strokeColor.typename !== "NoColor") {
        var nts = _remapColorValue(ca.strokeColor, keptMap, keptList, blackToCmy100);
        if (nts) { ca.strokeColor = nts; stats.changed++; }
      }
    } catch (e1) {}
  } else if (item.typename === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) {
      _applyColorLimitToItem(item.pageItems[i], keptMap, keptList, blackToCmy100, stats);
    }
  } else if (item.typename === "CompoundPathItem") {
    for (var j = 0; j < item.pathItems.length; j++) {
      _applyColorLimitToItem(item.pathItems[j], keptMap, keptList, blackToCmy100, stats);
    }
  }
}

function WB_applyColorLimit(keptKeysJoined, blackToCmy100, expandEffects, traceImages) {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var useSel = doc.selection && doc.selection.length > 0;

    if (expandEffects === true || expandEffects === "true") {
      try {
        if (!useSel) app.executeMenuCommand("selectall");
        app.executeMenuCommand("expandStyle");
      } catch (expErr) {}
    }

    var keptKeysArr = keptKeysJoined ? String(keptKeysJoined).split("|") : [];
    var keptSet = {};
    for (var k = 0; k < keptKeysArr.length; k++) {
      if (keptKeysArr[k]) keptSet[keptKeysArr[k]] = true;
    }

    if (traceImages === true || traceImages === "true") {
      var targetMax = Math.max(2, keptKeysArr.length || 3);
      var rasters = [];
      for (var r = 0; r < doc.rasterItems.length; r++) {
        if (!doc.rasterItems[r].locked && !doc.rasterItems[r].hidden) rasters.push(doc.rasterItems[r]);
      }
      for (var p = 0; p < doc.placedItems.length; p++) {
        if (!doc.placedItems[p].locked && !doc.placedItems[p].hidden) rasters.push(doc.placedItems[p]);
      }
      for (var t = 0; t < rasters.length; t++) {
        try {
          var pluginItem = rasters[t].trace();
          pluginItem.tracing.tracingOptions.palette = TracingPaletteType.LIMITED;
          pluginItem.tracing.tracingOptions.maxColors = targetMax;
          pluginItem.tracing.expandTracing();
        } catch (trErr) {}
      }
    }

    /* Collect actual color objects for kept keys */
    var allMap = {};
    var meta = { rasterCount: 0 };
    if (useSel && doc.selection && doc.selection.length > 0) {
      for (var s = 0; s < doc.selection.length; s++) _collectColors(doc.selection[s], allMap, meta);
    } else {
      for (var l = 0; l < doc.layers.length; l++) {
        if (doc.layers[l].locked || !doc.layers[l].visible) continue;
        for (var pi = 0; pi < doc.layers[l].pageItems.length; pi++) {
          _collectColors(doc.layers[l].pageItems[pi], allMap, meta);
        }
      }
    }

    var keptList = [];
    for (var key in keptSet) {
      if (keptSet.hasOwnProperty(key)) {
        if (allMap[key]) {
          keptList.push({
            key: key,
            color: allMap[key].color,
            rgb: _colorToRgbTuple(allMap[key].color)
          });
        } else if (key.indexOf("SPOT:") === 0) {
          var spotName = key.substring(5);
          try {
            var spObj = doc.spots.getByName(spotName);
            var sc = new SpotColor();
            sc.spot = spObj;
            sc.tint = 100;
            keptList.push({
              key: key,
              color: sc,
              rgb: _colorToRgbTuple(spObj.color)
            });
          } catch (spErr) {}
        }
      }
    }

    var doCmy100 = blackToCmy100 === true || blackToCmy100 === "true";
    var stats = { changed: 0 };

    if (useSel && doc.selection && doc.selection.length > 0) {
      for (var si = 0; si < doc.selection.length; si++) {
        _applyColorLimitToItem(doc.selection[si], keptSet, keptList, doCmy100, stats);
      }
    } else {
      for (var li = 0; li < doc.layers.length; li++) {
        if (doc.layers[li].locked || !doc.layers[li].visible) continue;
        for (var lpi = 0; lpi < doc.layers[li].pageItems.length; lpi++) {
          _applyColorLimitToItem(doc.layers[li].pageItems[lpi], keptSet, keptList, doCmy100, stats);
        }
      }
    }

    return _json(true, "Converted " + stats.changed + " color(s)" + (doCmy100 ? " (Black -> CMY 100)" : "") + ".");
  } catch (e) {
    return _json(false, "Color limit failed: " + e.message);
  }
}

function _spotItemToProcess(item, stats) {
  if (item.locked || item.hidden) return;
  if (item.typename === "PathItem") {
    if (item.filled && item.fillColor.typename === "SpotColor") {
      item.fillColor = item.fillColor.spot.color;
      stats.changed++;
    }
    if (item.stroked && item.strokeColor.typename === "SpotColor") {
      item.strokeColor = item.strokeColor.spot.color;
      stats.changed++;
    }
  } else if (item.typename === "TextFrame") {
    try {
      var ca = item.textRange.characterAttributes;
      if (ca.fillColor && ca.fillColor.typename === "SpotColor") {
        ca.fillColor = ca.fillColor.spot.color;
        stats.changed++;
      }
      if (ca.strokeColor && ca.strokeColor.typename === "SpotColor") {
        ca.strokeColor = ca.strokeColor.spot.color;
        stats.changed++;
      }
    } catch (e1) {}
  } else if (item.typename === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) _spotItemToProcess(item.pageItems[i], stats);
  } else if (item.typename === "CompoundPathItem") {
    for (var j = 0; j < item.pathItems.length; j++) _spotItemToProcess(item.pathItems[j], stats);
  }
}

function WB_convertSpotsToProcess() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var useSel = doc.selection && doc.selection.length > 0;
    var stats = { changed: 0 };

    if (useSel) {
      for (var i = 0; i < doc.selection.length; i++) _spotItemToProcess(doc.selection[i], stats);
    } else {
      for (var l = 0; l < doc.layers.length; l++) {
        if (doc.layers[l].locked || !doc.layers[l].visible) continue;
        for (var p = 0; p < doc.layers[l].pageItems.length; p++) {
          _spotItemToProcess(doc.layers[l].pageItems[p], stats);
        }
      }
    }
    return _json(true, "Converted " + stats.changed + " spot color(s) to process.");
  } catch (e) {
    return _json(false, "Convert spots failed: " + e.message);
  }
}

function _collectRasterTargets(item, outList) {
  if (item.locked || item.hidden) return;
  if (item.typename === "PlacedItem" || item.typename === "RasterItem") {
    outList.push(item);
  } else if (item.typename === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) {
      _collectRasterTargets(item.pageItems[i], outList);
    }
  }
}

function _exportEmbeddedRasterToTemp(rasterItem, outPngFile) {
  var b = rasterItem.geometricBounds;
  var w = Math.max(1, b[2] - b[0]);
  var h = Math.max(1, b[1] - b[3]);
  var tmpDoc = app.documents.add(DocumentColorSpace.RGB, w, h);
  var dup = rasterItem.duplicate(tmpDoc.activeLayer, ElementPlacement.PLACEATBEGINNING);
  dup.left = 0;
  dup.top = h;
  var opts = new ExportOptionsPNG24();
  opts.artBoardClipping = true;
  opts.transparency = true;
  opts.horizontalScale = 100;
  opts.verticalScale = 100;
  tmpDoc.exportFile(outPngFile, ExportType.PNG24, opts);
  tmpDoc.close(SaveOptions.DONOTSAVECHANGES);
}

function WB_sendRastersToPhotoshop(keptKeysJoined, blackToCmy100, useDither) {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");

    if (typeof BridgeTalk === "undefined") {
      return _json(false, "BridgeTalk is not available in this environment.");
    }
    if (!BridgeTalk.isRunning("photoshop")) {
      BridgeTalk.launch("photoshop");
      return _json(false, "Launching Photoshop — click Images -> Photoshop again once it opens.");
    }

    var targets = [];
    var useSel = doc.selection && doc.selection.length > 0;
    if (useSel) {
      for (var i = 0; i < doc.selection.length; i++) {
        _collectRasterTargets(doc.selection[i], targets);
      }
    } else {
      for (var l = 0; l < doc.layers.length; l++) {
        if (doc.layers[l].locked || !doc.layers[l].visible) continue;
        for (var p = 0; p < doc.layers[l].pageItems.length; p++) {
          _collectRasterTargets(doc.layers[l].pageItems[p], targets);
        }
      }
    }
    if (targets.length === 0) {
      return _json(false, "No raster or placed images found.");
    }

    /* Resolve RGB palette from keptKeysJoined */
    var allMap = {};
    var meta = { rasterCount: 0 };
    if (useSel) {
      for (var s = 0; s < doc.selection.length; s++) _collectColors(doc.selection[s], allMap, meta);
    } else {
      for (var li = 0; li < doc.layers.length; li++) {
        if (doc.layers[li].locked || !doc.layers[li].visible) continue;
        for (var pi = 0; pi < doc.layers[li].pageItems.length; pi++) {
          _collectColors(doc.layers[li].pageItems[pi], allMap, meta);
        }
      }
    }

    var keptKeysArr = keptKeysJoined ? String(keptKeysJoined).split("|") : [];
    var paletteRgb = [];
    for (var k = 0; k < keptKeysArr.length; k++) {
      var key = keptKeysArr[k];
      if (!key) continue;
      if (allMap[key]) {
        paletteRgb.push(_colorToRgbTuple(allMap[key].color));
      } else if (key.indexOf("SPOT:") === 0) {
        try {
          var sp = doc.spots.getByName(key.substring(5));
          paletteRgb.push(_colorToRgbTuple(sp.color));
        } catch (spErr) {}
      }
    }
    if (blackToCmy100 === true || blackToCmy100 === "true") {
      paletteRgb.push([0, 0, 0]);
    }
    if (paletteRgb.length < 2) {
      return _json(false, "Keep at least 2 colors (or 1 color + Black) for Photoshop.");
    }

    var jobList = [];
    var stamp = new Date().getTime();
    for (var t = 0; t < targets.length; t++) {
      var it = targets[t];
      if (it.typename === "PlacedItem" && it.file && it.file.exists) {
        var base = it.file.name.replace(/\.[^\.]+$/, "");
        var outP = new File(it.file.parent.fsName + "/" + base + "-artis.png");
        jobList.push({ item: it, isEmbedded: false, srcPath: it.file.fsName, outPath: outP.fsName });
      } else if (it.typename === "RasterItem") {
        var tmpSrc = new File(Folder.temp.fsName + "/artis_in_" + stamp + "_" + t + ".png");
        var tmpOut = new File(Folder.temp.fsName + "/artis_out_" + stamp + "_" + t + ".png");
        _exportEmbeddedRasterToTemp(it, tmpSrc);
        jobList.push({ item: it, isEmbedded: true, srcPath: tmpSrc.fsName, outPath: tmpOut.fsName });
      }
    }
    if (jobList.length === 0) {
      return _json(false, "Could not prepare images for Photoshop.");
    }

    var paletteJson = "[";
    for (var pr = 0; pr < paletteRgb.length; pr++) {
      paletteJson += "[" + paletteRgb[pr][0] + "," + paletteRgb[pr][1] + "," + paletteRgb[pr][2] + "]";
      if (pr < paletteRgb.length - 1) paletteJson += ",";
    }
    paletteJson += "]";

    var jobsJson = "[";
    for (var j = 0; j < jobList.length; j++) {
      jobsJson += '{"src":"' + _esc(jobList[j].srcPath.replace(/\\/g, "/")) + '","out":"' + _esc(jobList[j].outPath.replace(/\\/g, "/")) + '"}';
      if (j < jobList.length - 1) jobsJson += ",";
    }
    jobsJson += "]";

    var ditherFlag = (useDither === true || useDither === "true") ? "true" : "false";
    var psScript =
      "var jobs = " + jobsJson + ";\n" +
      "var pal = " + paletteJson + ";\n" +
      "var useDither = " + ditherFlag + ";\n" +
      "function convertToPalette(doc, pal, useDither) {\n" +
      "  if (doc.mode != DocumentMode.RGB) doc.changeMode(DocumentMode.RGB);\n" +
      "  var desc = new ActionDescriptor();\n" +
      "  var idxDesc = new ActionDescriptor();\n" +
      "  idxDesc.putEnumerated(stringIDToTypeID('palette'), stringIDToTypeID('palette'), stringIDToTypeID('custom'));\n" +
      "  idxDesc.putInteger(stringIDToTypeID('colors'), pal.length);\n" +
      "  idxDesc.putEnumerated(stringIDToTypeID('dither'), stringIDToTypeID('dither'), stringIDToTypeID(useDither ? 'diffusion' : 'none'));\n" +
      "  if (useDither) idxDesc.putInteger(stringIDToTypeID('ditherAmount'), 75);\n" +
      "  var list = new ActionList();\n" +
      "  for (var i = 0; i < pal.length; i++) {\n" +
      "    var cDesc = new ActionDescriptor();\n" +
      "    cDesc.putDouble(stringIDToTypeID('red'), pal[i][0]);\n" +
      "    cDesc.putDouble(stringIDToTypeID('grain'), pal[i][1]);\n" +
      "    cDesc.putDouble(stringIDToTypeID('blue'), pal[i][2]);\n" +
      "    list.putObject(stringIDToTypeID('RGBColor'), cDesc);\n" +
      "  }\n" +
      "  idxDesc.putList(stringIDToTypeID('colorTable'), list);\n" +
      "  desc.putObject(stringIDToTypeID('to'), stringIDToTypeID('indexedColorMode'), idxDesc);\n" +
      "  executeAction(stringIDToTypeID('convertMode'), desc, DialogModes.NO);\n" +
      "  doc.changeMode(DocumentMode.RGB);\n" +
      "}\n" +
      "for (var k = 0; k < jobs.length; k++) {\n" +
      "  var fIn = new File(jobs[k].src);\n" +
      "  if (!fIn.exists) continue;\n" +
      "  var d = app.open(fIn);\n" +
      "  convertToPalette(d, pal, useDither);\n" +
      "  var pngOpts = new PNGSaveOptions();\n" +
      "  pngOpts.interlaced = false;\n" +
      "  d.saveAs(new File(jobs[k].out), pngOpts, true, Extension.LOWERCASE);\n" +
      "  d.close(SaveOptions.DONOTSAVECHANGES);\n" +
      "}\n" +
      "'OK';";

    var bt = new BridgeTalk();
    bt.target = "photoshop";
    bt.body = psScript;
    bt.onResult = function () {
      try {
        for (var u = 0; u < jobList.length; u++) {
          var jb = jobList[u];
          var outF = new File(jb.outPath);
          if (!outF.exists) continue;
          if (!jb.isEmbedded) {
            jb.item.relink(outF);
          } else {
            var oldItem = jb.item;
            var placed = oldItem.layer.placedItems.add();
            placed.file = outF;
            placed.left = oldItem.left;
            placed.top = oldItem.top;
            placed.width = oldItem.width;
            placed.height = oldItem.height;
            placed.move(oldItem, ElementPlacement.PLACEBEFORE);
            placed.embed();
            oldItem.remove();
          }
        }
        app.redraw();
      } catch (cbErr) {}
    };
    bt.send();

    return _json(true, "Sent " + jobList.length + " image(s) to Photoshop (" + paletteRgb.length + " colors).");
  } catch (e) {
    return _json(false, "Photoshop color limit failed: " + e.message);
  }
}

function _toGrayColor(c) {
  var g = new GrayColor();
  if (c.typename === "RGBColor") {
    var lum = (0.299 * c.red + 0.587 * c.green + 0.114 * c.blue) / 255;
    g.gray = Math.round((1 - lum) * 100);
    return g;
  }
  if (c.typename === "CMYKColor") {
    var r = 255 * (1 - c.cyan / 100) * (1 - c.black / 100);
    var gr = 255 * (1 - c.magenta / 100) * (1 - c.black / 100);
    var b = 255 * (1 - c.yellow / 100) * (1 - c.black / 100);
    var l = (0.299 * r + 0.587 * gr + 0.114 * b) / 255;
    g.gray = Math.round((1 - l) * 100);
    return g;
  }
  return null;
}

function _grayItem(item) {
  var n = 0;
  if (item.typename === "PathItem") {
    if (item.filled) {
      var gf = _toGrayColor(item.fillColor);
      if (gf) { item.fillColor = gf; n++; }
    }
    if (item.stroked) {
      var gs = _toGrayColor(item.strokeColor);
      if (gs) { item.strokeColor = gs; n++; }
    }
  } else if (item.typename === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) n += _grayItem(item.pageItems[i]);
  } else if (item.typename === "CompoundPathItem" && item.pathItems.length > 0) {
    n += _grayItem(item.pathItems[0]);
  }
  return n;
}

function WB_convertSelectionToGrayscale() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 1);
    if (!sel) return _json(false, "Select objects first.");
    var count = 0;
    for (var i = 0; i < sel.length; i++) count += _grayItem(sel[i]);
    return _json(true, "Converted " + count + " color(s) to grayscale.");
  } catch (e) {
    return _json(false, "Grayscale conversion failed: " + e.message);
  }
}

function WB_removeUnusedSwatches() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var before = doc.swatches.length;
    app.executeMenuCommand("selectallunused");
    app.executeMenuCommand("clear");
    var after = doc.swatches.length;
    return _json(true, "Removed " + Math.max(0, before - after) + " unused swatch(es).");
  } catch (e) {
    return _json(false, "Remove unused swatches failed: " + e.message);
  }
}

/* ============================================================================
 * 5. BATCH EXPORT
 * ========================================================================== */

function WB_batchExportArtboards(format, prefix, scalePct, activeOnly) {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");

    var folder = Folder.selectDialog("Select export destination folder");
    if (!folder) return _json(false, "Export cancelled.");

    var fmt = String(format || "PNG").toUpperCase();
    var pfx = String(prefix || "");
    var scale = parseFloat(scalePct);
    if (isNaN(scale) || scale <= 0) scale = 100;

    var startIdx = activeOnly ? doc.artboards.getActiveArtboardIndex() : 0;
    var endIdx = activeOnly ? startIdx : (doc.artboards.length - 1);
    var prevIdx = doc.artboards.getActiveArtboardIndex();
    var exported = 0;

    for (var i = startIdx; i <= endIdx; i++) {
      doc.artboards.setActiveArtboardIndex(i);
      var abName = _sanitizeName(doc.artboards[i].name);
      var basePath = folder.fsName + "/" + _sanitizeName(pfx + abName);

      if (fmt === "PNG") {
        var pngOpts = new ExportOptionsPNG24();
        pngOpts.artBoardClipping = true;
        pngOpts.transparency = true;
        pngOpts.antiAliasing = true;
        pngOpts.horizontalScale = scale;
        pngOpts.verticalScale = scale;
        doc.exportFile(new File(basePath + ".png"), ExportType.PNG24, pngOpts);
      } else if (fmt === "SVG") {
        var svgOpts = new ExportOptionsSVG();
        svgOpts.saveMultipleArtboards = true;
        svgOpts.artboardRange = String(i + 1);
        doc.exportFile(new File(basePath + ".svg"), ExportType.SVG, svgOpts);
      } else if (fmt === "JPG") {
        var jpgOpts = new ExportOptionsJPEG();
        jpgOpts.artBoardClipping = true;
        jpgOpts.qualitySetting = 90;
        jpgOpts.horizontalScale = scale;
        jpgOpts.verticalScale = scale;
        doc.exportFile(new File(basePath + ".jpg"), ExportType.JPEG, jpgOpts);
      } else if (fmt === "PDF") {
        var pdfOpts = new PDFSaveOptions();
        pdfOpts.saveMultipleArtboards = true;
        pdfOpts.artboardRange = String(i + 1);
        doc.saveAs(new File(basePath + ".pdf"), pdfOpts);
      }
      exported++;
    }

    doc.artboards.setActiveArtboardIndex(prevIdx);
    return _json(true, "Exported " + exported + " " + fmt + " file(s).");
  } catch (e) {
    return _json(false, "Export failed: " + e.message);
  }
}


/* ============================================================================
 * 6. LAYOUT & PRODUCTION GRID
 * ========================================================================== */

function WB_swapPositions() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 2);
    if (!sel || sel.length !== 2) return _json(false, "Select exactly 2 objects to swap.");

    var a = sel[0], b = sel[1];
    var aCx = a.left + a.width / 2;
    var aCy = a.top - a.height / 2;
    var bCx = b.left + b.width / 2;
    var bCy = b.top - b.height / 2;

    a.translate(bCx - aCx, bCy - aCy);
    b.translate(aCx - bCx, aCy - bCy);
    return _json(true, "Swapped positions.");
  } catch (e) {
    return _json(false, "Swap positions failed: " + e.message);
  }
}

function WB_gridDuplicate(rowsStr, colsStr, gapStr) {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 1);
    if (!sel) return _json(false, "Select at least one object first.");

    var rows = Math.max(1, Math.min(50, parseInt(rowsStr, 10) || 2));
    var cols = Math.max(1, Math.min(50, parseInt(colsStr, 10) || 2));
    var info = _getRulerUnitInfo(doc);
    var gapVal = parseFloat(gapStr);
    if (isNaN(gapVal)) gapVal = 0;
    var gapPt = gapVal * info.ptFactor;

    var sb = _getSelectionBounds(sel);
    var stepX = (sb[2] - sb[0]) + gapPt;
    var stepY = (sb[1] - sb[3]) + gapPt;

    var items = [];
    for (var i = 0; i < sel.length; i++) items.push(sel[i]);

    var created = 0;
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        if (r === 0 && c === 0) continue;
        for (var k = 0; k < items.length; k++) {
          var dup = items[k].duplicate();
          dup.translate(c * stepX, -r * stepY);
        }
        created++;
      }
    }
    return _json(true, "Created " + created + " grid copy(s) (" + rows + "x" + cols + ").");
  } catch (e) {
    return _json(false, "Grid duplicate failed: " + e.message);
  }
}

function WB_addMarginGuides(marginStr) {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var info = _getRulerUnitInfo(doc);
    var marginVal = parseFloat(marginStr);
    if (isNaN(marginVal) || marginVal <= 0) {
      marginVal = info.label === "in" ? 0.25 : (info.label === "mm" ? 5 : 18);
    }
    var mPt = marginVal * info.ptFactor;
    var ab = doc.artboards[doc.artboards.getActiveArtboardIndex()].artboardRect;
    var L = ab[0], T = ab[1], R = ab[2], B = ab[3];

    if (R - L <= mPt * 2 || T - B <= mPt * 2) {
      return _json(false, "Margin is larger than the artboard.");
    }

    var rect = doc.activeLayer.pathItems.rectangle(T - mPt, L + mPt, (R - L) - mPt * 2, (T - B) - mPt * 2);
    rect.filled = false;
    rect.stroked = false;
    rect.guides = true;
    return _json(true, "Added " + marginVal + " " + info.label + " margin guide.");
  } catch (e) {
    return _json(false, "Add margin guides failed: " + e.message);
  }
}

/* ============================================================================
 * 7. TYPOGRAPHY & TEXT (Type > Change Case + Cleanup)
 * ========================================================================== */

function WB_changeCase(mode) {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 1);
    if (!sel) return _json(false, "Select text first.");

    var cmdMap = {
      upper: "UpperCase Change Case Item",
      lower: "LowerCase Change Case Item",
      title: "Title Case Change Case Item",
      sentence: "Sentence case Change Case Item"
    };
    var cmd = cmdMap[mode];
    if (!cmd) return _json(false, "Unknown case mode.");

    app.executeMenuCommand(cmd);
    return _json(true, "Applied Type > Change Case (" + mode + ").");
  } catch (e) {
    return _json(false, "Change Case failed: " + e.message);
  }
}

function WB_splitTextByLine() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 1);
    if (!sel) return _json(false, "Select a text frame first.");

    var frames = [];
    for (var i = 0; i < sel.length; i++) {
      if (sel[i].typename === "TextFrame") frames.push(sel[i]);
    }
    if (frames.length === 0) return _json(false, "Select at least one text frame.");

    var created = 0;
    for (var f = 0; f < frames.length; f++) {
      var tf = frames[f];
      var lines = String(tf.contents).split(/\r\n|\r|\n/);
      if (lines.length <= 1) continue;

      var attr = tf.textRange.characterAttributes;
      var lineStep = attr.autoLeading ? (attr.size * 1.2) : attr.leading;
      var startX = tf.left;
      var startY = tf.top;

      for (var l = 0; l < lines.length; l++) {
        if (lines[l] === "") continue;
        var copy = tf.duplicate();
        copy.contents = lines[l];
        copy.left = startX;
        copy.top = startY - (l * lineStep);
        created++;
      }
      tf.remove();
    }
    if (created === 0) return _json(false, "Selected text has only one line.");
    return _json(true, "Split into " + created + " text line(s).");
  } catch (e) {
    return _json(false, "Split text failed: " + e.message);
  }
}

function WB_mergeTextFrames() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 2);
    if (!sel) return _json(false, "Select at least 2 text frames.");

    var frames = [];
    for (var i = 0; i < sel.length; i++) {
      if (sel[i].typename === "TextFrame") frames.push(sel[i]);
    }
    if (frames.length < 2) return _json(false, "Select at least 2 text frames.");

    frames.sort(function (a, b) { return b.top - a.top; });
    var merged = [];
    for (var j = 0; j < frames.length; j++) {
      merged.push(frames[j].contents);
    }
    frames[0].contents = merged.join("\r");
    for (var k = 1; k < frames.length; k++) {
      frames[k].remove();
    }
    doc.selection = [frames[0]];
    return _json(true, "Merged " + frames.length + " text frames.");
  } catch (e) {
    return _json(false, "Merge text failed: " + e.message);
  }
}

function WB_selectSameFont() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 1);
    if (!sel) return _json(false, "Select a text frame first.");

    var targetTf = null;
    for (var i = 0; i < sel.length; i++) {
      if (sel[i].typename === "TextFrame") { targetTf = sel[i]; break; }
    }
    if (!targetTf) return _json(false, "Select a text frame first.");

    var targetFont = targetTf.textRange.characterAttributes.textFont.name;
    var matches = [];
    for (var j = 0; j < doc.textFrames.length; j++) {
      var tf = doc.textFrames[j];
      if (!tf.locked && !tf.hidden) {
        try {
          if (tf.textRange.characterAttributes.textFont.name === targetFont) {
            matches.push(tf);
          }
        } catch (innerErr) {}
      }
    }
    doc.selection = matches;
    return _json(true, "Selected " + matches.length + " text frame(s) with " + targetFont + ".");
  } catch (e) {
    return _json(false, "Select same font failed: " + e.message);
  }
}

/* ============================================================================
 * 8. PRE-PRESS & FILE CLEANUP
 * ========================================================================== */

function WB_outlineAllText() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var count = 0;
    for (var i = doc.textFrames.length - 1; i >= 0; i--) {
      var tf = doc.textFrames[i];
      if (!tf.locked && !tf.hidden) {
        tf.createOutline();
        count++;
      }
    }
    return _json(true, "Outlined " + count + " text frame(s).");
  } catch (e) {
    return _json(false, "Outline all text failed: " + e.message);
  }
}

function _removeEmptyGroupsIn(container) {
  var removed = 0;
  for (var i = container.groupItems.length - 1; i >= 0; i--) {
    var grp = container.groupItems[i];
    if (grp.locked || grp.hidden) continue;
    removed += _removeEmptyGroupsIn(grp);
    if (grp.pageItems.length === 0) {
      grp.remove();
      removed++;
    }
  }
  return removed;
}

function WB_cleanMessyImports() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var stray = 0;
    for (var i = doc.pathItems.length - 1; i >= 0; i--) {
      var p = doc.pathItems[i];
      if (!p.locked && !p.hidden && !p.guides && p.pathPoints.length <= 1) {
        p.remove();
        stray++;
      }
    }
    var emptyGrps = 0;
    for (var l = 0; l < doc.layers.length; l++) {
      if (!doc.layers[l].locked && doc.layers[l].visible) {
        emptyGrps += _removeEmptyGroupsIn(doc.layers[l]);
      }
    }
    return _json(true, "Removed " + stray + " stray point(s) and " + emptyGrps + " empty group(s).");
  } catch (e) {
    return _json(false, "Clean imports failed: " + e.message);
  }
}

function WB_preflightCheck() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var liveText = doc.textFrames.length;
    var mode = doc.documentColorSpace === DocumentColorSpace.CMYK ? "CMYK" : "RGB";
    var issues = [];
    if (liveText > 0) issues.push(liveText + " live text");

    var lowPpi = 0;
    for (var i = 0; i < doc.rasterItems.length; i++) {
      try {
        var r = doc.rasterItems[i];
        var ppi = 72 / Math.abs(r.matrix.mValueA || 1);
        if (ppi < 290) lowPpi++;
      } catch (e1) {}
    }
    if (lowPpi > 0) issues.push(lowPpi + " low-PPI raster");

    if (issues.length === 0) {
      return _json(true, "Pre-flight OK (" + mode + ", 0 live text, 0 low-PPI).");
    }
    return _json(true, mode + " check: " + issues.join(", ") + ".");
  } catch (e) {
    return _json(false, "Pre-flight failed: " + e.message);
  }
}

function WB_toggleScaleStrokes() {
  try {
    var cur = app.preferences.getBooleanPreference("scaleLineWeight");
    app.preferences.setBooleanPreference("scaleLineWeight", !cur);
    return _json(true, "Scale Strokes & Effects: " + (!cur ? "On" : "Off") + ".");
  } catch (e) {
    return _json(false, "Toggle Scale Strokes failed: " + e.message);
  }
}


/* ============================================================================
 * 9. CMYK CHANNEL REMOVAL (Vectors, Gradients, Text & Lossless Images)
 * ========================================================================== */

function _toCmykColor(c) {
  c = _unwrapColor(c);
  if (!c) return null;
  if (c.typename === "CMYKColor") {
    var copy = new CMYKColor();
    copy.cyan = c.cyan;
    copy.magenta = c.magenta;
    copy.yellow = c.yellow;
    copy.black = c.black;
    return copy;
  }
  if (c.typename === "GrayColor") {
    var gc = new CMYKColor();
    gc.cyan = 0;
    gc.magenta = 0;
    gc.yellow = 0;
    gc.black = c.gray;
    return gc;
  }
  if (c.typename === "RGBColor") {
    var r = c.red / 255, g = c.green / 255, b = c.blue / 255;
    var k = 1 - Math.max(r, Math.max(g, b));
    var rc = new CMYKColor();
    if (k >= 0.9999) {
      rc.cyan = 0; rc.magenta = 0; rc.yellow = 0; rc.black = 100;
    } else {
      rc.cyan = Math.round(((1 - r - k) / (1 - k)) * 1000) / 10;
      rc.magenta = Math.round(((1 - g - k) / (1 - k)) * 1000) / 10;
      rc.yellow = Math.round(((1 - b - k) / (1 - k)) * 1000) / 10;
      rc.black = Math.round(k * 1000) / 10;
    }
    return rc;
  }
  return null;
}

function _stripCmykChannels(c, keepC, keepM, keepY, keepK, stats) {
  if (!c || c.typename === "NoColor") return null;
  if (c.typename === "GradientColor" && c.gradient) {
    for (var s = 0; s < c.gradient.gradientStops.length; s++) {
      var stop = c.gradient.gradientStops[s];
      var sc = _stripCmykChannels(stop.color, keepC, keepM, keepY, keepK, stats);
      if (sc) {
        stop.color = sc;
        stats.vectors++;
      }
    }
    return null;
  }
  var cmyk = _toCmykColor(c);
  if (!cmyk) return null;
  var changed = false;
  if (!keepC && cmyk.cyan > 0) { cmyk.cyan = 0; changed = true; }
  if (!keepM && cmyk.magenta > 0) { cmyk.magenta = 0; changed = true; }
  if (!keepY && cmyk.yellow > 0) { cmyk.yellow = 0; changed = true; }
  if (!keepK && cmyk.black > 0) { cmyk.black = 0; changed = true; }
  if (!changed && c.typename !== "CMYKColor") changed = true;
  return changed ? cmyk : null;
}

function _stripCmykInItem(item, keepC, keepM, keepY, keepK, stats, rasters) {
  if (item.locked || item.hidden) return;
  if (item.typename === "PathItem") {
    if (item.filled) {
      var nf = _stripCmykChannels(item.fillColor, keepC, keepM, keepY, keepK, stats);
      if (nf) { item.fillColor = nf; stats.vectors++; }
    }
    if (item.stroked) {
      var ns = _stripCmykChannels(item.strokeColor, keepC, keepM, keepY, keepK, stats);
      if (ns) { item.strokeColor = ns; stats.vectors++; }
    }
  } else if (item.typename === "TextFrame") {
    try {
      var ca = item.textRange.characterAttributes;
      if (ca.fillColor && ca.fillColor.typename !== "NoColor") {
        var ntf = _stripCmykChannels(ca.fillColor, keepC, keepM, keepY, keepK, stats);
        if (ntf) { ca.fillColor = ntf; stats.vectors++; }
      }
      if (ca.strokeColor && ca.strokeColor.typename !== "NoColor") {
        var nts = _stripCmykChannels(ca.strokeColor, keepC, keepM, keepY, keepK, stats);
        if (nts) { ca.strokeColor = nts; stats.vectors++; }
      }
    } catch (e1) {}
  } else if (item.typename === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) {
      _stripCmykInItem(item.pageItems[i], keepC, keepM, keepY, keepK, stats, rasters);
    }
  } else if (item.typename === "CompoundPathItem") {
    for (var j = 0; j < item.pathItems.length; j++) {
      _stripCmykInItem(item.pathItems[j], keepC, keepM, keepY, keepK, stats, rasters);
    }
  } else if (item.typename === "PlacedItem" || item.typename === "RasterItem") {
    rasters.push(item);
  }
}

function _exportEmbeddedRasterCmykPsd(rasterItem, outPsdFile) {
  var b = rasterItem.geometricBounds;
  var w = Math.max(1, b[2] - b[0]);
  var h = Math.max(1, b[1] - b[3]);
  var ppi = 300;
  try {
    var scaleA = Math.abs(rasterItem.matrix.mValueA || 1);
    if (scaleA > 0) ppi = Math.max(72, Math.min(1200, Math.round(72 / scaleA)));
  } catch (e1) {}

  var tmpDoc = app.documents.add(DocumentColorSpace.CMYK, w, h);
  var dup = rasterItem.duplicate(tmpDoc.activeLayer, ElementPlacement.PLACEATBEGINNING);
  dup.left = 0;
  dup.top = h;

  var opts = new ExportOptionsPhotoshop();
  opts.imageColorSpace = ImageColorSpace.CMYK;
  opts.resolution = ppi;
  opts.writeLayers = false;
  opts.antiAliasing = false;
  opts.editableText = false;
  tmpDoc.exportFile(outPsdFile, ExportType.PHOTOSHOP, opts);
  tmpDoc.close(SaveOptions.DONOTSAVECHANGES);
}

function WB_removeCmykChannels(keepC, keepM, keepY, keepK) {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");

    var kC = keepC === true || keepC === "true";
    var kM = keepM === true || keepM === "true";
    var kY = keepY === true || keepY === "true";
    var kK = keepK === true || keepK === "true";

    var removeNames = [];
    if (!kC) removeNames.push("Cyan");
    if (!kM) removeNames.push("Magenta");
    if (!kY) removeNames.push("Yellow");
    if (!kK) removeNames.push("Black");

    if (removeNames.length === 0) {
      return _json(false, "Uncheck at least one CMYK channel to remove.");
    }

    var stats = { vectors: 0 };
    var rasters = [];
    var useSel = doc.selection && doc.selection.length > 0;

    if (useSel) {
      for (var i = 0; i < doc.selection.length; i++) {
        _stripCmykInItem(doc.selection[i], kC, kM, kY, kK, stats, rasters);
      }
    } else {
      for (var l = 0; l < doc.layers.length; l++) {
        if (doc.layers[l].locked || !doc.layers[l].visible) continue;
        for (var p = 0; p < doc.layers[l].pageItems.length; p++) {
          _stripCmykInItem(doc.layers[l].pageItems[p], kC, kM, kY, kK, stats, rasters);
        }
      }
    }

    var imgMsg = "";
    if (rasters.length > 0) {
      if (typeof BridgeTalk === "undefined") {
        imgMsg = " (BridgeTalk unavailable for " + rasters.length + " image(s))";
      } else if (!BridgeTalk.isRunning("photoshop")) {
        BridgeTalk.launch("photoshop");
        imgMsg = " + launching Photoshop for " + rasters.length + " image(s) (click Apply again once open)";
      } else {
        var jobList = [];
        var stamp = new Date().getTime();
        for (var t = 0; t < rasters.length; t++) {
          var it = rasters[t];
          if (it.typename === "PlacedItem" && it.file && it.file.exists) {
            var base = it.file.name.replace(/\.[^\.]+$/, "");
            var outTif = new File(it.file.parent.fsName + "/" + base + "-cmyk.tif");
            jobList.push({ item: it, isEmbedded: false, isTiff: true, srcPath: it.file.fsName, outPath: outTif.fsName });
          } else if (it.typename === "RasterItem") {
            var tmpSrc = new File(Folder.temp.fsName + "/artis_cmyk_in_" + stamp + "_" + t + ".psd");
            var tmpOut = new File(Folder.temp.fsName + "/artis_cmyk_out_" + stamp + "_" + t + ".psd");
            _exportEmbeddedRasterCmykPsd(it, tmpSrc);
            jobList.push({ item: it, isEmbedded: true, isTiff: false, srcPath: tmpSrc.fsName, outPath: tmpOut.fsName });
          }
        }

        if (jobList.length > 0) {
          var jobsJson = "[";
          for (var j = 0; j < jobList.length; j++) {
            jobsJson += '{"src":"' + _esc(jobList[j].srcPath.replace(/\\/g, "/")) + '","out":"' + _esc(jobList[j].outPath.replace(/\\/g, "/")) + '","isTiff":' + (jobList[j].isTiff ? "true" : "false") + '}';
            if (j < jobList.length - 1) jobsJson += ",";
          }
          jobsJson += "]";

          var remJson = '["' + removeNames.join('","') + '"]';
          var psScript =
            "var jobs = " + jobsJson + ";\n" +
            "var rem = " + remJson + ";\n" +
            "var white = new SolidColor();\n" +
            "white.cmyk.cyan = 0; white.cmyk.magenta = 0; white.cmyk.yellow = 0; white.cmyk.black = 0;\n" +
            "for (var k = 0; k < jobs.length; k++) {\n" +
            "  var fIn = new File(jobs[k].src);\n" +
            "  if (!fIn.exists) continue;\n" +
            "  var d = app.open(fIn);\n" +
            "  if (d.mode != DocumentMode.CMYK) d.changeMode(DocumentMode.CMYK);\n" +
            "  for (var c = 0; c < rem.length; c++) {\n" +
            "    try {\n" +
            "      var ch = d.channels.getByName(rem[c]);\n" +
            "      d.activeChannels = [ch];\n" +
            "      d.selection.selectAll();\n" +
            "      d.selection.fill(white, ColorBlendMode.NORMAL, 100, false);\n" +
            "      d.selection.deselect();\n" +
            "    } catch (ce) {}\n" +
            "  }\n" +
            "  d.activeChannels = d.componentChannels;\n" +
            "  if (jobs[k].isTiff) {\n" +
            "    var tifOpts = new TiffSaveOptions();\n" +
            "    tifOpts.imageCompression = TIFFEncoding.TIFFLZW;\n" +
            "    tifOpts.alphaChannels = true;\n" +
            "    tifOpts.layers = true;\n" +
            "    d.saveAs(new File(jobs[k].out), tifOpts, true, Extension.LOWERCASE);\n" +
            "  } else {\n" +
            "    var psdOpts = new PhotoshopSaveOptions();\n" +
            "    psdOpts.alphaChannels = true;\n" +
            "    psdOpts.layers = true;\n" +
            "    d.saveAs(new File(jobs[k].out), psdOpts, true, Extension.LOWERCASE);\n" +
            "  }\n" +
            "  d.close(SaveOptions.DONOTSAVECHANGES);\n" +
            "}\n" +
            "'OK';";

          var bt = new BridgeTalk();
          bt.target = "photoshop";
          bt.body = psScript;
          bt.onResult = function () {
            try {
              for (var u = 0; u < jobList.length; u++) {
                var jb = jobList[u];
                var outF = new File(jb.outPath);
                if (!outF.exists) continue;
                if (!jb.isEmbedded) {
                  jb.item.relink(outF);
                } else {
                  var oldItem = jb.item;
                  var placed = oldItem.layer.placedItems.add();
                  placed.file = outF;
                  placed.left = oldItem.left;
                  placed.top = oldItem.top;
                  placed.width = oldItem.width;
                  placed.height = oldItem.height;
                  placed.move(oldItem, ElementPlacement.PLACEBEFORE);
                  placed.embed();
                  oldItem.remove();
                }
              }
              app.redraw();
            } catch (cbErr) {}
          };
          bt.send();
          imgMsg = " + " + jobList.length + " image(s) sent to Photoshop";
        }
      }
    }

    _refocusDoc(doc);
    return _json(true, "Removed [" + removeNames.join(", ") + "] on " + stats.vectors + " vector/text color(s)" + imgMsg + ".");
  } catch (e) {
    return _json(false, "CMYK channel removal failed: " + e.message);
  }
}
