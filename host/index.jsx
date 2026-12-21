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

function _colorKey(c) {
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

function _collectColors(item, map) {
  if (item.typename === "PathItem") {
    if (item.filled) {
      var fk = _colorKey(item.fillColor);
      if (fk && !map[fk]) map[fk] = item.fillColor;
    }
    if (item.stroked) {
      var sk = _colorKey(item.strokeColor);
      if (sk && !map[sk]) map[sk] = item.strokeColor;
    }
  } else if (item.typename === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) {
      _collectColors(item.pageItems[i], map);
    }
  } else if (item.typename === "CompoundPathItem" && item.pathItems.length > 0) {
    _collectColors(item.pathItems[0], map);
  }
}

function WB_createSwatchesFromSelection() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 1);
    if (!sel) return _json(false, "Select colored objects first.");

    var existing = {};
    for (var s = 0; s < doc.swatches.length; s++) {
      var ek = _colorKey(doc.swatches[s].color);
      if (ek) existing[ek] = true;
    }

    var map = {};
    for (var i = 0; i < sel.length; i++) {
      _collectColors(sel[i], map);
    }

    var added = 0;
    for (var key in map) {
      if (map.hasOwnProperty(key) && !existing[key]) {
        var sw = doc.swatches.add();
        sw.name = key;
        sw.color = map[key];
        added++;
      }
    }
    return _json(true, "Added " + added + " new swatch(es).");
  } catch (e) {
    return _json(false, "Create swatches failed: " + e.message);
  }
}

function _swapItemColors(item) {
  var n = 0;
  if (item.typename === "PathItem") {
    var wasFilled = item.filled;
    var wasStroked = item.stroked;
    var oldFill = item.fillColor;
    var oldStroke = item.strokeColor;
    item.filled = wasStroked;
    item.stroked = wasFilled;
    if (wasStroked) item.fillColor = oldStroke;
    if (wasFilled) item.strokeColor = oldFill;
    return 1;
  }
  if (item.typename === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) n += _swapItemColors(item.pageItems[i]);
  }
  if (item.typename === "CompoundPathItem" && item.pathItems.length > 0) {
    n += _swapItemColors(item.pathItems[0]);
  }
  return n;
}

function WB_swapFillAndStroke() {
  try {
    var doc = _getDoc();
    if (!doc) return _json(false, "Open a document first.");
    var sel = _getSel(doc, 1);
    if (!sel) return _json(false, "Select objects first.");
    var count = 0;
    for (var i = 0; i < sel.length; i++) count += _swapItemColors(sel[i]);
    return _json(true, "Swapped fill and stroke on " + count + " path(s).");
  } catch (e) {
    return _json(false, "Swap failed: " + e.message);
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
