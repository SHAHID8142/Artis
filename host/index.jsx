#target illustrator

/* ============================================================================
 * ARTIS — Adobe Illustrator ExtendScript Engine (Strict ES3)
 * Compatible with Illustrator CC 2014+ on Windows & macOS
 *
 * Sections:
 *   1. JSON Serialization & Unified Response Envelope
 *   2. Preconditions & Illustrator DOM Utilities
 *   3. Quick Actions
 *   4. Align & Production Grid
 *   5. Typography & Text
 *   6. Pre-Press, Layers & Artboards
 *   7. Color Limiter, Spot & CMYK Channel Removal
 *   8. BridgeTalk Photoshop Raster Worker
 *   9. Batch Export
 * ========================================================================== */

/* ============================================================================
 * 1. JSON SERIALIZATION & UNIFIED RESPONSE ENVELOPE
 * ========================================================================== */

function _esc(str) {
  return String(str)
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n")
    .replace(/\t/g, "\\t");
}

function _serialize(val) {
  if (val === null || val === undefined) return "null";
  var t = typeof val;
  if (t === "boolean") return val ? "true" : "false";
  if (t === "number") return isFinite(val) ? String(val) : "null";
  if (t === "string") return '"' + _esc(val) + '"';
  if (val instanceof Array) {
    var arr = [];
    for (var i = 0; i < val.length; i++) {
      arr.push(_serialize(val[i]));
    }
    return "[" + arr.join(",") + "]";
  }
  if (t === "object") {
    var pairs = [];
    for (var k in val) {
      if (val.hasOwnProperty(k) && val[k] !== undefined && typeof val[k] !== "function") {
        pairs.push('"' + _esc(k) + '":' + _serialize(val[k]));
      }
    }
    return "{" + pairs.join(",") + "}";
  }
  return "null";
}

function _res(ok, message, warnings, data) {
  return _serialize({
    ok: !!ok,
    message: message ? String(message) : (ok ? "Done." : "Action failed."),
    warnings: warnings || [],
    data: data || null
  });
}

function _ok(message, warnings, data) {
  return _res(true, message, warnings, data);
}

function _err(message, warnings, data) {
  return _res(false, message, warnings, data);
}

/* ============================================================================
 * 2. PRECONDITIONS & ILLUSTRATOR DOM UTILITIES
 * ========================================================================== */

function _requireDoc() {
  if (app.documents.length === 0) return null;
  return app.activeDocument;
}

function _requireSel(doc, minCount) {
  if (!doc || !doc.selection || doc.selection.length < (minCount || 1)) return null;
  return doc.selection;
}

function _refocusDoc(doc) {
  try {
    if (doc && typeof doc.activate === "function") {
      doc.activate();
    }
  } catch (e) {}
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

function _collectEditableRoots(doc, warnings) {
  var useSel = doc.selection && doc.selection.length > 0;
  var roots = [];
  if (useSel) {
    for (var i = 0; i < doc.selection.length; i++) {
      roots.push(doc.selection[i]);
    }
    return { scope: "selection", roots: roots };
  }

  var skippedLayers = 0;
  for (var l = 0; l < doc.layers.length; l++) {
    var lyr = doc.layers[l];
    if (lyr.locked || !lyr.visible) {
      skippedLayers++;
      continue;
    }
    for (var p = 0; p < lyr.pageItems.length; p++) {
      roots.push(lyr.pageItems[p]);
    }
  }
  if (skippedLayers > 0 && warnings) {
    warnings.push("Skipped " + skippedLayers + " locked or hidden layer(s).");
  }
  return { scope: "document", roots: roots };
}

function WB_getDocumentUnits() {
  try {
    var doc = _requireDoc();
    var info = _getRulerUnitInfo(doc);
    return _ok("Units: " + info.label, [], { unit: info.label });
  } catch (e) {
    return _err("Could not read units: " + e.message, [], { unit: "pt" });
  }
}

/* ============================================================================
 * 3. QUICK ACTIONS
 * ========================================================================== */

function WB_openFindAndReplace() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var cmds = ["Find and Replace", "Find and Replace...", "Find..."];
    for (var i = 0; i < cmds.length; i++) {
      try {
        app.executeMenuCommand(cmds[i]);
        return _ok("Opened Find and Replace.");
      } catch (innerErr) {}
    }
    return _err("Could not open Find and Replace in this Illustrator version.");
  } catch (e) {
    return _err("Find and Replace failed: " + e.message);
  }
}

function WB_fitArtboardToArtwork() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var idx = doc.artboards.getActiveArtboardIndex();
    if (doc.selection && doc.selection.length > 0) {
      doc.fitArtboardToSelectedArt(idx);
      _refocusDoc(doc);
      return _ok("Fit active artboard to selection.");
    }
    app.executeMenuCommand("Fit Artboard to artwork bounds");
    _refocusDoc(doc);
    return _ok("Fit active artboard to artwork.");
  } catch (e) {
    return _err("Could not fit artboard: " + e.message);
  }
}

function WB_expandAppearance() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    if (!_requireSel(doc, 1)) return _err("Select objects first.");
    app.executeMenuCommand("expandStyle");
    _refocusDoc(doc);
    return _ok("Expanded appearance.");
  } catch (e) {
    return _err("Expand appearance failed: " + e.message);
  }
}

function WB_selectSameFill() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    if (!_requireSel(doc, 1)) return _err("Select an object with a fill first.");
    app.executeMenuCommand("Find Fill Color menu item");
    _refocusDoc(doc);
    return _ok("Selected " + doc.selection.length + " matching object(s).");
  } catch (e) {
    return _err("Select same fill failed: " + e.message);
  }
}

function WB_selectSameStroke() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    if (!_requireSel(doc, 1)) return _err("Select an object with a stroke first.");
    app.executeMenuCommand("Find Stroke Color menu item");
    _refocusDoc(doc);
    return _ok("Selected " + doc.selection.length + " matching object(s).");
  } catch (e) {
    return _err("Select same stroke failed: " + e.message);
  }
}

function WB_selectSameFillAndStroke() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    if (!_requireSel(doc, 1)) return _err("Select an object first.");
    app.executeMenuCommand("Find Fill & Stroke menu item");
    _refocusDoc(doc);
    return _ok("Selected " + doc.selection.length + " matching object(s).");
  } catch (e) {
    return _err("Select same fill & stroke failed: " + e.message);
  }
}

function WB_removeAllGuides() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var prevLevel = app.userInteractionLevel;
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    try {
      app.executeMenuCommand("clearguide");
    } finally {
      app.userInteractionLevel = prevLevel;
    }
    _refocusDoc(doc);
    return _ok("Removed all guides.");
  } catch (e) {
    return _err("Remove guides failed: " + e.message);
  }
}

function WB_togglePageTiling() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    app.executeMenuCommand("pagetiling");
    _refocusDoc(doc);
    return _ok("Toggled page tiling.");
  } catch (e) {
    return _err("Toggle page tiling failed: " + e.message);
  }
}

function WB_applyDropShadow() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var sel = _requireSel(doc, 1);
    if (!sel) return _err("Select at least one object first.");
    var xml = '<LiveEffect name="Adobe Drop Shadow"><Dict data="I blrs 5 R opcn 75 R xoff 4 R yoff 4 R uneo 0"/></LiveEffect>';
    for (var i = 0; i < sel.length; i++) {
      sel[i].applyEffect(xml);
    }
    _refocusDoc(doc);
    return _ok("Applied drop shadow to " + sel.length + " object(s).");
  } catch (e) {
    return _err("Drop shadow failed: " + e.message);
  }
}

function WB_offsetPath() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    if (!_requireSel(doc, 1)) return _err("Select at least one path first.");
    var cmds = ["OffsetPath v23", "OffsetPath v22", "OffsetPath"];
    for (var i = 0; i < cmds.length; i++) {
      try {
        app.executeMenuCommand(cmds[i]);
        return _ok("Opened Object > Path > Offset Path.");
      } catch (innerErr) {}
    }
    return _err("Could not open Object > Path > Offset Path in this Illustrator version.");
  } catch (e) {
    return _err("Offset Path failed: " + e.message);
  }
}

/* ============================================================================
 * 4. ALIGN & PRODUCTION GRID
 * ========================================================================== */

function _alignToArtboard(mode) {
  var doc = _requireDoc();
  if (!doc) return _err("Open a document first.");
  var sel = _requireSel(doc, 1);
  if (!sel) return _err("Select at least one object first.");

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
  _refocusDoc(doc);
  return _ok("Aligned selection to active artboard.");
}

function WB_centerOnArtboard() {
  try { return _alignToArtboard("both"); } catch (e) { return _err(e.message); }
}

function WB_alignToArtboardH() {
  try { return _alignToArtboard("h"); } catch (e) { return _err(e.message); }
}

function WB_alignToArtboardV() {
  try { return _alignToArtboard("v"); } catch (e) { return _err(e.message); }
}

function WB_alignToArtboardAnchor(pos) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var sel = _requireSel(doc, 1);
    if (!sel) return _err("Select at least one object first.");

    var ab = doc.artboards[doc.artboards.getActiveArtboardIndex()].artboardRect;
    var abL = ab[0], abT = ab[1], abR = ab[2], abB = ab[3];
    var abCx = (abL + abR) / 2;
    var abCy = (abT + abB) / 2;

    var sb = _getSelectionBounds(sel);
    var sL = sb[0], sT = sb[1], sR = sb[2], sB = sb[3];
    var sCx = (sL + sR) / 2;
    var sCy = (sT + sB) / 2;

    var p = String(pos || "mc");
    var v = p.charAt(0);
    var h = p.charAt(1);

    var dx = (h === "l") ? (abL - sL) : ((h === "r") ? (abR - sR) : (abCx - sCx));
    var dy = (v === "t") ? (abT - sT) : ((v === "b") ? (abB - sB) : (abCy - sCy));

    for (var i = 0; i < sel.length; i++) {
      sel[i].translate(dx, dy);
    }
    _refocusDoc(doc);
    return _ok("Aligned to artboard (" + p.toUpperCase() + ").");
  } catch (e) {
    return _err("Align anchor failed: " + e.message);
  }
}

function WB_matchWidthToFirst(keepProportions) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var sel = _requireSel(doc, 2);
    if (!sel) return _err("Select at least 2 objects first.");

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
    _refocusDoc(doc);
    return _ok("Matched width" + (lock ? " (proportions locked)." : "."));
  } catch (e) {
    return _err("Match width failed: " + e.message);
  }
}

function WB_matchHeightToFirst(keepProportions) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var sel = _requireSel(doc, 2);
    if (!sel) return _err("Select at least 2 objects first.");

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
    _refocusDoc(doc);
    return _ok("Matched height" + (lock ? " (proportions locked)." : "."));
  } catch (e) {
    return _err("Match height failed: " + e.message);
  }
}

function WB_distributeHorizontal(gapStr) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var sel = _requireSel(doc, 2);
    if (!sel) return _err("Select at least 2 objects first.");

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
    _refocusDoc(doc);
    return _ok("Distributed " + items.length + " items (" + gapInput + " " + info.label + " X gap).");
  } catch (e) {
    return _err("Distribute X failed: " + e.message);
  }
}

function WB_distributeVertical(gapStr) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var sel = _requireSel(doc, 2);
    if (!sel) return _err("Select at least 2 objects first.");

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
    _refocusDoc(doc);
    return _ok("Distributed " + items.length + " items (" + gapInput + " " + info.label + " Y gap).");
  } catch (e) {
    return _err("Distribute Y failed: " + e.message);
  }
}

function WB_swapPositions() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var sel = _requireSel(doc, 2);
    if (!sel || sel.length !== 2) return _err("Select exactly 2 objects to swap.");

    var a = sel[0], b = sel[1];
    var aCx = a.left + a.width / 2;
    var aCy = a.top - a.height / 2;
    var bCx = b.left + b.width / 2;
    var bCy = b.top - b.height / 2;

    a.translate(bCx - aCx, bCy - aCy);
    b.translate(aCx - bCx, aCy - bCy);
    _refocusDoc(doc);
    return _ok("Swapped positions.");
  } catch (e) {
    return _err("Swap positions failed: " + e.message);
  }
}

function WB_gridDuplicate(rowsStr, colsStr, gapStr) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var sel = _requireSel(doc, 1);
    if (!sel) return _err("Select at least one object first.");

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
    _refocusDoc(doc);
    return _ok("Created " + created + " grid copy(s) (" + rows + "x" + cols + ").");
  } catch (e) {
    return _err("Grid duplicate failed: " + e.message);
  }
}

function WB_addMarginGuides(marginStr) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var info = _getRulerUnitInfo(doc);
    var marginVal = parseFloat(marginStr);
    if (isNaN(marginVal) || marginVal <= 0) {
      marginVal = info.label === "in" ? 0.25 : (info.label === "mm" ? 5 : 18);
    }
    var mPt = marginVal * info.ptFactor;
    var ab = doc.artboards[doc.artboards.getActiveArtboardIndex()].artboardRect;
    var L = ab[0], T = ab[1], R = ab[2], B = ab[3];

    if (R - L <= mPt * 2 || T - B <= mPt * 2) {
      return _err("Margin is larger than the artboard.");
    }

    var rect = doc.activeLayer.pathItems.rectangle(T - mPt, L + mPt, (R - L) - mPt * 2, (T - B) - mPt * 2);
    rect.filled = false;
    rect.stroked = false;
    rect.guides = true;
    _refocusDoc(doc);
    return _ok("Added " + marginVal + " " + info.label + " margin guide.");
  } catch (e) {
    return _err("Add margin guides failed: " + e.message);
  }
}

/* ============================================================================
 * 5. TYPOGRAPHY & TEXT
 * ========================================================================== */

function WB_changeCase(mode) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    if (!_requireSel(doc, 1)) return _err("Select text first.");

    var cmdMap = {
      upper: "UpperCase Change Case Item",
      lower: "LowerCase Change Case Item",
      title: "Title Case Change Case Item",
      sentence: "Sentence case Change Case Item"
    };
    var cmd = cmdMap[mode];
    if (!cmd) return _err("Unknown case mode.");

    app.executeMenuCommand(cmd);
    _refocusDoc(doc);
    return _ok("Applied Type > Change Case (" + mode + ").");
  } catch (e) {
    return _err("Change Case failed: " + e.message);
  }
}

function WB_splitTextByLine() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var sel = _requireSel(doc, 1);
    if (!sel) return _err("Select a text frame first.");

    var frames = [];
    for (var i = 0; i < sel.length; i++) {
      if (sel[i].typename === "TextFrame") frames.push(sel[i]);
    }
    if (frames.length === 0) return _err("Select at least one text frame.");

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
    if (created === 0) return _err("Selected text has only one line.");
    _refocusDoc(doc);
    return _ok("Split into " + created + " text line(s).");
  } catch (e) {
    return _err("Split text failed: " + e.message);
  }
}

function WB_mergeTextFrames() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var sel = _requireSel(doc, 2);
    if (!sel) return _err("Select at least 2 text frames.");

    var frames = [];
    for (var i = 0; i < sel.length; i++) {
      if (sel[i].typename === "TextFrame") frames.push(sel[i]);
    }
    if (frames.length < 2) return _err("Select at least 2 text frames.");

    frames.sort(function (a, b) { return b.top - a.top; });
    var merged = [];
    for (var j = 0; j < frames.length; j++) merged.push(frames[j].contents);
    frames[0].contents = merged.join("\r");
    for (var k = 1; k < frames.length; k++) frames[k].remove();
    doc.selection = [frames[0]];
    _refocusDoc(doc);
    return _ok("Merged " + frames.length + " text frames.");
  } catch (e) {
    return _err("Merge text failed: " + e.message);
  }
}

function WB_selectSameFont() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var sel = _requireSel(doc, 1);
    if (!sel) return _err("Select a text frame first.");

    var targetTf = null;
    for (var i = 0; i < sel.length; i++) {
      if (sel[i].typename === "TextFrame") { targetTf = sel[i]; break; }
    }
    if (!targetTf) return _err("Select a text frame first.");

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
    _refocusDoc(doc);
    return _ok("Selected " + matches.length + " text frame(s) with " + targetFont + ".");
  } catch (e) {
    return _err("Select same font failed: " + e.message);
  }
}

function WB_removeEmptyTextFrames() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var removed = 0;
    var skipped = 0;
    for (var i = doc.textFrames.length - 1; i >= 0; i--) {
      var tf = doc.textFrames[i];
      if (tf.locked || tf.hidden) { skipped++; continue; }
      var txt = String(tf.contents).replace(/^\s+|\s+$/g, "");
      if (txt.length === 0) {
        tf.remove();
        removed++;
      }
    }
    var warnings = skipped > 0 ? ["Ignored " + skipped + " locked/hidden text frame(s)."] : [];
    _refocusDoc(doc);
    return _ok("Removed " + removed + " empty text frame(s).", warnings);
  } catch (e) {
    return _err("Cleanup failed: " + e.message);
  }
}

/* ============================================================================
 * 6. PRE-PRESS, LAYERS & ARTBOARDS
 * ========================================================================== */

function WB_outlineAllText() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var count = 0;
    var skipped = 0;
    for (var i = doc.textFrames.length - 1; i >= 0; i--) {
      var tf = doc.textFrames[i];
      if (tf.locked || tf.hidden || tf.layer.locked || !tf.layer.visible) {
        skipped++;
        continue;
      }
      tf.createOutline();
      count++;
    }
    var warnings = skipped > 0 ? ["Skipped " + skipped + " locked/hidden text frame(s)."] : [];
    _refocusDoc(doc);
    return _ok("Outlined " + count + " text frame(s).", warnings);
  } catch (e) {
    return _err("Outline all text failed: " + e.message);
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
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var stray = 0;
    for (var i = doc.pathItems.length - 1; i >= 0; i--) {
      var p = doc.pathItems[i];
      if (!p.locked && !p.hidden && !p.guides && p.pathPoints.length <= 1) {
        p.remove();
        stray++;
      }
    }
    var emptyGrps = 0;
    var skippedLayers = 0;
    for (var l = 0; l < doc.layers.length; l++) {
      if (doc.layers[l].locked || !doc.layers[l].visible) {
        skippedLayers++;
        continue;
      }
      emptyGrps += _removeEmptyGroupsIn(doc.layers[l]);
    }
    var warnings = skippedLayers > 0 ? ["Skipped " + skippedLayers + " locked/hidden layer(s)."] : [];
    _refocusDoc(doc);
    return _ok("Removed " + stray + " stray point(s) and " + emptyGrps + " empty group(s).", warnings);
  } catch (e) {
    return _err("Clean imports failed: " + e.message);
  }
}

function WB_preflightCheck() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var liveText = doc.textFrames.length;
    var mode = doc.documentColorSpace === DocumentColorSpace.CMYK ? "CMYK" : "RGB";
    var issues = [];
    var warnings = [];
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
    if (mode === "RGB") warnings.push("Document color space is RGB (not CMYK).");

    _refocusDoc(doc);
    if (issues.length === 0) {
      return _ok("Pre-flight OK (" + mode + ", 0 live text, 0 low-PPI).", warnings);
    }
    return _ok(mode + " check: " + issues.join(", ") + ".", warnings);
  } catch (e) {
    return _err("Pre-flight failed: " + e.message);
  }
}

function WB_toggleScaleStrokes() {
  try {
    var cur = app.preferences.getBooleanPreference("scaleLineWeight");
    app.preferences.setBooleanPreference("scaleLineWeight", !cur);
    return _ok("Scale Strokes & Effects: " + (!cur ? "On" : "Off") + ".");
  } catch (e) {
    return _err("Toggle Scale Strokes failed: " + e.message);
  }
}

function WB_artboardFromSelection() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var sel = _requireSel(doc, 1);
    if (!sel) return _err("Select objects to wrap in an artboard.");
    var bounds = _getSelectionBounds(sel);
    doc.artboards.add(bounds);
    _refocusDoc(doc);
    return _ok("Created artboard #" + doc.artboards.length + ".");
  } catch (e) {
    return _err("Create artboard failed: " + e.message);
  }
}

function WB_renameArtboards(prefix) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var p = (prefix !== undefined && prefix !== null) ? String(prefix) : "Artboard-";
    var total = doc.artboards.length;
    for (var i = 0; i < total; i++) {
      var num = (total >= 10 && i + 1 < 10) ? "0" + (i + 1) : String(i + 1);
      doc.artboards[i].name = p + num;
    }
    _refocusDoc(doc);
    return _ok("Renamed " + total + " artboard(s).");
  } catch (e) {
    return _err("Rename failed: " + e.message);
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
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var removed = _pruneEmptyLayers(doc, doc);
    _refocusDoc(doc);
    return _ok("Deleted " + removed + " empty layer(s).");
  } catch (e) {
    return _err("Delete empty layers failed: " + e.message);
  }
}

function WB_sortLayersAZ() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var arr = [];
    for (var i = 0; i < doc.layers.length; i++) arr.push(doc.layers[i]);
    if (arr.length < 2) return _ok("Only one layer exists.");

    arr.sort(function (a, b) {
      var na = a.name.toLowerCase(), nb = b.name.toLowerCase();
      if (na < nb) return -1;
      if (na > nb) return 1;
      return 0;
    });
    for (var j = 0; j < arr.length; j++) {
      arr[j].move(doc, ElementPlacement.PLACEATEND);
    }
    _refocusDoc(doc);
    return _ok("Sorted " + arr.length + " top-level layers A-Z.");
  } catch (e) {
    return _err("Sort layers failed: " + e.message);
  }
}

function WB_groupSelection() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var sel = _requireSel(doc, 1);
    if (!sel) return _err("Select items to group first.");
    var grp = doc.activeLayer.groupItems.add();
    for (var i = sel.length - 1; i >= 0; i--) {
      sel[i].move(grp, ElementPlacement.PLACEATBEGINNING);
    }
    doc.selection = [grp];
    _refocusDoc(doc);
    return _ok("Grouped selection.");
  } catch (e) {
    return _err("Group failed: " + e.message);
  }
}

/* ============================================================================
 * 7. COLOR LIMITER, SPOT & CMYK CHANNEL REMOVAL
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
    meta.rasters.push(item);
  }
}

function WB_scanDocumentColors() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var warnings = [];
    var target = _collectEditableRoots(doc, warnings);
    var map = {};
    var meta = { rasterCount: 0, rasters: [] };

    for (var i = 0; i < target.roots.length; i++) {
      _collectColors(target.roots[i], map, meta);
    }

    var colors = [];
    for (var key in map) {
      if (map.hasOwnProperty(key)) {
        var rgb = _colorToRgbTuple(map[key].color);
        colors.push({
          key: key,
          r: rgb[0],
          g: rgb[1],
          b: rgb[2],
          count: map[key].count,
          isBlack: _isBlackColor(map[key].color),
          isSpot: !!map[key].isSpot
        });
      }
    }

    var extraSpots = [];
    for (var s = 0; s < doc.spots.length; s++) {
      var sp = doc.spots[s];
      if (sp.colorType === ColorModel.REGISTRATION) continue;
      var sKey = "SPOT:" + sp.name;
      if (map[sKey]) continue;
      var sRgb = _colorToRgbTuple(sp.color);
      extraSpots.push({
        key: sKey,
        r: sRgb[0],
        g: sRgb[1],
        b: sRgb[2],
        count: 0,
        isBlack: _isBlackColor(sp.color),
        isSpot: true
      });
    }

    return _ok("Scanned " + colors.length + " color(s).", warnings, {
      scope: target.scope,
      rasterCount: meta.rasterCount,
      colors: colors,
      extraSpots: extraSpots
    });
  } catch (e) {
    return _err("Scan colors failed: " + e.message);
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
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var warnings = [];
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

    var target = _collectEditableRoots(doc, warnings);
    var allMap = {};
    var meta = { rasterCount: 0, rasters: [] };
    for (var i = 0; i < target.roots.length; i++) {
      _collectColors(target.roots[i], allMap, meta);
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
          try {
            var spObj = doc.spots.getByName(key.substring(5));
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
    for (var ri = 0; ri < target.roots.length; ri++) {
      _applyColorLimitToItem(target.roots[ri], keptSet, keptList, doCmy100, stats);
    }

    _refocusDoc(doc);
    return _ok("Converted " + stats.changed + " color(s)" + (doCmy100 ? " (Black -> CMY 100)" : "") + ".", warnings, { changed: stats.changed });
  } catch (e) {
    return _err("Color limit failed: " + e.message);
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
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var warnings = [];
    var target = _collectEditableRoots(doc, warnings);
    var stats = { changed: 0 };
    for (var i = 0; i < target.roots.length; i++) {
      _spotItemToProcess(target.roots[i], stats);
    }
    _refocusDoc(doc);
    return _ok("Converted " + stats.changed + " spot color(s) to process.", warnings, { changed: stats.changed });
  } catch (e) {
    return _err("Convert spots failed: " + e.message);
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
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var sel = _requireSel(doc, 1);
    if (!sel) return _err("Select objects first.");
    var count = 0;
    for (var i = 0; i < sel.length; i++) count += _grayItem(sel[i]);
    _refocusDoc(doc);
    return _ok("Converted " + count + " color(s) to grayscale.");
  } catch (e) {
    return _err("Grayscale conversion failed: " + e.message);
  }
}

function WB_removeUnusedSwatches() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var before = doc.swatches.length;
    app.executeMenuCommand("selectallunused");
    app.executeMenuCommand("clear");
    var after = doc.swatches.length;
    _refocusDoc(doc);
    return _ok("Removed " + Math.max(0, before - after) + " unused swatch(es).");
  } catch (e) {
    return _err("Remove unused swatches failed: " + e.message);
  }
}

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
    gc.cyan = 0; gc.magenta = 0; gc.yellow = 0; gc.black = c.gray;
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

/* ============================================================================
 * 8. BRIDGETALK PHOTOSHOP RASTER WORKER
 * ========================================================================== */

function _exportEmbeddedRasterToTemp(rasterItem, outPngFile) {
  var b = rasterItem.geometricBounds;
  var w = Math.max(1, b[2] - b[0]);
  var h = Math.max(1, b[1] - b[3]);
  var tmpDoc = app.documents.add(DocumentColorSpace.RGB, w, h);
  try {
    var dup = rasterItem.duplicate(tmpDoc.activeLayer, ElementPlacement.PLACEATBEGINNING);
    dup.left = 0;
    dup.top = h;
    var opts = new ExportOptionsPNG24();
    opts.artBoardClipping = true;
    opts.transparency = true;
    opts.horizontalScale = 100;
    opts.verticalScale = 100;
    tmpDoc.exportFile(outPngFile, ExportType.PNG24, opts);
  } finally {
    tmpDoc.close(SaveOptions.DONOTSAVECHANGES);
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
  try {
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
  } finally {
    tmpDoc.close(SaveOptions.DONOTSAVECHANGES);
  }
}

function _applyPhotoshopResults(jobList) {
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
}

function WB_sendRastersToPhotoshop(keptKeysJoined, blackToCmy100, useDither, targetCount) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    if (typeof BridgeTalk === "undefined") return _err("BridgeTalk is not available.");
    if (!BridgeTalk.isRunning("photoshop")) {
      BridgeTalk.launch("photoshop");
      return _err("Launching Photoshop — click Images -> PS again once open.");
    }

    var warnings = [];
    var target = _collectEditableRoots(doc, warnings);
    var allMap = {};
    var meta = { rasterCount: 0, rasters: [] };
    for (var i = 0; i < target.roots.length; i++) {
      _collectColors(target.roots[i], allMap, meta);
    }
    if (meta.rasters.length === 0) return _err("No raster or placed images found.", warnings);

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
      if (paletteRgb.length > 0) paletteRgb.push([0, 0, 0]);
    }
    if (paletteRgb.length === 1) {
      paletteRgb.push([255, 255, 255]);
    }
    var adaptiveN = Math.max(2, Math.min(256, parseInt(targetCount, 10) || 3));

    var jobList = [];
    var stamp = new Date().getTime();
    for (var t = 0; t < meta.rasters.length; t++) {
      var it = meta.rasters[t];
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
    if (jobList.length === 0) return _err("Could not prepare images for Photoshop.", warnings);

    var jobPayloads = [];
    for (var j = 0; j < jobList.length; j++) {
      jobPayloads.push({
        src: jobList[j].srcPath.replace(/\\/g, "/"),
        out: jobList[j].outPath.replace(/\\/g, "/")
      });
    }

    var ditherFlag = (useDither === true || useDither === "true") ? "true" : "false";
    var psScript =
      "var jobs = " + _serialize(jobPayloads) + ";\n" +
      "var pal = " + _serialize(paletteRgb) + ";\n" +
      "var adaptiveN = " + adaptiveN + ";\n" +
      "var useDither = " + ditherFlag + ";\n" +
      "function convertToPalette(doc, pal, adaptiveN, useDither) {\n" +
      "  if (doc.mode != DocumentMode.RGB) doc.changeMode(DocumentMode.RGB);\n" +
      "  if (pal.length >= 2) {\n" +
      "    var desc = new ActionDescriptor();\n" +
      "    var idxDesc = new ActionDescriptor();\n" +
      "    idxDesc.putEnumerated(stringIDToTypeID('palette'), stringIDToTypeID('palette'), stringIDToTypeID('custom'));\n" +
      "    idxDesc.putInteger(stringIDToTypeID('colors'), pal.length);\n" +
      "    idxDesc.putEnumerated(stringIDToTypeID('dither'), stringIDToTypeID('dither'), stringIDToTypeID(useDither ? 'diffusion' : 'none'));\n" +
      "    if (useDither) idxDesc.putInteger(stringIDToTypeID('ditherAmount'), 75);\n" +
      "    var list = new ActionList();\n" +
      "    for (var i = 0; i < pal.length; i++) {\n" +
      "      var cDesc = new ActionDescriptor();\n" +
      "      cDesc.putDouble(stringIDToTypeID('red'), pal[i][0]);\n" +
      "      cDesc.putDouble(stringIDToTypeID('grain'), pal[i][1]);\n" +
      "      cDesc.putDouble(stringIDToTypeID('blue'), pal[i][2]);\n" +
      "      list.putObject(stringIDToTypeID('RGBColor'), cDesc);\n" +
      "    }\n" +
      "    idxDesc.putList(stringIDToTypeID('colorTable'), list);\n" +
      "    desc.putObject(stringIDToTypeID('to'), stringIDToTypeID('indexedColorMode'), idxDesc);\n" +
      "    executeAction(stringIDToTypeID('convertMode'), desc, DialogModes.NO);\n" +
      "  } else {\n" +
      "    var opts = new IndexedConversionOptions();\n" +
      "    opts.palette = Palette.LOCALADAPTIVE;\n" +
      "    opts.colors = adaptiveN;\n" +
      "    opts.dither = useDither ? Dither.DIFFUSION : Dither.NONE;\n" +
      "    if (useDither) opts.ditherAmount = 75;\n" +
      "    doc.changeMode(ChangeMode.INDEXEDCOLOR, opts);\n" +
      "  }\n" +
      "  doc.changeMode(DocumentMode.RGB);\n" +
      "}\n" +
      "for (var k = 0; k < jobs.length; k++) {\n" +
      "  var fIn = new File(jobs[k].src);\n" +
      "  if (!fIn.exists) continue;\n" +
      "  var d = app.open(fIn);\n" +
      "  convertToPalette(d, pal, adaptiveN, useDither);\n" +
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
      try { _applyPhotoshopResults(jobList); } catch (cbErr) {}
    };
    bt.send();

    _refocusDoc(doc);
    var colorCountLabel = paletteRgb.length >= 2 ? paletteRgb.length + " custom colors" : adaptiveN + " adaptive colors";
    return _ok("Sent " + jobList.length + " image(s) to Photoshop (" + colorCountLabel + ").", warnings);
  } catch (e) {
    return _err("Photoshop color limit failed: " + e.message);
  }
}

function WB_removeCmykChannels(keepC, keepM, keepY, keepK) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");

    var warnings = [];
    if (doc.documentColorSpace !== DocumentColorSpace.CMYK) {
      warnings.push("Document is RGB; converted affected colors to CMYK.");
    }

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
      return _err("Uncheck at least one CMYK channel to remove.");
    }

    var target = _collectEditableRoots(doc, warnings);
    var stats = { vectors: 0 };
    var rasters = [];
    for (var i = 0; i < target.roots.length; i++) {
      _stripCmykInItem(target.roots[i], kC, kM, kY, kK, stats, rasters);
    }

    var imgMsg = "";
    if (rasters.length > 0) {
      if (typeof BridgeTalk === "undefined") {
        warnings.push("BridgeTalk unavailable for " + rasters.length + " image(s).");
      } else if (!BridgeTalk.isRunning("photoshop")) {
        BridgeTalk.launch("photoshop");
        warnings.push("Photoshop is launching — click Apply CMYK again once open to process " + rasters.length + " image(s).");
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
          var jobPayloads = [];
          for (var j = 0; j < jobList.length; j++) {
            jobPayloads.push({
              src: jobList[j].srcPath.replace(/\\/g, "/"),
              out: jobList[j].outPath.replace(/\\/g, "/"),
              isTiff: !!jobList[j].isTiff
            });
          }

          var psScript =
            "var jobs = " + _serialize(jobPayloads) + ";\n" +
            "var rem = " + _serialize(removeNames) + ";\n" +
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
            try { _applyPhotoshopResults(jobList); } catch (cbErr) {}
          };
          bt.send();
          imgMsg = " + " + jobList.length + " image(s) sent to Photoshop";
        }
      }
    }

    _refocusDoc(doc);
    return _ok("Removed [" + removeNames.join(", ") + "] on " + stats.vectors + " vector/text color(s)" + imgMsg + ".", warnings, {
      vectors: stats.vectors,
      images: rasters.length
    });
  } catch (e) {
    return _err("CMYK channel removal failed: " + e.message);
  }
}

/* ============================================================================
 * 9. BATCH EXPORT
 * ========================================================================== */

function WB_batchExportArtboards(format, prefix, scalePct, activeOnly) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");

    var folder = Folder.selectDialog("Select export destination folder");
    if (!folder) return _ok("Export cancelled.");

    var fmt = String(format || "PNG").toUpperCase();
    var pfx = String(prefix || "");
    var scale = parseFloat(scalePct);
    if (isNaN(scale) || scale <= 0) scale = 100;

    var startIdx = activeOnly ? doc.artboards.getActiveArtboardIndex() : 0;
    var endIdx = activeOnly ? startIdx : (doc.artboards.length - 1);
    var prevIdx = doc.artboards.getActiveArtboardIndex();
    var exported = 0;

    try {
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
    } finally {
      try { doc.artboards.setActiveArtboardIndex(prevIdx); } catch (restoreErr) {}
    }

    _refocusDoc(doc);
    return _ok("Exported " + exported + " " + fmt + " file(s).", [], { exported: exported, format: fmt });
  } catch (e) {
    return _err("Export failed: " + e.message);
  }
}
