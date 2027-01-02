/* ============================================================================
 * ARTIS — SMART PASTE TO ARTBOARDS MATH ENGINE (Pure JS, Zero DOM Dependencies)
 * Dual-export safe for Node.js tests AND Adobe CEP (--enable-nodejs --mixed-context).
 *
 * Handles:
 *   - 1-based range parsing ("2-10, 15, 20-", "-8", reversed ranges)
 *   - Odd / Even / Range / Manual Pick / Step N / Exclude / Artboard Name filters
 *   - Logical page numbering (custom Start #, English, Bangla, Arabic, Roman, 0-pad)
 *   - 9-point mixed-size artboard anchor pinning + Facing-Page outer-margin mirror
 *   - Fine X / Y nudge offsets in document ruler units
 * ========================================================================== */
(function (root) {
  "use strict";

  var PT_PER_MM = 72 / 25.4;
  var PT_PER_CM = 72 / 2.54;
  var PT_PER_IN = 72;

  var BANGLA_DIGITS = ["\u09E6", "\u09E7", "\u09E8", "\u09E9", "\u09EA", "\u09EB", "\u09EC", "\u09ED", "\u09EE", "\u09EF"];
  var ARABIC_DIGITS = ["\u0660", "\u0661", "\u0662", "\u0663", "\u0664", "\u0665", "\u0666", "\u0667", "\u0668", "\u0669"];

  function toPt(val, unit) {
    var n = Number(val);
    if (!isFinite(n) || isNaN(n)) return 0;
    if (unit === "mm") return n * PT_PER_MM;
    if (unit === "cm") return n * PT_PER_CM;
    if (unit === "in") return n * PT_PER_IN;
    return n; // pt or px
  }

  function fromPt(pt, unit) {
    var n = Number(pt);
    if (!isFinite(n) || isNaN(n)) return 0;
    var out = n;
    if (unit === "mm") out = n / PT_PER_MM;
    else if (unit === "cm") out = n / PT_PER_CM;
    else if (unit === "in") out = n / PT_PER_IN;
    return Math.round(out * 1000) / 1000;
  }

  function round3(n) {
    return Math.round(n * 1000) / 1000;
  }

  /**
   * Parse 1-based page range string into sorted unique 0-based artboard indices.
   * When allowEmpty === true (used for Exclude), empty string returns [].
   * Otherwise empty string returns all artboards [0..total-1].
   */
  function parsePageRange(rangeStr, totalArtboards, allowEmpty) {
    var total = Math.max(0, parseInt(totalArtboards, 10) || 0);
    if (total === 0) return [];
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
        var aStr = tok.slice(0, dash);
        var bStr = tok.slice(dash + 1);
        var a = aStr ? parseInt(aStr, 10) : 1;
        var b = bStr ? parseInt(bStr, 10) : total;
        if (isNaN(a) || isNaN(b)) continue;
        if (a > b) { var tmp = a; a = b; b = tmp; }
        a = Math.max(1, a);
        b = Math.min(total, b);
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

  /**
   * Check whether an artboard name passes include/exclude comma-separated filter.
   * filterMode: "none" | "exclude" | "include"
   */
  function matchesArtboardName(abName, filterMode, filterQuery) {
    var mode = filterMode || "none";
    if (mode !== "exclude" && mode !== "include") return true;
    var raw = String(filterQuery || "");
    var parts = raw.split(",");
    var tokens = [];
    for (var i = 0; i < parts.length; i++) {
      var t = parts[i].replace(/^\s+|\s+$/g, "").toLowerCase();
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

  /**
   * Resolve targeted 0-based artboard indices.
   * scope: "all" | "odd" | "even" | "range" | "pick"
   */
  function resolveTargetIndices(opts, totalArtboards, activeIndex, artboardsMeta) {
    var total = Math.max(0, parseInt(totalArtboards, 10) || 0);
    if (total === 0) return [];
    var o = opts || {};
    var scope = o.scope || "all";
    var act = Math.max(0, Math.min(total - 1, parseInt(activeIndex, 10) || 0));
    var startPage = Math.max(1, parseInt(o.startPage, 10) || 1);
    var step = Math.max(1, parseInt(o.step, 10) || 1);

    // 1. Base candidate list
    var base = [];
    if (scope === "pick") {
      var picked = Array.isArray(o.pickedIndices) ? o.pickedIndices : [];
      var seenPick = {};
      for (var p = 0; p < picked.length; p++) {
        var pi = parseInt(picked[p], 10);
        if (!isNaN(pi) && pi >= 0 && pi < total && !seenPick[pi]) {
          seenPick[pi] = true;
          base.push(pi);
        }
      }
      base.sort(function (a, b) { return a - b; });
    } else if (scope === "range") {
      base = parsePageRange(o.range, total, false);
    } else {
      for (var i = 0; i < total; i++) base.push(i);
    }

    // 2. Parity filter (top-level odd/even OR rangeParity inside range/all)
    var parity = "all";
    if (scope === "odd" || scope === "even") {
      parity = scope;
    } else if ((scope === "range" || scope === "all") && (o.rangeParity === "odd" || o.rangeParity === "even")) {
      parity = o.rangeParity;
    }
    if (parity === "odd" || parity === "even") {
      var parityOut = [];
      for (var j = 0; j < base.length; j++) {
        var pgNum = startPage + base[j];
        var isOdd = (pgNum % 2) === 1;
        if ((parity === "odd" && isOdd) || (parity === "even" && !isOdd)) {
          parityOut.push(base[j]);
        }
      }
      base = parityOut;
    }

    // 3. Step filter (Every Nth candidate)
    if (step > 1 && scope !== "pick") {
      var stepped = [];
      for (var s = 0; s < base.length; s += step) {
        stepped.push(base[s]);
      }
      base = stepped;
    }

    // 4. Exclude list (1-based page/artboard numbers, e.g. "1, 2, 16")
    var exMap = {};
    if (o.exclude && scope !== "pick") {
      var exList = parsePageRange(o.exclude, total, true);
      for (var e = 0; e < exList.length; e++) exMap[exList[e]] = true;
    }

    // 5. Source / Active artboard skip
    var skipIdx = -1;
    if (o.skipActive) {
      var explicitSrc = (o.sourceIndex !== undefined && o.sourceIndex !== null) ? parseInt(o.sourceIndex, 10) : NaN;
      skipIdx = (!isNaN(explicitSrc) && explicitSrc >= 0 && explicitSrc < total) ? explicitSrc : act;
    }

    // 6. Final filter (exclude map + skipActive + artboard name filter)
    var hasMeta = Array.isArray(artboardsMeta);
    var nfMode = o.nameFilterMode || "none";
    var nfQuery = o.nameFilter || "";
    var out = [];
    for (var k = 0; k < base.length; k++) {
      var idx = base[k];
      if (exMap[idx]) continue;
      if (skipIdx >= 0 && idx === skipIdx) continue;
      if (scope !== "pick" && hasMeta && artboardsMeta[idx] && nfMode !== "none") {
        if (!matchesArtboardName(artboardsMeta[idx].name, nfMode, nfQuery)) continue;
      }
      out.push(idx);
    }
    return out;
  }

  function toRoman(num) {
    var n = Math.max(1, Math.min(3999, Math.floor(Number(num) || 1)));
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

  function mapAsciiDigits(str, table) {
    var out = "";
    for (var i = 0; i < str.length; i++) {
      var code = str.charCodeAt(i) - 48;
      out += (code >= 0 && code <= 9) ? table[code] : str.charAt(i);
    }
    return out;
  }

  /**
   * Format a numeric page/token value in English, Bangla, Arabic, or Roman numerals.
   * format: "en" | "bn" | "ar" | "roman_lower" | "roman_upper"
   */
  function formatPageToken(num, format, zeroPadWidth) {
    var n = Math.max(0, Math.floor(Number(num) || 0));
    var fmt = format || "en";
    if (fmt === "roman_upper") return toRoman(Math.max(1, n));
    if (fmt === "roman_lower") return toRoman(Math.max(1, n)).toLowerCase();

    var pad = Math.max(1, parseInt(zeroPadWidth, 10) || 1);
    var s = String(n);
    while (s.length < pad) s = "0" + s;

    if (fmt === "bn") return mapAsciiDigits(s, BANGLA_DIGITS);
    if (fmt === "ar") return mapAsciiDigits(s, ARABIC_DIGITS);
    return s;
  }

  /**
   * Compute exact target top-left and translation delta (dx, dy) in Illustrator Y-up coordinates
   * ([left, top, right, bottom] where top > bottom).
   *
   * @param {number[]} srcBox    Effective bounds [bL, bT, bR, bB] of unmodified seed artwork on srcAbRect
   * @param {number[]} srcAbRect Source artboard rect [sL, sT, sR, sB]
   * @param {number[]} dstAbRect Destination artboard rect [dL, dT, dR, dB]
   * @param {number[]} curBox    Current effective bounds [cL, cT, cR, cB] of item on destination before final align
   * @param {object}   opts      { pinAnchor, mirrorFacing, shouldMirrorPage, nudgeXPt, nudgeYPt }
   */
  function computeTargetPlacement(srcBox, srcAbRect, dstAbRect, curBox, opts) {
    var o = opts || {};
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

    var anchor = o.pinAnchor || "top_left";
    var targetLeft;
    var targetTop;

    // Horizontal calculation: Facing-Page Mirror overrides horizontal pin when enabled
    if (o.mirrorFacing) {
      var centered = Math.abs(relLeft - relRight) < 0.5;
      if (centered) {
        targetLeft = dL + (dW - cW) / 2;
      } else if (relLeft <= relRight) {
        // Source item sits closer to left edge (distance = relLeft)
        targetLeft = o.shouldMirrorPage ? (dR - relLeft - cW) : (dL + relLeft);
      } else {
        // Source item sits closer to right edge (distance = relRight)
        targetLeft = o.shouldMirrorPage ? (dL + relRight) : (dR - relRight - cW);
      }
    } else if (anchor === "top_right" || anchor === "center_right" || anchor === "bottom_right") {
      targetLeft = dR - relRight - cW;
    } else if (anchor === "top_center" || anchor === "center" || anchor === "bottom_center") {
      targetLeft = dL + (dW / 2) + relCenterX - (cW / 2);
    } else {
      targetLeft = dL + relLeft;
    }

    // Vertical calculation (Y-up: top > bottom)
    if (anchor === "bottom_left" || anchor === "bottom_center" || anchor === "bottom_right") {
      targetTop = dB + relBottom + cH;
    } else if (anchor === "center_left" || anchor === "center" || anchor === "center_right") {
      targetTop = (dT - (dH / 2)) + relCenterY + (cH / 2);
    } else {
      targetTop = dT - relTop;
    }

    // Fine nudge (+X right, +Y down in visual page coordinates)
    var nudgeXPt = Number(o.nudgeXPt) || 0;
    var nudgeYPt = Number(o.nudgeYPt) || 0;
    targetLeft += nudgeXPt;
    targetTop -= nudgeYPt;

    return {
      targetLeft: round3(targetLeft),
      targetTop: round3(targetTop),
      dx: round3(targetLeft - cL),
      dy: round3(targetTop - cT)
    };
  }

  var api = {
    toPt: toPt,
    fromPt: fromPt,
    parsePageRange: parsePageRange,
    matchesArtboardName: matchesArtboardName,
    resolveTargetIndices: resolveTargetIndices,
    formatPageToken: formatPageToken,
    computeTargetPlacement: computeTargetPlacement
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.ArtisPasteMath = api;
  }
})(typeof window !== "undefined" ? window : (typeof global !== "undefined" ? global : this));
