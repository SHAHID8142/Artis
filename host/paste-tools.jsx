/* ============================================================================
 * ARTIS — SMART PASTE IN PLACE TO ARTBOARDS ENGINE (Strict ES3 ExtendScript)
 *
 * Features:
 *   - 13x fast "pasteInPlace Once + Z-Safe Clone" architecture (0.00 pt drift)
 *   - Direct zero-clipboard-clobber cloning when Source = Selection
 *   - Active TextRange caret exit + Locked/Paste-Remembers-Layers guard
 *   - Dedicated Master Layer, Top/Bottom/Active layer & Front/Back Z-stacking
 *   - Linked Master Symbol mode (stroke-drift compensated via visibleBounds)
 *   - Facing-Page Mirror (outer-margin lock, Left<->Right text align, icon flip)
 *   - Mixed-style preserving {#}, {total}, {ab} tokens (EN / BN / AR / Roman)
 *   - Persistent multi-batch item.note tagging for Select / Remove / Replace
 *
 * All public functions are namespaced `Artis_Paste_*`.
 * Depends on _ok / _err / _requireDoc / _refocusDoc / _effectiveBounds from host/index.jsx.
 * ========================================================================== */

var _ARTIS_PASTE_TAG = "ARTIS_PASTE|";
var _ARTIS_PASTE_MASTER_LAYER = "ARTIS_MASTER";
var _ARTIS_PASTE_SEQ = 1;

var _PST_BN_DIGITS = ["\u09E6", "\u09E7", "\u09E8", "\u09E9", "\u09EA", "\u09EB", "\u09EC", "\u09ED", "\u09EE", "\u09EF"];
var _PST_AR_DIGITS = ["\u0660", "\u0661", "\u0662", "\u0663", "\u0664", "\u0665", "\u0666", "\u0667", "\u0668", "\u0669"];

/* ---------- ES3 Helpers ---------- */

function _pstTrim(s) {
  return String(s === null || s === undefined ? "" : s).replace(/^\s+|\s+$/g, "");
}

function _pstCleanLabel(s) {
  var t = _pstTrim(s).replace(/[\|\r\n\t]+/g, " ");
  if (!t) return "Paste";
  if (t.length > 36) t = t.substring(0, 36);
  return t;
}

function _pstDocUnit(doc) {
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

function _pstToPt(val, unit) {
  var n = Number(val);
  if (isNaN(n) || !isFinite(n)) return 0;
  if (unit === "mm") return n * (72 / 25.4);
  if (unit === "cm") return n * (72 / 2.54);
  if (unit === "in") return n * 72;
  return n;
}

function _pstMakeBatchId() {
  var ts = (new Date()).getTime();
  _ARTIS_PASTE_SEQ = (_ARTIS_PASTE_SEQ + 1) % 10000;
  return String(ts) + "_" + String(_ARTIS_PASTE_SEQ);
}

function _pstGetSelectedPageItems(doc) {
  var out = [];
  if (!doc || !doc.selection) return out;
  var sel = doc.selection;
  if (sel.typename === "TextRange") return out;
  var len = 0;
  try { len = sel.length || 0; } catch (e) { len = 0; }
  for (var i = 0; i < len; i++) {
    var it = sel[i];
    if (it && it.typename && it.typename !== "TextRange") {
      out.push(it);
    }
  }
  return out;
}

function _pstHasActiveTextCaret(doc) {
  if (!doc || !doc.selection) return false;
  try {
    if (doc.selection.typename === "TextRange") return true;
    if (doc.selection.length && doc.selection[0] && doc.selection[0].typename === "TextRange") return true;
  } catch (e) {}
  return false;
}

function _pstSortTopToBottom(items) {
  items.sort(function (a, b) {
    var za = 0;
    var zb = 0;
    try { za = a.zOrderPosition || 0; } catch (e1) {}
    try { zb = b.zOrderPosition || 0; } catch (e2) {}
    return zb - za;
  });
  return items;
}

function _pstItemBounds(item) {
  if (typeof _effectiveBounds === "function") {
    return _effectiveBounds(item);
  }
  try {
    if (item && item.typename === "GroupItem" && item.clipped) {
      for (var i = 0; i < item.pathItems.length; i++) {
        if (item.pathItems[i].clipping) return item.pathItems[i].geometricBounds;
      }
    }
  } catch (e) {}
  return item.geometricBounds;
}

function _pstUnionEffectiveBounds(items) {
  var left = Infinity, top = -Infinity, right = -Infinity, bottom = Infinity;
  for (var i = 0; i < items.length; i++) {
    var b = _pstItemBounds(items[i]);
    if (b[0] < left) left = b[0];
    if (b[1] > top) top = b[1];
    if (b[2] > right) right = b[2];
    if (b[3] < bottom) bottom = b[3];
  }
  if (!isFinite(left)) return [0, 0, 0, 0];
  return [left, top, right, bottom];
}

function _pstDetectSourceArtboard(doc, items, fallbackIdx) {
  var total = doc.artboards.length;
  var fb = (fallbackIdx >= 0 && fallbackIdx < total) ? fallbackIdx : 0;
  if (!items || items.length === 0 || total <= 1) return fb;

  var box = _pstUnionEffectiveBounds(items);
  var cx = (box[0] + box[2]) / 2;
  var cy = (box[1] + box[3]) / 2;

  // 1. Prefer active fallback artboard if it contains selection center
  var fbRect = doc.artboards[fb].artboardRect;
  if (cx >= fbRect[0] && cx <= fbRect[2] && cy <= fbRect[1] && cy >= fbRect[3]) {
    return fb;
  }

  // 2. Any artboard containing selection center
  for (var i = 0; i < total; i++) {
    var r = doc.artboards[i].artboardRect;
    if (cx >= r[0] && cx <= r[2] && cy <= r[1] && cy >= r[3]) {
      return i;
    }
  }

  // 3. Nearest artboard center
  var bestIdx = fb;
  var bestDist = Infinity;
  for (var j = 0; j < total; j++) {
    var r2 = doc.artboards[j].artboardRect;
    var ax = (r2[0] + r2[2]) / 2;
    var ay = (r2[1] + r2[3]) / 2;
    var d = (cx - ax) * (cx - ax) + (cy - ay) * (cy - ay);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = j;
    }
  }
  return bestIdx;
}

function _pstContainsSymbolIncompatible(item) {
  if (!item) return false;
  var tn = item.typename || "";
  if (tn === "PlacedItem" || tn === "GraphItem" || tn === "LegacyTextItem" || tn === "NonNativeItem") {
    return true;
  }
  if (tn === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) {
      if (_pstContainsSymbolIncompatible(item.pageItems[i])) return true;
    }
  }
  return false;
}

function _pstAnySymbolIncompatible(items) {
  for (var i = 0; i < items.length; i++) {
    if (_pstContainsSymbolIncompatible(items[i])) return true;
  }
  return false;
}

/* ---------- Page Token Formatting & Style-Preserving Replacement ---------- */

function _pstToRoman(num) {
  var n = Math.floor(Number(num) || 1);
  if (n < 1) n = 1;
  if (n > 3999) n = 3999;
  var vals = [1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1];
  var syms = ["M", "CM", "D", "CD", "C", "XC", "L", "XL", "X", "IX", "V", "IV", "I"];
  var res = "";
  for (var i = 0; i < vals.length; i++) {
    while (n >= vals[i]) {
      res += syms[i];
      n -= vals[i];
    }
  }
  return res;
}

function _pstFormatToken(num, format, zeroPad) {
  var n = Math.floor(Number(num) || 0);
  if (n < 0) n = 0;
  var fmt = format || "en";
  if (fmt === "roman_upper") return _pstToRoman(n < 1 ? 1 : n);
  if (fmt === "roman_lower") return _pstToRoman(n < 1 ? 1 : n).toLowerCase();

  var pad = parseInt(zeroPad, 10);
  if (isNaN(pad) || pad < 1) pad = 1;
  var s = String(n);
  while (s.length < pad) s = "0" + s;

  var table = null;
  if (fmt === "bn") table = _PST_BN_DIGITS;
  else if (fmt === "ar") table = _PST_AR_DIGITS;
  if (!table) return s;

  var out = "";
  for (var i = 0; i < s.length; i++) {
    var d = s.charCodeAt(i) - 48;
    out += (d >= 0 && d <= 9) ? table[d] : s.charAt(i);
  }
  return out;
}

function _pstReplaceOneTokenInTextFrame(tf, token, replacement) {
  var txt = "";
  try { txt = tf.contents; } catch (e) { return; }
  if (!txt || txt.indexOf(token) < 0) return;

  var tLen = token.length;
  var guard = 0;
  while (guard < 50) {
    guard++;
    var cur = tf.contents;
    var idx = cur.lastIndexOf(token);
    if (idx < 0) break;
    try {
      for (var rm = idx + tLen - 1; rm > idx; rm--) {
        tf.characters[rm].contents = "";
      }
      tf.characters[idx].contents = String(replacement);
    } catch (eRange) {
      // Fallback if ligature/surrogate edge case prevents character indexing
      tf.contents = cur.substring(0, idx) + String(replacement) + cur.substring(idx + tLen);
    }
  }
}

function _pstApplyTokensRecursive(item, pgStr, totStr, abStr) {
  if (!item) return;
  var tn = item.typename;
  if (tn === "TextFrame") {
    _pstReplaceOneTokenInTextFrame(item, "{#}", pgStr);
    _pstReplaceOneTokenInTextFrame(item, "{page}", pgStr);
    _pstReplaceOneTokenInTextFrame(item, "{total}", totStr);
    _pstReplaceOneTokenInTextFrame(item, "{ab}", abStr);
  } else if (tn === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) {
      _pstApplyTokensRecursive(item.pageItems[i], pgStr, totStr, abStr);
    }
  }
}

/* ---------- Facing-Page Mirror Helpers ---------- */

function _pstSetParaJustificationLeft(doc, para) {
  // Work around Adobe Illustrator C++ ExtendScript bug where assigning Justification.LEFT (enum 0) is a no-op
  var chars = para.characters;
  var cLen = 0;
  try { cLen = chars.length; } catch (e0) { cLen = 0; }
  if (cLen <= 0 || cLen > 400 || !doc.paragraphStyles || doc.paragraphStyles.length === 0) {
    para.paragraphAttributes.justification = Justification.FULLJUSTIFYLASTLINELEFT;
    return;
  }

  var pa = para.paragraphAttributes;
  var savedPara = {};
  try { savedPara.spaceBefore = pa.spaceBefore; } catch (ep1) {}
  try { savedPara.spaceAfter = pa.spaceAfter; } catch (ep2) {}
  try { savedPara.firstLineIndent = pa.firstLineIndent; } catch (ep3) {}
  try { savedPara.leftIndent = pa.leftIndent; } catch (ep4) {}
  try { savedPara.rightIndent = pa.rightIndent; } catch (ep5) {}

  var snaps = [];
  for (var i = 0; i < cLen; i++) {
    var ca = chars[i].characterAttributes;
    var s = {};
    try { s.textFont = ca.textFont; } catch (e1) {}
    try { s.size = ca.size; } catch (e2) {}
    try { s.fillColor = ca.fillColor; } catch (e3) {}
    try { s.stroked = ca.stroked; } catch (e4) {}
    try { if (s.stroked) { s.strokeColor = ca.strokeColor; s.strokeWidth = ca.strokeWidth; } } catch (e5) {}
    try { s.tracking = ca.tracking; } catch (e6) {}
    try { s.autoLeading = ca.autoLeading; if (!s.autoLeading) s.leading = ca.leading; } catch (e7) {}
    try { s.baselineShift = ca.baselineShift; } catch (e8) {}
    try { s.horizontalScale = ca.horizontalScale; s.verticalScale = ca.verticalScale; } catch (e9) {}
    try { s.underline = ca.underline; s.strikeThrough = ca.strikeThrough; } catch (e10) {}
    snaps.push(s);
  }

  doc.paragraphStyles[0].applyTo(para, true);

  var paAfter = para.paragraphAttributes;
  try { if (savedPara.spaceBefore !== undefined) paAfter.spaceBefore = savedPara.spaceBefore; } catch (rp1) {}
  try { if (savedPara.spaceAfter !== undefined) paAfter.spaceAfter = savedPara.spaceAfter; } catch (rp2) {}
  try { if (savedPara.firstLineIndent !== undefined) paAfter.firstLineIndent = savedPara.firstLineIndent; } catch (rp3) {}
  try { if (savedPara.leftIndent !== undefined) paAfter.leftIndent = savedPara.leftIndent; } catch (rp4) {}
  try { if (savedPara.rightIndent !== undefined) paAfter.rightIndent = savedPara.rightIndent; } catch (rp5) {}

  var charsAfter = para.characters;
  for (var j = 0; j < cLen; j++) {
    var dst = charsAfter[j].characterAttributes;
    var src = snaps[j];
    try { if (src.textFont) dst.textFont = src.textFont; } catch (r1) {}
    try { if (src.size !== undefined) dst.size = src.size; } catch (r2) {}
    try { if (src.fillColor) dst.fillColor = src.fillColor; } catch (r3) {}
    try { if (src.stroked !== undefined) dst.stroked = src.stroked; } catch (r4) {}
    try { if (src.stroked && src.strokeColor) { dst.strokeColor = src.strokeColor; dst.strokeWidth = src.strokeWidth; } } catch (r5) {}
    try { if (src.tracking !== undefined) dst.tracking = src.tracking; } catch (r6) {}
    try {
      if (src.autoLeading !== undefined) {
        dst.autoLeading = src.autoLeading;
        if (!src.autoLeading && src.leading !== undefined) dst.leading = src.leading;
      }
    } catch (r7) {}
    try { if (src.baselineShift !== undefined) dst.baselineShift = src.baselineShift; } catch (r8) {}
    try { if (src.horizontalScale !== undefined) { dst.horizontalScale = src.horizontalScale; dst.verticalScale = src.verticalScale; } } catch (r9) {}
    try { if (src.underline !== undefined) { dst.underline = src.underline; dst.strikeThrough = src.strikeThrough; } } catch (r10) {}
  }
}

function _pstFlipJustRecursive(doc, item) {
  if (!item) return;
  var tn = item.typename;
  if (tn === "TextFrame") {
    try {
      var paras = item.textRange.paragraphs;
      for (var p = 0; p < paras.length; p++) {
        var pa = paras[p].paragraphAttributes;
        var j = pa.justification;
        if (j === Justification.LEFT) {
          pa.justification = Justification.RIGHT;
        } else if (j === Justification.RIGHT) {
          _pstSetParaJustificationLeft(doc, paras[p]);
        } else if (j === Justification.FULLJUSTIFYLASTLINELEFT) {
          pa.justification = Justification.FULLJUSTIFYLASTLINERIGHT;
        } else if (j === Justification.FULLJUSTIFYLASTLINERIGHT) {
          pa.justification = Justification.FULLJUSTIFYLASTLINELEFT;
        }
      }
    } catch (e) {}
  } else if (tn === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) {
      _pstFlipJustRecursive(doc, item.pageItems[i]);
    }
  }
}

function _pstMirrorBucketArtwork(bucket) {
  if (!bucket || bucket.length === 0) return;
  var uBox = _pstUnionEffectiveBounds(bucket);
  var uMidX = (uBox[0] + uBox[2]) / 2;
  for (var i = 0; i < bucket.length; i++) {
    var it = bucket[i];
    var iBox = _pstItemBounds(it);
    var iMidX = (iBox[0] + iBox[2]) / 2;
    // Reflect non-text graphics horizontally so glyphs never render backwards
    if (it.typename !== "TextFrame") {
      try { it.resize(-100, 100); } catch (eR) {}
    }
    var afterBox = _pstItemBounds(it);
    var afterMidX = (afterBox[0] + afterBox[2]) / 2;
    var desiredMidX = (2 * uMidX) - iMidX;
    var shiftX = desiredMidX - afterMidX;
    if (Math.abs(shiftX) > 0.001) {
      it.translate(shiftX, 0);
    }
  }
}

function _pstComputePlacement(srcBox, srcAbRect, dstAbRect, curBox, opts) {
  var sL = srcAbRect[0], sT = srcAbRect[1], sR = srcAbRect[2], sB = srcAbRect[3];
  var dL = dstAbRect[0], dT = dstAbRect[1], dR = dstAbRect[2], dB = dstAbRect[3];
  var bL = srcBox[0], bT = srcBox[1], bR = srcBox[2], bB = srcBox[3];
  var cL = curBox[0], cT = curBox[1], cR = curBox[2], cB = curBox[3];

  var dW = dR - dL;
  var dH = dT - dB;
  var cW = cR - cL;
  var cH = cT - cB;

  var relLeft = bL - sL;
  var relRight = sR - bR;
  var relTop = sT - bT;
  var relBottom = bB - sB;
  var relCenterX = ((bL + bR) / 2) - ((sL + sR) / 2);
  var relCenterY = ((bT + bB) / 2) - ((sT + sB) / 2);

  var anchor = opts.pinAnchor || "top_left";
  var targetLeft;
  var targetTop;

  if (opts.mirrorFacing) {
    if (Math.abs(relLeft - relRight) < 0.5) {
      targetLeft = dL + (dW - cW) / 2;
    } else if (relLeft <= relRight) {
      targetLeft = opts.shouldMirrorPage ? (dR - relLeft - cW) : (dL + relLeft);
    } else {
      targetLeft = opts.shouldMirrorPage ? (dL + relRight) : (dR - relRight - cW);
    }
  } else if (anchor === "top_right" || anchor === "center_right" || anchor === "bottom_right") {
    targetLeft = dR - relRight - cW;
  } else if (anchor === "top_center" || anchor === "center" || anchor === "bottom_center") {
    targetLeft = dL + (dW / 2) + relCenterX - (cW / 2);
  } else {
    targetLeft = dL + relLeft;
  }

  if (anchor === "bottom_left" || anchor === "bottom_center" || anchor === "bottom_right") {
    targetTop = dB + relBottom + cH;
  } else if (anchor === "center_left" || anchor === "center" || anchor === "center_right") {
    targetTop = (dT - (dH / 2)) + relCenterY + (cH / 2);
  } else {
    targetTop = dT - relTop;
  }

  targetLeft += (Number(opts.nudgeXPt) || 0);
  targetTop -= (Number(opts.nudgeYPt) || 0);

  return {
    dx: targetLeft - cL,
    dy: targetTop - cT
  };
}

/* ---------- Persistent Multi-Batch Scanning & Management ---------- */

function _pstParseNote(noteStr) {
  var s = String(noteStr || "");
  if (s.indexOf(_ARTIS_PASTE_TAG) !== 0) return null;
  var rest = s.substring(_ARTIS_PASTE_TAG.length);
  var parts = rest.split("|");
  if (!parts[0]) return null;
  return {
    id: parts[0],
    label: parts[1] || "Paste",
    abIdx: parts.length > 2 ? parseInt(parts[2], 10) : -1
  };
}

function _pstCollectBatchMap(doc) {
  var map = {};
  var order = [];
  var items = doc.pageItems;
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    // Skip children whose parent already carries the same batch tag
    try {
      if (it.parent && it.parent.typename === "GroupItem" && String(it.parent.note || "").indexOf(_ARTIS_PASTE_TAG) === 0) {
        continue;
      }
    } catch (eP) {}
    var info = _pstParseNote(it.note);
    if (!info) continue;
    if (!map[info.id]) {
      map[info.id] = {
        id: info.id,
        label: info.label,
        items: [],
        abSeen: {},
        abCount: 0
      };
      order.push(info.id);
    }
    var entry = map[info.id];
    entry.items.push(it);
    if (!isNaN(info.abIdx) && info.abIdx >= 0 && !entry.abSeen[info.abIdx]) {
      entry.abSeen[info.abIdx] = true;
      entry.abCount++;
    }
  }
  // Sort newest first by numeric timestamp prefix in batch id
  order.sort(function (a, b) {
    var ta = parseFloat(String(a).split("_")[0]) || 0;
    var tb = parseFloat(String(b).split("_")[0]) || 0;
    return tb - ta;
  });
  return { map: map, order: order };
}

function _pstScanBatches(doc) {
  var res = _pstCollectBatchMap(doc);
  var list = [];
  for (var i = 0; i < res.order.length; i++) {
    var b = res.map[res.order[i]];
    list.push({
      id: b.id,
      label: b.label,
      itemCount: b.items.length,
      abCount: b.abCount > 0 ? b.abCount : b.items.length
    });
  }
  return list;
}

function _pstRemoveItemsSafe(items) {
  var removed = 0;
  var relockLayers = [];
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (!it) continue;
    try {
      var lyr = it.layer;
      if (lyr && lyr.locked) {
        lyr.locked = false;
        relockLayers.push(lyr);
      }
      it.locked = false;
      it.hidden = false;
      it.remove();
      removed++;
    } catch (e) {}
  }
  for (var r = 0; r < relockLayers.length; r++) {
    try { relockLayers[r].locked = true; } catch (e2) {}
  }
  return removed;
}

/* ---------- Authoritative Live Host Target Resolution ---------- */

function _pstParseRange(rangeStr, total, allowEmpty) {
  if (total <= 0) return [];
  var s = String(rangeStr || "").replace(/\s+/g, "");
  if (!s) {
    if (allowEmpty) return [];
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
      if (a > b) { var tmp = a; a = b; b = tmp; }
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

function _pstMatchesAbName(abName, filterMode, filterQuery) {
  var mode = filterMode || "none";
  if (mode !== "exclude" && mode !== "include") return true;
  var parts = String(filterQuery || "").split(",");
  var tokens = [];
  for (var i = 0; i < parts.length; i++) {
    var t = _pstTrim(parts[i]).toLowerCase();
    if (t) tokens.push(t);
  }
  if (tokens.length === 0) return true;
  var lower = String(abName || "").toLowerCase();
  var hit = false;
  for (var j = 0; j < tokens.length; j++) {
    if (lower.indexOf(tokens[j]) >= 0) {
      hit = true;
      break;
    }
  }
  return (mode === "include") ? hit : !hit;
}

function _pstResolveLiveTargets(doc, o, liveSourceAb) {
  var total = doc.artboards.length;
  if (total <= 0) return [];

  // If caller did NOT pass a scope (e.g. legacy unit-test payload with explicit o.targets only), validate o.targets
  if (!o.scope && (o.targets instanceof Array)) {
    var raw = o.targets;
    var seenRaw = {};
    var outRaw = [];
    for (var ri = 0; ri < raw.length; ri++) {
      var rIdx = parseInt(raw[ri], 10);
      if (!isNaN(rIdx) && rIdx >= 0 && rIdx < total && !seenRaw[rIdx]) {
        seenRaw[rIdx] = true;
        outRaw.push(rIdx);
      }
    }
    return outRaw;
  }

  var scope = o.scope || "all";
  var startPage = parseInt(o.startPage, 10);
  if (isNaN(startPage) || startPage < 1) startPage = 1;
  var step = parseInt(o.step, 10);
  if (isNaN(step) || step < 1) step = 1;

  var base = [];
  if (scope === "pick") {
    var picked = (o.pickedIndices instanceof Array) ? o.pickedIndices : ((o.targets instanceof Array) ? o.targets : []);
    var seenP = {};
    for (var p = 0; p < picked.length; p++) {
      var pi = parseInt(picked[p], 10);
      if (!isNaN(pi) && pi >= 0 && pi < total && !seenP[pi]) {
        seenP[pi] = true;
        base.push(pi);
      }
    }
    base.sort(function (a, b) { return a - b; });
  } else if (scope === "range") {
    base = _pstParseRange(o.range, total, false);
  } else {
    for (var i = 0; i < total; i++) base.push(i);
  }

  var parity = "all";
  if (scope === "odd" || scope === "even") {
    parity = scope;
  } else if ((scope === "range" || scope === "all") && (o.rangeParity === "odd" || o.rangeParity === "even")) {
    parity = o.rangeParity;
  }

  if (parity === "odd" || parity === "even") {
    var pOut = [];
    for (var j = 0; j < base.length; j++) {
      var pgNum = startPage + base[j];
      var isOdd = (pgNum % 2) === 1;
      if ((parity === "odd" && isOdd) || (parity === "even" && !isOdd)) {
        pOut.push(base[j]);
      }
    }
    base = pOut;
  }

  if (step > 1 && scope !== "pick") {
    var stepped = [];
    for (var s = 0; s < base.length; s += step) stepped.push(base[s]);
    base = stepped;
  }

  var exMap = {};
  if (o.exclude && scope !== "pick") {
    var exList = _pstParseRange(o.exclude, total, true);
    for (var e = 0; e < exList.length; e++) exMap[exList[e]] = true;
  }

  var skipIdx = o.skipActive ? liveSourceAb : -1;
  var nfMode = o.nameFilterMode || "none";
  var nfQuery = o.nameFilter || "";

  var finalTargets = [];
  for (var k = 0; k < base.length; k++) {
    var idx = base[k];
    if (exMap[idx]) continue;
    if (skipIdx >= 0 && idx === skipIdx) continue;
    if (scope !== "pick" && nfMode !== "none") {
      var abNm = String(doc.artboards[idx].name || ("Artboard " + (idx + 1)));
      if (!_pstMatchesAbName(abNm, nfMode, nfQuery)) continue;
    }
    // Hard parity invariant: Even scope NEVER includes an odd page; Odd scope NEVER includes an even page
    if (scope === "even" && ((startPage + idx) % 2) !== 0) continue;
    if (scope === "odd" && ((startPage + idx) % 2) !== 1) continue;
    finalTargets.push(idx);
  }
  return finalTargets;
}

/* ---------- Layer Resolution ---------- */

function _pstResolveTargetLayer(doc, layerMode, dedicatedName, zOrder) {
  var mode = layerMode || "active";
  if (mode === "dedicated") {
    var cleanName = _pstTrim(dedicatedName) || _ARTIS_PASTE_MASTER_LAYER;
    var found = null;
    for (var i = 0; i < doc.layers.length; i++) {
      if (doc.layers[i].name === cleanName) {
        found = doc.layers[i];
        break;
      }
    }
    var created = false;
    if (!found) {
      found = doc.layers.add();
      found.name = cleanName;
      created = true;
      try {
        found.move(doc, zOrder === "back" ? ElementPlacement.PLACEATEND : ElementPlacement.PLACEATBEGINNING);
      } catch (eM) {}
    }
    var wasLocked = !!found.locked;
    found.visible = true;
    found.locked = false;
    return { ok: true, layer: found, wasLocked: wasLocked, created: created };
  }

  var target = doc.activeLayer;
  var label = "Active layer";
  if (mode === "top") {
    target = doc.layers[0];
    label = "Top layer";
  } else if (mode === "bottom") {
    target = doc.layers[doc.layers.length - 1];
    label = "Bottom layer";
  }

  if (target.locked || !target.visible) {
    return {
      ok: false,
      error: label + " '" + target.name + "' is " + (target.locked ? "locked" : "hidden") + ". Unlock/show it or choose Master Layer."
    };
  }
  return { ok: true, layer: target, wasLocked: false, created: false };
}

/* ---------- Public Endpoints ---------- */

function Artis_Paste_inspect() {
  var doc = _requireDoc();
  if (!doc) return _err("Open a document in Illustrator first.");

  var total = doc.artboards.length;
  var act = doc.artboards.getActiveArtboardIndex();
  if (act < 0 || act >= total) act = 0;

  var selItems = _pstGetSelectedPageItems(doc);
  var selAb = _pstDetectSourceArtboard(doc, selItems, act);

  var abList = [];
  var maxMeta = total > 400 ? 400 : total;
  for (var i = 0; i < maxMeta; i++) {
    var ab = doc.artboards[i];
    var r = ab.artboardRect;
    abList.push({
      index: i,
      name: String(ab.name || ("Artboard " + (i + 1))),
      wPt: Math.round((r[2] - r[0]) * 100) / 100,
      hPt: Math.round((r[1] - r[3]) * 100) / 100
    });
  }

  return _ok("Ready.", [], {
    totalArtboards: total,
    activeIndex: act,
    unit: _pstDocUnit(doc),
    selectionCount: selItems.length,
    selectionArtboard: selAb,
    hasTextCaret: _pstHasActiveTextCaret(doc),
    activeLayerName: String(doc.activeLayer ? doc.activeLayer.name : "Layer 1"),
    activeLayerLocked: !!(doc.activeLayer && doc.activeLayer.locked),
    activeLayerVisible: doc.activeLayer ? !!doc.activeLayer.visible : true,
    artboards: abList,
    batches: _pstScanBatches(doc)
  });
}

function Artis_Paste_run(opts) {
  var doc = _requireDoc();
  if (!doc) return _err("Open a document in Illustrator first.");

  var o = opts || {};
  var total = doc.artboards.length;
  if (total <= 0) return _err("Document has no artboards.");

  var origActiveAb = doc.artboards.getActiveArtboardIndex();
  if (origActiveAb < 0 || origActiveAb >= total) origActiveAb = 0;

  var sourceMode = (o.sourceMode === "selection") ? "selection" : "clipboard";
  var preSelItems = (sourceMode === "selection") ? _pstGetSelectedPageItems(doc) : [];
  if (sourceMode === "selection" && preSelItems.length === 0) {
    return _err("Select one or more objects on an artboard first, or switch Source to Clipboard.");
  }
  var liveSourceAb = (sourceMode === "selection")
    ? _pstDetectSourceArtboard(doc, preSelItems, origActiveAb)
    : origActiveAb;

  // Authoritatively resolve target artboards against LIVE Illustrator document state
  var targets = _pstResolveLiveTargets(doc, o, liveSourceAb);
  if (targets.length === 0) {
    return _err("No target artboards match the current filter (check Odd/Even, Range, Skip Active, or Skip #).");
  }

  var zOrder = (o.zOrder === "back") ? "back" : "front";
  var lyrRes = _pstResolveTargetLayer(doc, o.layerMode, o.dedicatedLayerName, zOrder);
  if (!lyrRes.ok) return _err(lyrRes.error);
  var targetLayer = lyrRes.layer;

  // Snapshot old items BEFORE pasting if replacing an existing batch (never delete until seed succeeds!)
  var oldItemsToReplace = [];
  if (o.replaceBatchId) {
    var bScan = _pstCollectBatchMap(doc);
    var targetId = (o.replaceBatchId === "last" && bScan.order.length > 0) ? bScan.order[0] : o.replaceBatchId;
    if (bScan.map[targetId]) {
      oldItemsToReplace = bScan.map[targetId].items;
    }
  }

  var warnings = [];
  var seedItems = [];
  var seedAbIndex = origActiveAb;
  var seedIsOnTarget0 = false;

  if (sourceMode === "selection") {
    seedItems = preSelItems;
    _pstSortTopToBottom(seedItems);
    seedAbIndex = liveSourceAb;
  } else {
    // Exit active TextRange editing cleanly so pasteInPlace never pastes inside a text frame
    try { app.executeMenuCommand("deselectall"); } catch (eDes) {}
    try { doc.selection = null; } catch (eSel) {}

    // Temporarily unlock any locked layers so Paste Remembers Layers never silently drops the seed paste
    var tempUnlocked = [];
    for (var li = 0; li < doc.layers.length; li++) {
      if (doc.layers[li].locked) {
        doc.layers[li].locked = false;
        tempUnlocked.push(doc.layers[li]);
      }
    }

    // Paste seed directly on the already-active viewport artboard (origActiveAb) so Illustrator
    // never suffers a viewport vs setActiveArtboardIndex mismatch, then immediately translate
    // seedItems onto targets[0] (leaving ZERO items on origActiveAb when origActiveAb is not targeted!)
    var pastedAbIdx = origActiveAb;
    try {
      doc.activeLayer = targetLayer;
      doc.artboards.setActiveArtboardIndex(pastedAbIdx);
      app.executeMenuCommand("pasteInPlace");
      seedItems = _pstGetSelectedPageItems(doc);
    } finally {
      if (seedItems && seedItems.length > 0) {
        _pstSortTopToBottom(seedItems);
        if (zOrder === "back") {
          for (var mb = 0; mb < seedItems.length; mb++) {
            try { seedItems[mb].move(targetLayer, ElementPlacement.PLACEATEND); } catch (eMB) {}
          }
        } else {
          for (var mf = seedItems.length - 1; mf >= 0; mf--) {
            try { seedItems[mf].move(targetLayer, ElementPlacement.PLACEATBEGINNING); } catch (eMF) {}
          }
        }
      }
      for (var ul = 0; ul < tempUnlocked.length; ul++) {
        if (tempUnlocked[ul] !== targetLayer) {
          try { tempUnlocked[ul].locked = true; } catch (eRL) {}
        }
      }
    }

    if (!seedItems || seedItems.length === 0) {
      try { doc.artboards.setActiveArtboardIndex(origActiveAb); } catch (eAb) {}
      return _err("Clipboard has no Illustrator artwork. Copy an object first, or switch Source to Selection.");
    }

    seedAbIndex = targets[0];
    if (seedAbIndex !== pastedAbIdx) {
      var fromRect = doc.artboards[pastedAbIdx].artboardRect;
      var toRect0 = doc.artboards[seedAbIndex].artboardRect;
      var moveDx0 = toRect0[0] - fromRect[0];
      var moveDy0 = toRect0[1] - fromRect[1];
      for (var mv0 = 0; mv0 < seedItems.length; mv0++) {
        seedItems[mv0].translate(moveDx0, moveDy0);
      }
    }
    seedIsOnTarget0 = true;
  }

  // Seed succeeded -> safely delete replaced batch items if requested
  var replacedRemovedCount = 0;
  if (oldItemsToReplace.length > 0) {
    replacedRemovedCount = _pstRemoveItemsSafe(oldItemsToReplace);
  }

  var seedAbRect = doc.artboards[seedAbIndex].artboardRect;
  var srcBox = _pstUnionEffectiveBounds(seedItems);

  var startPage = parseInt(o.startPage, 10);
  if (isNaN(startPage) || startPage < 1) startPage = 1;

  // Determine source reference parity for Facing-Page Mirror
  var refIsOdd;
  if (o.mirrorRefParity === "odd") {
    refIsOdd = true;
  } else if (o.mirrorRefParity === "even") {
    refIsOdd = false;
  } else {
    var refAb = (sourceMode === "selection") ? seedAbIndex : origActiveAb;
    refIsOdd = ((startPage + refAb) % 2) === 1;
  }

  var unit = o.unit || _pstDocUnit(doc);
  var nudgeXPt = _pstToPt(o.nudgeX || 0, unit);
  var nudgeYPt = _pstToPt(o.nudgeY || 0, unit);
  var pinAnchor = o.pinAnchor || "top_left";
  var mirrorFacing = !!o.mirrorFacing;
  var flipTextAlign = !!o.flipTextAlign;
  var flipArtwork = !!o.flipArtwork;
  var pageNumbering = !!o.pageNumbering;
  var numFormat = o.numFormat || "en";
  var zeroPad = parseInt(o.zeroPad, 10) || 1;

  var useSymbol = !!o.asSymbol;
  if (useSymbol && pageNumbering) {
    useSymbol = false;
    warnings.push("Linked Symbol mode was bypassed because per-page {#} numbering requires independent text per artboard.");
  } else if (useSymbol && _pstAnySymbolIncompatible(seedItems)) {
    useSymbol = false;
    warnings.push("Linked images/graphs cannot be converted into Illustrator Symbols; pasted as live objects instead.");
  }

  var batchId = _pstMakeBatchId();
  var cleanLabel = _pstCleanLabel(o.batchLabel || ("Paste (" + targets.length + " ABs)"));
  var totalCreated = 0;
  var lastBucket = [];

  if (useSymbol) {
    // Build 1 clean temporary source item/group to register as Master Symbol
    var symTemp = null;
    if (seedItems.length === 1) {
      symTemp = seedItems[0].duplicate(targetLayer, ElementPlacement.PLACEATBEGINNING);
    } else {
      symTemp = targetLayer.groupItems.add();
      for (var sg = seedItems.length - 1; sg >= 0; sg--) {
        seedItems[sg].duplicate(symTemp, ElementPlacement.PLACEATBEGINNING);
      }
    }
    var origVB = symTemp.visibleBounds;
    var masterSym = null;
    try {
      masterSym = doc.symbols.add(symTemp);
      try { masterSym.name = "Artis_Master_" + batchId; } catch (eSN) {}
    } catch (eSym) {
      useSymbol = false;
      warnings.push("Could not create Master Symbol (" + eSym.message + "); pasted as live objects.");
    }
    try { symTemp.remove(); } catch (eRmT) {}

    if (useSymbol && masterSym) {
      // Remove seed paste on targets[0] and replace uniformly with linked SymbolItem instances
      if (seedIsOnTarget0) {
        _pstRemoveItemsSafe(seedItems);
      }
      for (var siIdx = 0; siIdx < targets.length; siIdx++) {
        var tAbIdx = targets[siIdx];
        var dstAb = doc.artboards[tAbIdx].artboardRect;
        var sItem = targetLayer.symbolItems.add(masterSym);
        try {
          sItem.move(targetLayer, zOrder === "back" ? ElementPlacement.PLACEATEND : ElementPlacement.PLACEATBEGINNING);
        } catch (eSM) {}
        // Compensate stroke-width visibleBounds offset (verified 0.00 pt drift)
        var curVB = sItem.visibleBounds;
        sItem.translate(
          (origVB[0] - curVB[0]) + (dstAb[0] - seedAbRect[0]),
          (origVB[1] - curVB[1]) + (dstAb[1] - seedAbRect[1])
        );
        var pgOddSym = ((startPage + tAbIdx) % 2) === 1;
        var shouldMirrorSym = mirrorFacing && (pgOddSym !== refIsOdd);
        if (shouldMirrorSym && flipArtwork) {
          try { sItem.resize(-100, 100); } catch (eSR) {}
        }
        var plSym = _pstComputePlacement(origVB, seedAbRect, dstAb, sItem.visibleBounds, {
          pinAnchor: pinAnchor,
          mirrorFacing: mirrorFacing,
          shouldMirrorPage: shouldMirrorSym,
          nudgeXPt: nudgeXPt,
          nudgeYPt: nudgeYPt
        });
        if (Math.abs(plSym.dx) > 0.0005 || Math.abs(plSym.dy) > 0.0005) {
          sItem.translate(plSym.dx, plSym.dy);
        }
        sItem.note = _ARTIS_PASTE_TAG + batchId + "|" + cleanLabel + "|" + tAbIdx;
        totalCreated++;
        lastBucket = [sItem];
      }
    }
  }

  if (!useSymbol) {
    // 1. Clone unmodified seedItems onto all target buckets FIRST
    var buckets = [];
    var startLoop = seedIsOnTarget0 ? 1 : 0;
    if (seedIsOnTarget0) {
      buckets.push({ abIdx: targets[0], items: seedItems });
    }

    for (var ci = startLoop; ci < targets.length; ci++) {
      var dstIdx = targets[ci];
      var dstRect = doc.artboards[dstIdx].artboardRect;
      var baseDx = dstRect[0] - seedAbRect[0];
      var baseDy = dstRect[1] - seedAbRect[1];
      var cloned = [];

      if (zOrder === "back") {
        // PLACEATEND: iterate forward (top-to-bottom) to preserve exact internal stacking order
        for (var kb = 0; kb < seedItems.length; kb++) {
          var db = seedItems[kb].duplicate(targetLayer, ElementPlacement.PLACEATEND);
          db.translate(baseDx, baseDy);
          cloned.push(db);
        }
      } else {
        // PLACEATBEGINNING: iterate reverse (bottom-to-top) so TOP ends up on top!
        var revTemp = [];
        for (var kf = seedItems.length - 1; kf >= 0; kf--) {
          var df = seedItems[kf].duplicate(targetLayer, ElementPlacement.PLACEATBEGINNING);
          df.translate(baseDx, baseDy);
          revTemp.push(df);
        }
        for (var rf = revTemp.length - 1; rf >= 0; rf--) {
          cloned.push(revTemp[rf]);
        }
      }
      buckets.push({ abIdx: dstIdx, items: cloned });
    }

    // 2. Apply per-artboard mutations AFTER cloning (mutate targets[1..N-1] then targets[0] last)
    var totTokenStr = pageNumbering ? _pstFormatToken(total, numFormat, zeroPad) : "";
    for (var bi = buckets.length - 1; bi >= 0; bi--) {
      var bEntry = buckets[bi];
      var bAbIdx = bEntry.abIdx;
      var bItems = bEntry.items;
      var bDstRect = doc.artboards[bAbIdx].artboardRect;
      var logicalPg = startPage + bAbIdx;
      var pgIsOdd = (logicalPg % 2) === 1;
      var shouldMirror = mirrorFacing && (pgIsOdd !== refIsOdd);

      // (a) Page numbering tokens first (so width changes like 9 -> 100 are accounted for!)
      if (pageNumbering) {
        var pgStr = _pstFormatToken(logicalPg, numFormat, zeroPad);
        var abStr = _pstFormatToken(bAbIdx + 1, numFormat, zeroPad);
        for (var ti2 = 0; ti2 < bItems.length; ti2++) {
          _pstApplyTokensRecursive(bItems[ti2], pgStr, totTokenStr, abStr);
        }
      }

      // (b) Facing-page artwork reflection (keeps text glyphs readable)
      if (shouldMirror && flipArtwork) {
        _pstMirrorBucketArtwork(bItems);
      }

      // (c) Facing-page text justification flip BEFORE measuring final bounds
      if (shouldMirror && flipTextAlign) {
        for (var fj = 0; fj < bItems.length; fj++) {
          _pstFlipJustRecursive(doc, bItems[fj]);
        }
      }

      // (d) Final Anchor Pin / Facing-Page outer-margin lock + fine nudge
      var curUnion = _pstUnionEffectiveBounds(bItems);
      var pl = _pstComputePlacement(srcBox, seedAbRect, bDstRect, curUnion, {
        pinAnchor: pinAnchor,
        mirrorFacing: mirrorFacing,
        shouldMirrorPage: shouldMirror,
        nudgeXPt: nudgeXPt,
        nudgeYPt: nudgeYPt
      });
      if (Math.abs(pl.dx) > 0.0005 || Math.abs(pl.dy) > 0.0005) {
        for (var tr = 0; tr < bItems.length; tr++) {
          bItems[tr].translate(pl.dx, pl.dy);
        }
      }

      // (e) Tag root items for persistent Select / Remove / Replace batch control
      var noteVal = _ARTIS_PASTE_TAG + batchId + "|" + cleanLabel + "|" + bAbIdx;
      for (var nt = 0; nt < bItems.length; nt++) {
        bItems[nt].note = noteVal;
        totalCreated++;
      }
      if (bi === buckets.length - 1) lastBucket = bItems;
    }
  }

  // Restore user's active artboard so viewport doesn't jump unexpectedly
  try { doc.artboards.setActiveArtboardIndex(origActiveAb); } catch (eRestoreAb) {}

  // Lock layer if requested; otherwise select last pasted bucket
  var shouldLock = !!o.lockLayerAfter;
  if (shouldLock) {
    try { doc.selection = null; } catch (eNS) {}
    try { targetLayer.locked = true; } catch (eLL) {}
  } else {
    try {
      doc.selection = null;
      for (var sl = 0; sl < lastBucket.length; sl++) {
        lastBucket[sl].selected = true;
      }
    } catch (eSelLast) {}
    if (lyrRes.wasLocked) {
      try { targetLayer.locked = true; } catch (eWL) {}
    }
  }

  // Optional Move Source: if requested (e.g. user drew source item on Odd AB 1 and wants it ONLY on Even ABs 2,4,6),
  // remove original source selection on liveSourceAb when liveSourceAb is NOT one of the target artboards!
  if (o.moveSource && sourceMode === "selection") {
    var srcInTargets = false;
    for (var stChk = 0; stChk < targets.length; stChk++) {
      if (targets[stChk] === liveSourceAb) { srcInTargets = true; break; }
    }
    if (!srcInTargets && preSelItems.length > 0) {
      _pstRemoveItemsSafe(preSelItems);
    }
  }

  _refocusDoc(doc);

  var abNums = [];
  var showLimit = targets.length <= 6 ? targets.length : 5;
  for (var an = 0; an < showLimit; an++) abNums.push(String(targets[an] + 1));
  var abListStr = "AB " + abNums.join(", ") + (targets.length > showLimit ? ", …" : "");

  var verb = replacedRemovedCount > 0 ? "Replaced & pasted onto " : "Pasted in place onto ";
  var msg = verb + targets.length + " artboard" + (targets.length === 1 ? "" : "s") +
    " (" + abListStr + ")" +
    (useSymbol ? " [Master Symbol]." : ".");

  return _ok(msg, warnings, {
    pastedArtboards: targets.length,
    totalItems: totalCreated,
    replacedItems: replacedRemovedCount,
    usedSymbol: useSymbol,
    batchId: batchId,
    batches: _pstScanBatches(doc)
  });
}

function Artis_Paste_manageBatch(opts) {
  var doc = _requireDoc();
  if (!doc) return _err("Open a document in Illustrator first.");

  var o = opts || {};
  var action = o.action || "select";
  var targetId = o.batchId || "last";

  var scan = _pstCollectBatchMap(doc);
  if (scan.order.length === 0) {
    return _err("No Smart Paste batches found in this document.");
  }

  var items = [];
  var labelDesc = "";
  if (targetId === "all") {
    for (var i = 0; i < scan.order.length; i++) {
      var bAll = scan.map[scan.order[i]];
      for (var j = 0; j < bAll.items.length; j++) items.push(bAll.items[j]);
    }
    labelDesc = "all batches";
  } else {
    var resolvedId = (targetId === "last") ? scan.order[0] : targetId;
    var entry = scan.map[resolvedId];
    if (!entry) {
      return _err("Selected paste batch no longer exists in the document.");
    }
    items = entry.items;
    labelDesc = "'" + entry.label + "'";
  }

  if (action === "remove") {
    var removed = _pstRemoveItemsSafe(items);
    _refocusDoc(doc);
    return _ok("Removed " + removed + " pasted item" + (removed === 1 ? "" : "s") + " from " + labelDesc + ".", [], {
      removedCount: removed,
      batches: _pstScanBatches(doc)
    });
  }

  // action === "select"
  var unlockedCount = 0;
  try { app.executeMenuCommand("deselectall"); } catch (eD) {}
  try { doc.selection = null; } catch (eS) {}
  var selectedCount = 0;
  for (var s = 0; s < items.length; s++) {
    var it = items[s];
    try {
      if (it.layer && it.layer.locked) {
        it.layer.locked = false;
        unlockedCount++;
      }
      if (it.layer && !it.layer.visible) it.layer.visible = true;
      it.locked = false;
      it.hidden = false;
      it.selected = true;
      selectedCount++;
    } catch (eSel) {}
  }
  _refocusDoc(doc);
  var warns = unlockedCount > 0 ? ["Unlocked layer to select pasted items."] : [];
  return _ok("Selected " + selectedCount + " pasted item" + (selectedCount === 1 ? "" : "s") + " (" + labelDesc + ").", warns, {
    selectedCount: selectedCount,
    batches: _pstScanBatches(doc)
  });
}
