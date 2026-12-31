/* ============================================================================
 * ARTIS — Tab Stops Math & Generator Engine (Pure JS, Zero DOM Dependencies)
 * Shared by client/tabs-tools.js and Node.js unit tests (tests/tabs-math.test.js)
 * ========================================================================== */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.ArtisTabsMath = api;
  }
})(typeof self !== "undefined" ? self : this, function () {
  var VALID_UNITS = { mm: 1, in: 1, cm: 1, pt: 1, px: 1 };
  var VALID_ALIGNS = { left: 1, center: 1, right: 1, decimal: 1 };

  function toPt(val, unit) {
    var n = parseFloat(val);
    if (!isFinite(n)) return 0;
    if (unit === "mm") return n * (72 / 25.4);
    if (unit === "cm") return n * (72 / 2.54);
    if (unit === "in") return n * 72;
    return n; // pt or px
  }

  function fromPt(pt, unit) {
    var n = parseFloat(pt);
    if (!isFinite(n)) return 0;
    var v = n;
    if (unit === "mm") v = n * (25.4 / 72);
    else if (unit === "cm") v = n * (2.54 / 72);
    else if (unit === "in") v = n / 72;
    return Math.round(v * 1000) / 1000;
  }

  function roundPt(pt) {
    return Math.round(pt * 1000) / 1000;
  }

  function sanitizeAlign(a) {
    var key = String(a || "left").toLowerCase();
    return VALID_ALIGNS[key] ? key : "left";
  }

  function sanitizeDecimal(ch) {
    var s = String(ch == null ? "." : ch);
    return s.length > 0 ? s.charAt(0) : ".";
  }

  function sanitizeLeader(ld) {
    if (ld == null) return "";
    return String(ld).slice(0, 8);
  }

  function normalizeStops(stops) {
    var list = [];
    if (!Array.isArray(stops)) return list;
    for (var i = 0; i < stops.length; i++) {
      var s = stops[i];
      if (!s) continue;
      var pos = parseFloat(s.posPt);
      if (!isFinite(pos) || pos <= 0.05) continue;
      list.push({
        posPt: roundPt(pos),
        align: sanitizeAlign(s.align),
        decimalChar: sanitizeDecimal(s.decimalChar),
        leader: sanitizeLeader(s.leader)
      });
    }
    list.sort(function (a, b) { return a.posPt - b.posPt; });
    var deduped = [];
    for (var j = 0; j < list.length; j++) {
      if (deduped.length > 0 && Math.abs(list[j].posPt - deduped[deduped.length - 1].posPt) < 0.25) {
        deduped[deduped.length - 1] = list[j];
      } else {
        deduped.push(list[j]);
      }
    }
    return deduped;
  }

  /**
   * Generate an array of tab stops in points.
   * cfg:
   *  - mode: "even_end" | "even_cols" | "fixed"
   *  - count: integer >= 1 (clamped 1..50)
   *  - widthPt: target frame width in pt (used by even_end & even_cols)
   *  - startPt: start offset from left edge in pt (>= 0)
   *  - endPt: right-edge inset margin in pt (>= 0)
   *  - stepPt: fixed spacing interval in pt (used by fixed)
   *  - align: "left" | "center" | "right" | "decimal"
   *  - alignPattern: "uniform" | "last_right" | "center_last_right" | "alternating_lr"
   *  - leader: leader string (e.g. "", ".", ". ", "-", "_")
   *  - leaderScope: "all" | "last"
   *  - decimalChar: single character (default ".")
   */
  function generateStops(cfg) {
    cfg = cfg || {};
    var mode = cfg.mode || "even_end";
    var count = Math.max(1, Math.min(50, parseInt(cfg.count, 10) || 1));
    var widthPt = Math.max(10, parseFloat(cfg.widthPt) || 283.465); // default 100mm
    var startPt = Math.max(0, parseFloat(cfg.startPt) || 0);
    var endPt = Math.max(0, parseFloat(cfg.endPt) || 0);
    var stepPt = Math.max(1, parseFloat(cfg.stepPt) || 36);
    var baseAlign = sanitizeAlign(cfg.align);
    var pattern = cfg.alignPattern || "uniform";
    var leader = sanitizeLeader(cfg.leader);
    var leaderScope = cfg.leaderScope || "all";
    var decimalChar = sanitizeDecimal(cfg.decimalChar);

    var positions = [];
    var rightLimit = Math.max(startPt + 1, widthPt - endPt);

    if (mode === "fixed") {
      var first = startPt > 0.05 ? startPt : stepPt;
      for (var fi = 0; fi < count; fi++) {
        positions.push(first + fi * stepPt);
      }
    } else if (mode === "even_cols") {
      // Divide usable width into (count + 1) equal columns -> count interior stops
      var spanCols = Math.max(1, rightLimit - startPt);
      var colStep = spanCols / (count + 1);
      for (var ci = 1; ci <= count; ci++) {
        positions.push(startPt + ci * colStep);
      }
    } else {
      // "even_end": distributes stops cleanly so the last stop hits rightLimit
      if (count === 1) {
        positions.push(rightLimit);
      } else if (startPt > 0.05) {
        var spanWithStart = Math.max(1, rightLimit - startPt);
        var stepWithStart = spanWithStart / (count - 1);
        for (var si = 0; si < count; si++) {
          positions.push(startPt + si * stepWithStart);
        }
      } else {
        var stepZero = rightLimit / count;
        for (var zi = 1; zi <= count; zi++) {
          positions.push(zi * stepZero);
        }
      }
    }

    var out = [];
    for (var i = 0; i < positions.length; i++) {
      var isLast = (i === positions.length - 1);
      var al = baseAlign;
      if (pattern === "last_right" && isLast) {
        al = "right";
      } else if (pattern === "center_last_right") {
        al = isLast ? "right" : "center";
      } else if (pattern === "alternating_lr") {
        al = (i % 2 === 0) ? "left" : "right";
      }
      var ld = (leaderScope === "last") ? (isLast ? leader : "") : leader;
      out.push({
        posPt: roundPt(positions[i]),
        align: al,
        decimalChar: decimalChar,
        leader: ld
      });
    }
    return normalizeStops(out);
  }

  function shiftStops(stops, deltaPt) {
    var d = parseFloat(deltaPt);
    if (!isFinite(d) || Math.abs(d) < 1e-6) return normalizeStops(stops);
    var shifted = [];
    for (var i = 0; i < stops.length; i++) {
      var s = stops[i];
      shifted.push({
        posPt: Math.max(0.5, (parseFloat(s.posPt) || 0) + d),
        align: s.align,
        decimalChar: s.decimalChar,
        leader: s.leader
      });
    }
    return normalizeStops(shifted);
  }

  function scaleStopsToWidth(stops, oldWidthPt, newWidthPt) {
    var oldW = parseFloat(oldWidthPt);
    var newW = parseFloat(newWidthPt);
    if (!isFinite(oldW) || oldW <= 0 || !isFinite(newW) || newW <= 0) {
      return normalizeStops(stops);
    }
    var ratio = newW / oldW;
    var scaled = [];
    for (var i = 0; i < stops.length; i++) {
      var s = stops[i];
      scaled.push({
        posPt: Math.max(0.5, (parseFloat(s.posPt) || 0) * ratio),
        align: s.align,
        decimalChar: s.decimalChar,
        leader: s.leader
      });
    }
    return normalizeStops(scaled);
  }

  function mergeStops(existing, incoming) {
    var combined = [];
    if (Array.isArray(existing)) {
      for (var i = 0; i < existing.length; i++) combined.push(existing[i]);
    }
    if (Array.isArray(incoming)) {
      for (var j = 0; j < incoming.length; j++) combined.push(incoming[j]);
    }
    return normalizeStops(combined);
  }

  function buildPreset(presetKey, widthPt) {
    var w = Math.max(20, parseFloat(widthPt) || 283.465);
    if (presetKey === "price_list") {
      return normalizeStops([
        { posPt: w, align: "right", decimalChar: ".", leader: "." }
      ]);
    }
    if (presetKey === "toc_dots") {
      return normalizeStops([
        { posPt: w, align: "right", decimalChar: ".", leader: ". " }
      ]);
    }
    if (presetKey === "table_3col") {
      return normalizeStops([
        { posPt: w * 0.5, align: "center", decimalChar: ".", leader: "" },
        { posPt: w, align: "right", decimalChar: ".", leader: "" }
      ]);
    }
    if (presetKey === "table_4col") {
      return generateStops({ mode: "even_cols", count: 3, widthPt: w, align: "left" });
    }
    if (presetKey === "invoice_4col") {
      return normalizeStops([
        { posPt: w * 0.55, align: "center", decimalChar: ".", leader: "" },
        { posPt: w * 0.78, align: "right", decimalChar: ".", leader: "" },
        { posPt: w, align: "right", decimalChar: ".", leader: "" }
      ]);
    }
    if (presetKey === "bilingual_2col") {
      return normalizeStops([
        { posPt: w * 0.52, align: "left", decimalChar: ".", leader: "" }
      ]);
    }
    return generateStops({ mode: "even_end", count: 3, widthPt: w, align: "left" });
  }

  return {
    VALID_UNITS: VALID_UNITS,
    VALID_ALIGNS: VALID_ALIGNS,
    toPt: toPt,
    fromPt: fromPt,
    roundPt: roundPt,
    normalizeStops: normalizeStops,
    generateStops: generateStops,
    shiftStops: shiftStops,
    scaleStopsToWidth: scaleStopsToWidth,
    mergeStops: mergeStops,
    buildPreset: buildPreset
  };
});
