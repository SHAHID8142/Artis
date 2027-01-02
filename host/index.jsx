// Artis ES3 ExtendScript Engine
//@include "print-tools.jsx"
//@include "registrations-tools.jsx"
//@include "forma-tools.jsx"
//@include "corners-tools.jsx"
//@include "cmyk-assets.jsx"
//@include "collect-links.jsx"
//@include "tabs-tools.jsx"
//@include "margins-tools.jsx"
//@include "paste-tools.jsx"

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

/* Return keyboard focus to active Illustrator document (used on Windows CEP) */
function Artis_returnFocus() {
  try {
    if (app.documents.length > 0) {
      app.activeDocument.activate();
    }
    return _ok("", [], null);
  } catch (e) {
    return _ok("", [], null);
  }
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

function _effectiveBounds(item) {
  try {
    if (item && item.typename === "GroupItem" && item.clipped) {
      for (var i = 0; i < item.pathItems.length; i++) {
        if (item.pathItems[i].clipping) return item.pathItems[i].geometricBounds;
      }
    }
  } catch (e) {}
  return item.geometricBounds;
}

function _getSelectionBounds(sel) {
  var left = Infinity, top = -Infinity, right = -Infinity, bottom = Infinity;
  for (var i = 0; i < sel.length; i++) {
    var b = _effectiveBounds(sel[i]);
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

/* Safe, version-independent RasterItem color space classifier (avoids ES3 enum case traps & undefined===undefined) */
function _artisGetRasterColorSpace(item) {
  if (!item) return "unknown";
  var cs = null;
  try { cs = item.imageColorSpace; } catch (e) { cs = null; }
  if (cs !== null && cs !== undefined) {
    var s = String(cs).toUpperCase();
    if (s.indexOf("CMYK") !== -1) return "cmyk";
    if (s.indexOf("RGB") !== -1) return "rgb";
    if (s.indexOf("GRAY") !== -1) return "grayscale";
    if (s.indexOf("INDEX") !== -1) return "indexed";
    if (s.indexOf("LAB") !== -1) return "lab";
    if (s.indexOf("SEPARATION") !== -1 || s.indexOf("DEVICEN") !== -1 || s.indexOf("MULTI") !== -1) return "other";
  }
  try {
    var ch = Number(item.channels);
    if (ch === 3) return "rgb";
    if (ch === 4) return "cmyk";
    if (ch === 1) return "grayscale";
  } catch (e2) {}
  return "unknown";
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

function _collectEditableRoots(doc, warnings, scopeMode) {
  var mode = scopeMode || "auto";
  var hasSel = doc.selection && doc.selection.length > 0;
  var useSel = (mode === "selection") || (mode === "auto" && hasSel);
  var roots = [];
  if (useSel) {
    if (!hasSel) {
      return { scope: "selection", roots: roots, emptySelection: true };
    }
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

function WB_fitArtworkToArtboard() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");

    var warnings = [];
    var items = [];
    var scopeLabel = "selection";
    if (doc.selection && doc.selection.length > 0) {
      for (var s = 0; s < doc.selection.length; s++) {
        if (!doc.selection[s].locked && !doc.selection[s].hidden) {
          items.push(doc.selection[s]);
        }
      }
    } else {
      scopeLabel = "artwork";
      var collected = _collectEditableRoots(doc, warnings, "document");
      items = collected.roots;
    }

    if (items.length === 0) {
      return _err("No editable artwork found to fit.", warnings);
    }

    var ab = doc.artboards[doc.artboards.getActiveArtboardIndex()].artboardRect;
    var abW = ab[2] - ab[0];
    var abH = ab[1] - ab[3];
    var abCx = (ab[0] + ab[2]) / 2;
    var abCy = (ab[1] + ab[3]) / 2;
    if (abW <= 0 || abH <= 0) {
      return _err("Active artboard has invalid dimensions.", warnings);
    }

    var left = Infinity, top = -Infinity, right = -Infinity, bottom = Infinity;
    for (var i = 0; i < items.length; i++) {
      var b = _effectiveBounds(items[i]);
      if (b[0] < left) left = b[0];
      if (b[1] > top) top = b[1];
      if (b[2] > right) right = b[2];
      if (b[3] < bottom) bottom = b[3];
    }

    var artW = right - left;
    var artH = top - bottom;
    if (artW <= 0 || artH <= 0 || !isFinite(artW) || !isFinite(artH)) {
      return _err("Artwork has zero dimensions.", warnings);
    }

    var scale = Math.min(abW / artW, abH / artH);
    var scalePct = scale * 100;

    if (Math.abs(scalePct - 100) > 0.001) {
      for (var j = 0; j < items.length; j++) {
        items[j].resize(scalePct, scalePct, true, true, true, true, scalePct, Transformation.DOCUMENTORIGIN);
      }
    }

    var nLeft = Infinity, nTop = -Infinity, nRight = -Infinity, nBottom = Infinity;
    for (var k = 0; k < items.length; k++) {
      var nb = _effectiveBounds(items[k]);
      if (nb[0] < nLeft) nLeft = nb[0];
      if (nb[1] > nTop) nTop = nb[1];
      if (nb[2] > nRight) nRight = nb[2];
      if (nb[3] < nBottom) nBottom = nb[3];
    }

    var dx = abCx - ((nLeft + nRight) / 2);
    var dy = abCy - ((nTop + nBottom) / 2);
    if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) {
      for (var m = 0; m < items.length; m++) {
        items[m].translate(dx, dy);
      }
    }

    _refocusDoc(doc);
    return _ok("Fit " + scopeLabel + " to artboard (" + Math.round(scalePct * 10) / 10 + "%, aspect ratio preserved).", warnings);
  } catch (e) {
    return _err("Could not fit artwork to artboard: " + e.message);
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

function WB_matchWidthToFirst(keepProportions) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var sel = _requireSel(doc, 2);
    if (!sel) return _err("Select at least 2 objects first.");

    var b0 = _effectiveBounds(sel[0]);
    var targetW = b0[2] - b0[0];
    var lock = keepProportions === true || keepProportions === "true";
    for (var i = 1; i < sel.length; i++) {
      var bi = _effectiveBounds(sel[i]);
      var oldW = bi[2] - bi[0];
      if (oldW > 0 && targetW > 0) {
        var scaleX = (targetW / oldW) * 100;
        var scaleY = lock ? scaleX : 100;
        sel[i].resize(scaleX, scaleY, true, true, true, true, lock ? scaleX : 100, Transformation.CENTER);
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

    var b0 = _effectiveBounds(sel[0]);
    var targetH = b0[1] - b0[3];
    var lock = keepProportions === true || keepProportions === "true";
    for (var i = 1; i < sel.length; i++) {
      var bi = _effectiveBounds(sel[i]);
      var oldH = bi[1] - bi[3];
      if (oldH > 0 && targetH > 0) {
        var scaleY = (targetH / oldH) * 100;
        var scaleX = lock ? scaleY : 100;
        sel[i].resize(scaleX, scaleY, true, true, true, true, lock ? scaleY : 100, Transformation.CENTER);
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

    var entries = [];
    for (var i = 0; i < sel.length; i++) {
      entries.push({ item: sel[i], b: _effectiveBounds(sel[i]) });
    }
    entries.sort(function (a, b) { return a.b[0] - b.b[0]; });

    var cursor = entries[0].b[2] + gapPt;
    for (var j = 1; j < entries.length; j++) {
      var dx = cursor - entries[j].b[0];
      entries[j].item.translate(dx, 0);
      cursor += (entries[j].b[2] - entries[j].b[0]) + gapPt;
    }
    _refocusDoc(doc);
    return _ok("Distributed " + entries.length + " items (" + gapInput + " " + info.label + " X gap).");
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

    var entries = [];
    for (var i = 0; i < sel.length; i++) {
      entries.push({ item: sel[i], b: _effectiveBounds(sel[i]) });
    }
    entries.sort(function (a, b) { return b.b[1] - a.b[1]; });

    var cursor = entries[0].b[3] - gapPt;
    for (var j = 1; j < entries.length; j++) {
      var dy = cursor - entries[j].b[1];
      entries[j].item.translate(0, dy);
      cursor -= (entries[j].b[1] - entries[j].b[3]) + gapPt;
    }
    _refocusDoc(doc);
    return _ok("Distributed " + entries.length + " items (" + gapInput + " " + info.label + " Y gap).");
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
    var ab = _effectiveBounds(a), bb = _effectiveBounds(b);
    var aCx = (ab[0] + ab[2]) / 2;
    var aCy = (ab[1] + ab[3]) / 2;
    var bCx = (bb[0] + bb[2]) / 2;
    var bCy = (bb[1] + bb[3]) / 2;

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
    if (stats.changed === 0 && target.scope === "selection") {
      // Nothing in selection had spot colors; check full document automatically
      var docTarget = _collectEditableRoots(doc, warnings, "document");
      for (var d = 0; d < docTarget.roots.length; d++) {
        _spotItemToProcess(docTarget.roots[d], stats);
      }
      if (stats.changed > 0) {
        _refocusDoc(doc);
        return _ok("Converted " + stats.changed + " spot color(s) to process (full doc).", warnings, { changed: stats.changed });
      }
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

function _swatchColorSig(c) {
  if (!c) return "";
  var t = c.typename;
  if (t === "CMYKColor") {
    return "CMYK:" + Math.round(c.cyan) + "," + Math.round(c.magenta) + "," + Math.round(c.yellow) + "," + Math.round(c.black);
  }
  if (t === "RGBColor") {
    return "RGB:" + Math.round(c.red) + "," + Math.round(c.green) + "," + Math.round(c.blue);
  }
  if (t === "GrayColor") {
    return "GRAY:" + Math.round(c.gray);
  }
  if (t === "SpotColor" && c.spot) {
    return "SPOT:" + String(c.spot.name || "");
  }
  if (t === "GradientColor" && c.gradient) {
    return "GRAD:" + String(c.gradient.name || "");
  }
  if (t === "PatternColor" && c.pattern) {
    return "PAT:" + String(c.pattern.name || "");
  }
  return "";
}

function _collectUsedColorSigs(item, usedMap) {
  if (!item) return;
  var t = "";
  try { t = item.typename; } catch (e0) { return; }
  if (t === "GroupItem") {
    for (var g = 0; g < item.pageItems.length; g++) _collectUsedColorSigs(item.pageItems[g], usedMap);
  } else if (t === "CompoundPathItem") {
    for (var cp = 0; cp < item.pathItems.length; cp++) _collectUsedColorSigs(item.pathItems[cp], usedMap);
  } else if (t === "PathItem") {
    try {
      if (item.filled) {
        var fs = _swatchColorSig(item.fillColor);
        if (fs) usedMap[fs] = true;
        if (item.fillColor && item.fillColor.typename === "GradientColor" && item.fillColor.gradient) {
          var gsf = item.fillColor.gradient.gradientStops;
          for (var i = 0; i < gsf.length; i++) {
            var s1 = _swatchColorSig(gsf[i].color);
            if (s1) usedMap[s1] = true;
          }
        }
      }
    } catch (e1) {}
    try {
      if (item.stroked) {
        var ss = _swatchColorSig(item.strokeColor);
        if (ss) usedMap[ss] = true;
      }
    } catch (e2) {}
  } else if (t === "TextFrame") {
    try {
      var chars = item.textRange.characters;
      for (var c = 0; c < chars.length; c++) {
        var ca = chars[c].characterAttributes;
        var tf1 = _swatchColorSig(ca.fillColor);
        if (tf1) usedMap[tf1] = true;
        var ts1 = _swatchColorSig(ca.strokeColor);
        if (ts1) usedMap[ts1] = true;
      }
    } catch (e3) {}
  }
}

function _collectLayerUsedSigs(layer, usedMap) {
  for (var p = 0; p < layer.pageItems.length; p++) _collectUsedColorSigs(layer.pageItems[p], usedMap);
  if (layer.layers) {
    for (var sl = 0; sl < layer.layers.length; sl++) _collectLayerUsedSigs(layer.layers[sl], usedMap);
  }
}

function WB_removeUnusedSwatches() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");
    var before = doc.swatches.length;

    // Try Illustrator's native command first when Swatches panel allows it; otherwise fall back to safe DOM scan
    var usedMenu = false;
    try {
      var prevSel = [];
      if (doc.selection && doc.selection.length) {
        for (var s = 0; s < doc.selection.length; s++) prevSel.push(doc.selection[s]);
      }
      doc.selection = null;
      app.executeMenuCommand("selectallunused");
      var selectedSw = doc.swatches.getSelected();
      for (var i = selectedSw.length - 1; i >= 0; i--) {
        try {
          var nm = String(selectedSw[i].name || "");
          if (nm === "[None]" || nm === "[Registration]") continue;
          selectedSw[i].remove();
        } catch (eRm) {}
      }
      try { if (prevSel.length) doc.selection = prevSel; } catch (eRes) {}
      usedMenu = true;
    } catch (eMenu) {
      usedMenu = false;
    }

    if (!usedMenu) {
      var usedMap = {};
      for (var l = 0; l < doc.layers.length; l++) {
        _collectLayerUsedSigs(doc.layers[l], usedMap);
      }
      for (var j = doc.swatches.length - 1; j >= 0; j--) {
        try {
          var sw = doc.swatches[j];
          var sName = String(sw.name || "");
          if (sName === "[None]" || sName === "[Registration]") continue;
          var sig = _swatchColorSig(sw.color);
          if (sig && !usedMap[sig]) {
            sw.remove();
          }
        } catch (eSwRm) {}
      }
    }

    var after = doc.swatches.length;
    _refocusDoc(doc);
    return _ok("Removed " + Math.max(0, before - after) + " unused swatch(es).");
  } catch (e) {
    return _err("Remove unused swatches failed: " + e.message);
  }
}

function _clamp100(v) {
  if (v < 0) return 0;
  if (v > 100) return 100;
  return v;
}

function _makeCmyk(c, m, y, k) {
  var col = new CMYKColor();
  col.cyan = _clamp100(c);
  col.magenta = _clamp100(m);
  col.yellow = _clamp100(y);
  col.black = _clamp100(k);
  return col;
}

function _toCmykColor(c) {
  if (!c || c.typename === "NoColor") return null;
  if (c.typename === "CMYKColor") {
    return _makeCmyk(c.cyan, c.magenta, c.yellow, c.black);
  }
  if (c.typename === "GrayColor") {
    return _makeCmyk(0, 0, 0, c.gray);
  }
  if (c.typename === "RGBColor") {
    var r = c.red / 255, g = c.green / 255, b = c.blue / 255;
    var k = 1 - Math.max(r, Math.max(g, b));
    if (k >= 0.9999) {
      return _makeCmyk(0, 0, 0, 100);
    }
    return _makeCmyk(
      Math.round(((1 - r - k) / (1 - k)) * 1000) / 10,
      Math.round(((1 - g - k) / (1 - k)) * 1000) / 10,
      Math.round(((1 - b - k) / (1 - k)) * 1000) / 10,
      Math.round(k * 1000) / 10
    );
  }
  if (c.typename === "SpotColor" && c.spot && c.spot.color) {
    var base = _toCmykColor(c.spot.color);
    if (!base) return null;
    var tint = c.tint / 100;
    return _makeCmyk(base.cyan * tint, base.magenta * tint, base.yellow * tint, base.black * tint);
  }
  return null;
}

function _isGradientInList(list, grad) {
  for (var i = 0; i < list.length; i++) {
    if (list[i] === grad) return true;
  }
  return false;
}

function _convertCmykColorAdvanced(c, opts, stats, processedGradients) {
  if (!c || c.typename === "NoColor") return null;

  var type = c.typename;
  var keepC = opts.keepC;
  var keepM = opts.keepM;
  var keepY = opts.keepY;
  var keepK = opts.keepK;
  var compositeK = (opts.mode === "composite") && !keepK;
  var mix = opts.cmyMix / 100;

  if (type === "GradientColor" && c.gradient) {
    if (!opts.targets.gradients) return null;
    var grad = c.gradient;
    if (!_isGradientInList(processedGradients, grad)) {
      processedGradients.push(grad);
      var stops = grad.gradientStops;
      for (var s = 0; s < stops.length; s++) {
        var sc = _convertCmykColorAdvanced(stops[s].color, opts, stats, processedGradients);
        if (sc) stops[s].color = sc;
      }
      stats.gradientsConverted++;
    }
    return null;
  }

  if (compositeK) {
    if (type === "CMYKColor") {
      var needRedistribute = c.black > 0;
      var needStrip = (!keepC && c.cyan > 0) || (!keepM && c.magenta > 0) || (!keepY && c.yellow > 0);
      if (!needRedistribute && !needStrip) return null;
      var nc = c.cyan + c.black * (1 - c.cyan / 100) * mix;
      var nm = c.magenta + c.black * (1 - c.magenta / 100) * mix;
      var ny = c.yellow + c.black * (1 - c.yellow / 100) * mix;
      stats.colorsConverted++;
      return _makeCmyk(keepC ? nc : 0, keepM ? nm : 0, keepY ? ny : 0, 0);
    }
    if (type === "GrayColor") {
      var g = c.gray * mix;
      stats.colorsConverted++;
      return _makeCmyk(keepC ? g : 0, keepM ? g : 0, keepY ? g : 0, 0);
    }
    if (type === "RGBColor") {
      var cr = (1 - c.red / 255) * 100;
      var mr = (1 - c.green / 255) * 100;
      var yr = (1 - c.blue / 255) * 100;
      stats.colorsConverted++;
      return _makeCmyk(keepC ? cr : 0, keepM ? mr : 0, keepY ? yr : 0, 0);
    }
    if (type === "SpotColor" && c.spot && c.spot.color) {
      var spotConverted = _convertCmykColorAdvanced(c.spot.color, opts, stats, processedGradients);
      if (spotConverted && spotConverted.typename === "CMYKColor") {
        var tint = c.tint / 100;
        return _makeCmyk(
          spotConverted.cyan * tint,
          spotConverted.magenta * tint,
          spotConverted.yellow * tint,
          spotConverted.black * tint
        );
      }
      stats.skipped++;
      return null;
    }
    stats.skipped++;
    return null;
  }

  // Strip / Zero mode (or composite mode when K is still kept)
  var cmyk = _toCmykColor(c);
  if (!cmyk) {
    stats.skipped++;
    return null;
  }
  var changed = (type !== "CMYKColor");
  if (!keepC && cmyk.cyan > 0) { cmyk.cyan = 0; changed = true; }
  if (!keepM && cmyk.magenta > 0) { cmyk.magenta = 0; changed = true; }
  if (!keepY && cmyk.yellow > 0) { cmyk.yellow = 0; changed = true; }
  if (!keepK && cmyk.black > 0) { cmyk.black = 0; changed = true; }
  if (!changed) return null;
  stats.colorsConverted++;
  return cmyk;
}

function _processCmykItem(item, opts, stats, processedGradients, placedQueue, rasterQueue) {
  if (!item || item.locked || item.hidden) return;
  var t = item.typename;

  if (t === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) {
      _processCmykItem(item.pageItems[i], opts, stats, processedGradients, placedQueue, rasterQueue);
    }
  } else if (t === "CompoundPathItem") {
    for (var j = 0; j < item.pathItems.length; j++) {
      _processCmykItem(item.pathItems[j], opts, stats, processedGradients, placedQueue, rasterQueue);
    }
  } else if (t === "PathItem") {
    try {
      if (item.filled && item.fillColor && item.fillColor.typename !== "NoColor") {
        if (item.fillColor.typename === "GradientColor") {
          if (opts.targets.gradients) {
            _convertCmykColorAdvanced(item.fillColor, opts, stats, processedGradients);
          }
        } else if (opts.targets.vectors) {
          var nf = _convertCmykColorAdvanced(item.fillColor, opts, stats, processedGradients);
          if (nf) item.fillColor = nf;
        }
      }
      if (item.stroked && item.strokeColor && item.strokeColor.typename !== "NoColor") {
        if (item.strokeColor.typename === "GradientColor") {
          if (opts.targets.gradients) {
            _convertCmykColorAdvanced(item.strokeColor, opts, stats, processedGradients);
          }
        } else if (opts.targets.vectors) {
          var ns = _convertCmykColorAdvanced(item.strokeColor, opts, stats, processedGradients);
          if (ns) item.strokeColor = ns;
        }
      }
    } catch (ePath) {
      stats.skipped++;
    }
  } else if (t === "TextFrame") {
    if (!opts.targets.text) return;
    try {
      var chars = item.textRange.characters;
      for (var k = 0; k < chars.length; k++) {
        var ca = chars[k].characterAttributes;
        try {
          if (ca.fillColor && ca.fillColor.typename !== "NoColor") {
            var ntf = _convertCmykColorAdvanced(ca.fillColor, opts, stats, processedGradients);
            if (ntf) ca.fillColor = ntf;
          }
        } catch (e1) {}
        try {
          if (ca.strokeColor && ca.strokeColor.typename !== "NoColor") {
            var nts = _convertCmykColorAdvanced(ca.strokeColor, opts, stats, processedGradients);
            if (nts) ca.strokeColor = nts;
          }
        } catch (e2) {}
      }
    } catch (eText) {
      stats.skipped++;
    }
  } else if (t === "PlacedItem") {
    if (opts.targets.linked) placedQueue.push(item);
  } else if (t === "RasterItem") {
    if (opts.targets.embedded) rasterQueue.push(item);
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
      var origMat = jb.item.matrix;
      var origBounds = jb.item.geometricBounds;
      jb.item.relink(outF);
      _caApplyExactPlacement(jb.item, origMat, origBounds, false);
    } else {
      var oldItem = jb.item;
      var oldMat = oldItem.matrix;
      var oldBounds = oldItem.geometricBounds;
      var oldOpacity = oldItem.opacity;
      var oldBlend = oldItem.blendingMode;
      var parent = oldItem.parent;
      var placed = (parent && parent.typename === "GroupItem")
        ? parent.placedItems.add()
        : oldItem.layer.placedItems.add();
      placed.file = outF;
      _caApplyExactPlacement(placed, oldMat, oldBounds, true);
      try { placed.opacity = oldOpacity; } catch (eop) {}
      try { placed.blendingMode = oldBlend; } catch (ebl) {}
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
    if (!_ensurePhotoshopRunning()) {
      return _err("Could not launch Adobe Photoshop. Open Photoshop and retry.");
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
      var pf = null;
      try { if (it.typename === "PlacedItem") pf = it.file; } catch (ef) { pf = null; }
      if (it.typename === "PlacedItem" && pf && pf.exists) {
        var base = pf.name.replace(/\.[^\.]+$/, "");
        var outP = new File(pf.parent.fsName + "/" + base + "-artis.png");
        jobList.push({ item: it, isEmbedded: false, srcPath: pf.fsName, outPath: outP.fsName });
      } else if (it.typename === "RasterItem") {
        var tmpSrc = new File(Folder.temp.fsName + "/artis_in_" + stamp + "_" + t + ".png");
        var tmpOut = new File(Folder.temp.fsName + "/artis_out_" + stamp + "_" + t + ".png");
        _caExportEmbeddedRgbPng(doc, it, tmpSrc);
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
    bt.target = _getPhotoshopTarget();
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

var _cachedPhotoshopTarget = null;

function _parseTargetVersion(specifier) {
  var match = String(specifier).match(/(\d+(?:\.\d+)?)/);
  return match ? parseFloat(match[1]) : 0;
}

function _getPhotoshopTarget() {
  if (_cachedPhotoshopTarget) return _cachedPhotoshopTarget;
  try {
    var targets = BridgeTalk.getTargets();
    var bestTarget = null;
    var bestVersion = -1;
    if (targets && targets.length) {
      for (var i = 0; i < targets.length; i++) {
        var t = String(targets[i]);
        if (t.toLowerCase().indexOf("photoshop") === 0) {
          if (BridgeTalk.isRunning(t)) {
            _cachedPhotoshopTarget = t;
            return t;
          }
          var ver = _parseTargetVersion(t);
          if (!bestTarget || ver > bestVersion) {
            bestTarget = t;
            bestVersion = ver;
          }
        }
      }
    }
    if (bestTarget) {
      _cachedPhotoshopTarget = bestTarget;
      return bestTarget;
    }
  } catch (e) {}
  _cachedPhotoshopTarget = "photoshop";
  return _cachedPhotoshopTarget;
}

function _ensurePhotoshopRunning() {
  var psTarget = _getPhotoshopTarget();
  if (!BridgeTalk.isRunning(psTarget)) {
    BridgeTalk.launch(psTarget);
    var waited = 0;
    while (!BridgeTalk.isRunning(psTarget) && waited < 20000) {
      $.sleep(500);
      waited += 500;
    }
  }
  return BridgeTalk.isRunning(psTarget);
}

function _getRasterItemPPI(doc, item) {
  try {
    var m = item.matrix;
    if (m) {
      var scaleX = Math.sqrt(m.mValueA * m.mValueA + m.mValueB * m.mValueB);
      var scaleY = Math.sqrt(m.mValueC * m.mValueC + m.mValueD * m.mValueD);
      var ppiX = (scaleX > 0) ? (72 / scaleX) : 0;
      var ppiY = (scaleY > 0) ? (72 / scaleY) : 0;
      var effectivePPI = Math.max(ppiX, ppiY);
      if (isFinite(effectivePPI) && effectivePPI > 0) {
        return Math.max(72, Math.min(2400, Math.round(effectivePPI)));
      }
    }
  } catch (matrixErr) {}

  try {
    var detectedPPI = Number(item.resolution);
    if (isFinite(detectedPPI) && detectedPPI > 0) {
      return Math.max(72, Math.min(2400, Math.round(detectedPPI)));
    }
  } catch (resolutionErr) {}

  try {
    var docPPI = Number(doc.rasterEffectSettings.resolution);
    if (isFinite(docPPI) && docPPI >= 72 && docPPI <= 2400) {
      return Math.round(docPPI);
    }
  } catch (docErr) {}

  return 300;
}

function _exportEmbeddedRasterCmykTiff(item, outTiffFile, ppi) {
  var itemW = Math.max(1, item.width);
  var itemH = Math.max(1, item.height);
  var tempDoc = app.documents.add(DocumentColorSpace.CMYK, itemW, itemH);
  try {
    var dup = item.duplicate(tempDoc, ElementPlacement.PLACEATBEGINNING);
    dup.left = 0;
    dup.top = itemH;
    var exportOpts = new ExportOptionsTIFF();
    exportOpts.imageColorSpace = ImageColorSpace.CMYK;
    exportOpts.resolution = ppi;
    exportOpts.lZWCompression = true;
    tempDoc.exportFile(outTiffFile, ExportType.TIFF, exportOpts);
  } finally {
    tempDoc.close(SaveOptions.DONOTSAVECHANGES);
  }
}

function _processImageCmykInPhotoshop(inputPath, outputPath, opts) {
  if (!_ensurePhotoshopRunning()) {
    throw new Error("Could not launch Adobe Photoshop.");
  }

  var safeIn = inputPath.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  var safeOut = outputPath.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  var doCompositeK = (opts.mode === "composite") && !opts.keepK;
  var mixParsed = Number(opts.cmyMix);
  var mixVal = isNaN(mixParsed) ? 100 : Math.max(0, Math.min(100, mixParsed));

  var lines = [
    'var prevDlg = app.displayDialogs;',
    'app.displayDialogs = DialogModes.NO;',
    'var inFile = new File("' + safeIn + '");',
    'var outFile = new File("' + safeOut + '");',
    'var psDoc = app.open(inFile);',
    'try {',
    'var hasAlpha = false;',
    'try { if (psDoc.layers.length > 1 || (psDoc.layers.length === 1 && !psDoc.layers[0].isBackgroundLayer)) hasAlpha = true; } catch (ea) {}',
    'if (psDoc.layers.length > 1) { if (hasAlpha) psDoc.mergeVisibleLayers(); else psDoc.flatten(); }',
    'if (psDoc.mode == DocumentMode.BITMAP || psDoc.mode == DocumentMode.INDEXEDCOLOR) {',
    '  psDoc.changeMode(ChangeMode.RGB);',
    '}',
    'if (psDoc.mode != DocumentMode.CMYK) { psDoc.changeMode(ChangeMode.CMYK); }',
    (opts.setPpi && opts.setPpi > 0 ? ('psDoc.resizeImage(undefined, undefined, ' + Math.round(opts.setPpi) + ', ResampleMethod.NONE);') : ''),
    'var comps = psDoc.componentChannels;'
  ];

  if (doCompositeK) {
    lines.push(
      'function applyBlackTo(targetCh) {',
      '  psDoc.activeChannels = [targetCh];',
      '  var desc = new ActionDescriptor();',
      '  var withDesc = new ActionDescriptor();',
      '  var ref = new ActionReference();',
      '  ref.putEnumerated(charIDToTypeID("Chnl"), charIDToTypeID("Chnl"), charIDToTypeID("Blck"));',
      '  withDesc.putReference(charIDToTypeID("T   "), ref);',
      '  withDesc.putEnumerated(charIDToTypeID("Clcl"), charIDToTypeID("BlnM"), charIDToTypeID("Mltp"));',
      '  desc.putObject(charIDToTypeID("With"), charIDToTypeID("Clcl"), withDesc);',
      (mixVal < 100 ? '  desc.putUnitDouble(charIDToTypeID("Opct"), charIDToTypeID("#Prc"), ' + mixVal + ');' : ''),
      '  executeAction(charIDToTypeID("AppI"), desc, DialogModes.NO);',
      '}'
    );
    if (opts.keepC) lines.push('applyBlackTo(comps[0]);');
    if (opts.keepM) lines.push('applyBlackTo(comps[1]);');
    if (opts.keepY) lines.push('applyBlackTo(comps[2]);');
  }

  lines.push(
    'var clearWhite = new SolidColor();',
    'clearWhite.rgb.red = 255; clearWhite.rgb.green = 255; clearWhite.rgb.blue = 255;',
    'function clearChannel(ch) {',
    '  psDoc.activeChannels = [ch];',
    '  psDoc.selection.selectAll();',
    '  psDoc.selection.fill(clearWhite);',
    '  psDoc.selection.deselect();',
    '}'
  );
  if (!opts.keepC) lines.push('clearChannel(comps[0]);');
  if (!opts.keepM) lines.push('clearChannel(comps[1]);');
  if (!opts.keepY) lines.push('clearChannel(comps[2]);');
  if (!opts.keepK) lines.push('clearChannel(comps[3]);');

  lines.push(
    'psDoc.activeChannels = comps;',
    'var tiffOpts = new TiffSaveOptions();',
    'tiffOpts.imageCompression = (psDoc.bitsPerChannel == BitsPerChannelType.SIXTEEN) ? TIFFEncoding.TIFFZIP : TIFFEncoding.TIFFLZW;',
    'tiffOpts.embedColorProfile = true;',
    'tiffOpts.layers = false;',
    'tiffOpts.saveImagePyramid = false;',
    'tiffOpts.transparency = hasAlpha;',
    'psDoc.saveAs(outFile, tiffOpts, true, Extension.LOWERCASE);',
    '} finally {',
    '  try { psDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (ec) {}',
    '  app.displayDialogs = prevDlg;',
    '}',
    '"OK";'
  );

  var bt = new BridgeTalk();
  bt.target = _getPhotoshopTarget();
  bt.body = lines.join("\n");

  var result = null;
  var errorMsg = null;
  bt.onResult = function (resObj) { result = resObj.body; };
  bt.onError = function (errObj) { errorMsg = errObj.body; };
  bt.send(120);

  if (errorMsg) {
    throw new Error("Photoshop error: " + errorMsg);
  }
  if (result !== "OK") {
    throw new Error("Photoshop did not complete image conversion.");
  }
}

function WB_removeCmykChannels(keepC, keepM, keepY, keepK, optionsObj) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");

    var warnings = [];
    if (doc.documentColorSpace !== DocumentColorSpace.CMYK) {
      if (typeof app.executeMenuCommand === "function") {
        app.executeMenuCommand("doc-color-cmyk");
        warnings.push("Switched document color mode from RGB to CMYK.");
      } else {
        return _err("Switch Document Color Mode to CMYK (File > Document Color Mode > CMYK Color) and retry.");
      }
    }

    var rawOpts = optionsObj || {};
    var opts = {
      keepC: keepC === true || keepC === "true",
      keepM: keepM === true || keepM === "true",
      keepY: keepY === true || keepY === "true",
      keepK: keepK === true || keepK === "true",
      mode: (rawOpts.mode === "strip") ? "strip" : "composite",
      cmyMix: (typeof rawOpts.cmyMix !== "undefined" && !isNaN(Number(rawOpts.cmyMix))) ? Math.max(0, Math.min(100, Number(rawOpts.cmyMix))) : 100,
      scope: rawOpts.scope || "auto",
      targets: {
        vectors: rawOpts.targets ? (rawOpts.targets.vectors !== false) : true,
        text: rawOpts.targets ? (rawOpts.targets.text !== false) : true,
        gradients: rawOpts.targets ? (rawOpts.targets.gradients !== false) : true,
        linked: rawOpts.targets ? (rawOpts.targets.linked !== false) : true,
        embedded: rawOpts.targets ? (rawOpts.targets.embedded !== false) : true
      }
    };

    var removeNames = [];
    if (!opts.keepC) removeNames.push("Cyan");
    if (!opts.keepM) removeNames.push("Magenta");
    if (!opts.keepY) removeNames.push("Yellow");
    if (!opts.keepK) removeNames.push("Black");
    if (removeNames.length === 0) {
      return _err("Uncheck at least one CMYK channel to process.");
    }

    var target = _collectEditableRoots(doc, warnings, opts.scope);
    if (target.emptySelection) {
      return _err("Select at least one object or switch Scope to Full Document.");
    }

    var stats = {
      colorsConverted: 0,
      gradientsConverted: 0,
      placedImagesConverted: 0,
      rasterImagesConverted: 0,
      skipped: 0
    };
    var processedGradients = [];
    var placedQueue = [];
    var rasterQueue = [];

    for (var i = 0; i < target.roots.length; i++) {
      _processCmykItem(target.roots[i], opts, stats, processedGradients, placedQueue, rasterQueue);
    }

    var totalImages = placedQueue.length + rasterQueue.length;
    if (totalImages > 0) {
      if (typeof BridgeTalk === "undefined") {
        warnings.push("BridgeTalk unavailable for " + totalImages + " image(s).");
      } else {
        var suffix = (opts.mode === "composite" && !opts.keepK) ? "_CMY.tif" : "_cmyk.tif";

        for (var p = 0; p < placedQueue.length; p++) {
          var pItem = placedQueue[p];
          try {
            var srcFile = pItem.file;
            if (!srcFile || !srcFile.exists) {
              stats.skipped++;
              continue;
            }
            var baseName = srcFile.name.replace(/\.[^\.]+$/, "");
            var outFile = new File(srcFile.parent.fsName + "/" + baseName + suffix);
            var origMat = pItem.matrix;
            var origBounds = pItem.geometricBounds;

            _processImageCmykInPhotoshop(srcFile.fsName, outFile.fsName, opts);

            if (outFile.exists) {
              pItem.relink(outFile);
              _caApplyExactPlacement(pItem, origMat, origBounds, false);
              stats.placedImagesConverted++;
            } else {
              warnings.push("Output missing for: " + srcFile.name);
            }
          } catch (pe) {
            warnings.push("Linked image error: " + pe.message);
          }
        }

        var tempFolder = Folder.temp;
        var stamp = new Date().getTime();
        for (var r = 0; r < rasterQueue.length; r++) {
          var rItem = rasterQueue[r];
          try {
            var oldMat = rItem.matrix;
            var oldBounds = rItem.geometricBounds;
            var itemOpacity = rItem.opacity;
            var itemBlend = rItem.blendingMode;
            var parent = rItem.parent;

            var rawPng = new File(tempFolder.fsName + "/artis_raw_" + stamp + "_" + r + ".png");
            var cmyTiff = new File(tempFolder.fsName + "/artis_cmy_" + stamp + "_" + r + ".tif");
            var sourcePPI = _getRasterItemPPI(doc, rItem);

            _caExportEmbeddedRgbPng(doc, rItem, rawPng);
            opts.setPpi = sourcePPI;
            _processImageCmykInPhotoshop(rawPng.fsName, cmyTiff.fsName, opts);
            opts.setPpi = 0;

            if (cmyTiff.exists) {
              app.activeDocument = doc;
              var placed = (parent && parent.typename === "GroupItem")
                ? parent.placedItems.add()
                : rItem.layer.placedItems.add();
              placed.file = cmyTiff;
              _caApplyExactPlacement(placed, oldMat, oldBounds, true);
              try { placed.opacity = itemOpacity; } catch (eop) {}
              try { placed.blendingMode = itemBlend; } catch (ebl) {}
              placed.move(rItem, ElementPlacement.PLACEBEFORE);
              placed.embed();
              rItem.remove();
              stats.rasterImagesConverted++;
            } else {
              warnings.push("Failed to process embedded image #" + (r + 1));
            }

            if (rawPng.exists) rawPng.remove();
            if (cmyTiff.exists) cmyTiff.remove();
          } catch (re) {
            app.activeDocument = doc;
            warnings.push("Embedded image error: " + re.message);
          }
        }
      }
    }

    _refocusDoc(doc);
    var modeLabel = (opts.mode === "composite" && !opts.keepK) ? "K->CMY" : "Strip [" + removeNames.join(",") + "]";
    var parts = [
      stats.colorsConverted + " color(s)",
      stats.gradientsConverted + " gradient(s)"
    ];
    if (stats.placedImagesConverted > 0) parts.push(stats.placedImagesConverted + " linked");
    if (stats.rasterImagesConverted > 0) parts.push(stats.rasterImagesConverted + " embedded");
    if (stats.skipped > 0) parts.push(stats.skipped + " skipped");

    return _ok(modeLabel + " (" + target.scope + "): " + parts.join(", ") + ".", warnings, stats);
  } catch (e) {
    return _err("CMYK conversion failed: " + e.message);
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
    return _ok("Exported " + exported + " " + fmt + " file(s).", [], { exported: exported, format: fmt, folder: folder.fsName });
  } catch (e) {
    return _err("Export failed: " + e.message);
  }
}
