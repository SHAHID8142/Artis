/* ============================================================================
 * ARTIS — MARGINS & FACING-PAGES MATH ENGINE (Pure JS, Zero DOM Dependencies)
 * Dual-export safe for Node.js tests AND Adobe CEP (--enable-nodejs --mixed-context).
 *
 * Computes per-artboard margin boxes, odd/even facing-page mirroring (LTR & RTL),
 * custom independent odd/even margins, column/row modular grids, header/footer
 * safe lines, center crosshairs, and bleed boxes.
 * ========================================================================== */
(function (root) {
  "use strict";

  var PT_PER_MM = 72 / 25.4;
  var PT_PER_CM = 72 / 2.54;
  var PT_PER_IN = 72;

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
   * Supports "1-5", "2-10, 14, 18-20", "3-", "-4", etc.
   */
  function parsePageRange(rangeStr, totalArtboards) {
    var total = Math.max(0, parseInt(totalArtboards, 10) || 0);
    if (total === 0) return [];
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
   * Resolve targeted 0-based artboard indices based on scope and startPage.
   * scope: "active" | "all" | "range" | "odd" | "even"
   */
  function resolveTargetIndices(opts, totalArtboards, activeIndex) {
    var total = Math.max(0, parseInt(totalArtboards, 10) || 0);
    if (total === 0) return [];
    var o = opts || {};
    var scope = o.scope || "active";
    var act = Math.max(0, Math.min(total - 1, parseInt(activeIndex, 10) || 0));
    var startPage = Math.max(1, parseInt(o.startPage, 10) || 1);

    if (scope === "active") return [act];

    var base = [];
    if (scope === "range") {
      base = parsePageRange(o.range, total);
    } else {
      for (var i = 0; i < total; i++) base.push(i);
    }

    if (scope === "odd" || scope === "even") {
      var filtered = [];
      for (var j = 0; j < base.length; j++) {
        var pgNum = startPage + base[j];
        var isOdd = (pgNum % 2) === 1;
        if ((scope === "odd" && isOdd) || (scope === "even" && !isOdd)) {
          filtered.push(base[j]);
        }
      }
      return filtered;
    }

    // Optional parity filter when scope === "range"
    if (scope === "range" && (o.rangeParity === "odd" || o.rangeParity === "even")) {
      var rFiltered = [];
      for (var r = 0; r < base.length; r++) {
        var rPg = startPage + base[r];
        var rOdd = (rPg % 2) === 1;
        if ((o.rangeParity === "odd" && rOdd) || (o.rangeParity === "even" && !rOdd)) {
          rFiltered.push(base[r]);
        }
      }
      return rFiltered;
    }

    return base;
  }

  /**
   * Resolve Top, Bottom, Left, Right margins (in pt) for a specific logical page number.
   *
   * layoutMode:
   *   - "uniform" : same T / B / L / R on every page
   *   - "facing"  : mirrored Inside (spine) / Outside (fore-edge) based on odd/even + LTR/RTL
   *                 LTR: Odd (recto, right page) => Left=Inside, Right=Outside
   *                      Even (verso, left page) => Left=Outside, Right=Inside
   *                 RTL: Odd (left page)         => Left=Outside, Right=Inside
   *                      Even (right page)       => Left=Inside, Right=Outside
   *   - "custom"  : completely independent Odd (T/B/L/R) and Even (T/B/L/R)
   */
  function resolvePageMarginsPt(opts, pageNumber) {
    var o = opts || {};
    var unit = o.unit || "mm";
    var mode = o.layoutMode || "uniform";
    var dir = (o.direction === "rtl") ? "rtl" : "ltr";
    var pg = Math.max(1, parseInt(pageNumber, 10) || 1);
    var isOdd = (pg % 2) === 1;

    var top = 0, bottom = 0, left = 0, right = 0;
    var spineSide = "none";

    if (mode === "facing") {
      top = Math.max(0, toPt(o.top, unit));
      bottom = Math.max(0, toPt(o.bottom, unit));
      var inside = Math.max(0, toPt(o.inside, unit));
      var outside = Math.max(0, toPt(o.outside, unit));
      var spineOnLeft = (dir === "ltr") ? isOdd : !isOdd;
      if (spineOnLeft) {
        left = inside;
        right = outside;
        spineSide = "left";
      } else {
        left = outside;
        right = inside;
        spineSide = "right";
      }
    } else if (mode === "custom") {
      if (isOdd) {
        top = Math.max(0, toPt(o.oddTop, unit));
        bottom = Math.max(0, toPt(o.oddBottom, unit));
        left = Math.max(0, toPt(o.oddLeft, unit));
        right = Math.max(0, toPt(o.oddRight, unit));
      } else {
        top = Math.max(0, toPt(o.evenTop, unit));
        bottom = Math.max(0, toPt(o.evenBottom, unit));
        left = Math.max(0, toPt(o.evenLeft, unit));
        right = Math.max(0, toPt(o.evenRight, unit));
      }
      spineSide = isOdd ? (dir === "ltr" ? "left" : "right") : (dir === "ltr" ? "right" : "left");
    } else {
      top = Math.max(0, toPt(o.top, unit));
      bottom = Math.max(0, toPt(o.bottom, unit));
      left = Math.max(0, toPt(o.left, unit));
      right = Math.max(0, toPt(o.right, unit));
    }

    return {
      pageNumber: pg,
      isOdd: isOdd,
      spineSide: spineSide,
      top: round3(top),
      bottom: round3(bottom),
      left: round3(left),
      right: round3(right)
    };
  }

  /**
   * Compute full guide geometry for one artboard in local top-down coordinates
   * (x: 0..W left-to-right, y: 0..H top-to-bottom).
   * Host ExtendScript maps local (x, y) to Illustrator Y-up via (abLeft + x, abTop - y).
   */
  function computeArtboardPlan(widthPt, heightPt, opts, pageNumber) {
    var w = Number(widthPt) || 0;
    var h = Number(heightPt) || 0;
    var o = opts || {};
    var unit = o.unit || "mm";
    var m = resolvePageMarginsPt(o, pageNumber);

    var liveW = w - m.left - m.right;
    var liveH = h - m.top - m.bottom;
    if (w <= 0 || h <= 0 || liveW <= 0.5 || liveH <= 0.5) {
      return {
        valid: false,
        error: "Margins exceed artboard size on page " + m.pageNumber + ".",
        pageNumber: m.pageNumber,
        isOdd: m.isOdd,
        margins: m
      };
    }

    var box = {
      left: round3(m.left),
      top: round3(m.top),
      right: round3(w - m.right),
      bottom: round3(h - m.bottom),
      width: round3(liveW),
      height: round3(liveH)
    };

    // Columns (vertical guides inside live area)
    var cols = Math.max(1, Math.min(24, parseInt(o.cols, 10) || 1));
    var colGutterPt = Math.max(0, toPt(o.colGutter, unit));
    var colLines = [];
    var colWidth = liveW;
    var warnings = [];

    if (cols > 1) {
      var totalColGutter = colGutterPt * (cols - 1);
      if (totalColGutter >= liveW - 1) {
        warnings.push("Column gutters exceed live width on page " + m.pageNumber + "; columns skipped.");
        cols = 1;
      } else {
        colWidth = (liveW - totalColGutter) / cols;
        for (var c = 1; c < cols; c++) {
          var xLeft = box.left + c * colWidth + (c - 1) * colGutterPt;
          colLines.push(round3(xLeft));
          if (colGutterPt > 0.01) {
            colLines.push(round3(xLeft + colGutterPt));
          }
        }
      }
    }

    // Rows (horizontal guides inside live area)
    var rows = Math.max(1, Math.min(24, parseInt(o.rows, 10) || 1));
    var rowGutterPt = Math.max(0, toPt(o.rowGutter, unit));
    var rowLines = [];
    var rowHeight = liveH;

    if (rows > 1) {
      var totalRowGutter = rowGutterPt * (rows - 1);
      if (totalRowGutter >= liveH - 1) {
        warnings.push("Row gutters exceed live height on page " + m.pageNumber + "; rows skipped.");
        rows = 1;
      } else {
        rowHeight = (liveH - totalRowGutter) / rows;
        for (var r = 1; r < rows; r++) {
          var yTop = box.top + r * rowHeight + (r - 1) * rowGutterPt;
          rowLines.push(round3(yTop));
          if (rowGutterPt > 0.01) {
            rowLines.push(round3(yTop + rowGutterPt));
          }
        }
      }
    }

    // Optional Header & Footer safe lines (offset inward from top / bottom margin)
    var headerY = null;
    var footerY = null;
    if (o.showHeaderFooter) {
      var hOff = Math.max(0, toPt(o.headerOffset, unit));
      var fOff = Math.max(0, toPt(o.footerOffset, unit));
      if (hOff > 0.1 && box.top + hOff < box.bottom - 0.5) {
        headerY = round3(box.top + hOff);
      }
      if (fOff > 0.1 && box.bottom - fOff > box.top + 0.5) {
        footerY = round3(box.bottom - fOff);
      }
    }

    // Optional Bleed Box (outside artboard)
    var bleedBox = null;
    if (o.showBleed) {
      var bPt = Math.max(0, toPt(o.bleed, unit));
      if (bPt > 0.05) {
        bleedBox = {
          left: round3(-bPt),
          top: round3(-bPt),
          right: round3(w + bPt),
          bottom: round3(h + bPt),
          width: round3(w + bPt * 2),
          height: round3(h + bPt * 2),
          bleedPt: round3(bPt)
        };
      }
    }

    // Optional Center Crosshairs (live area center or full artboard center)
    var centerX = null;
    var centerY = null;
    if (o.showCenter) {
      if (o.centerTo === "artboard") {
        centerX = round3(w * 0.5);
        centerY = round3(h * 0.5);
      } else {
        centerX = round3(box.left + box.width * 0.5);
        centerY = round3(box.top + box.height * 0.5);
      }
    }

    return {
      valid: true,
      pageNumber: m.pageNumber,
      isOdd: m.isOdd,
      spineSide: m.spineSide,
      artboardWidth: round3(w),
      artboardHeight: round3(h),
      margins: m,
      box: box,
      cols: cols,
      colWidth: round3(colWidth),
      colLines: colLines,
      rows: rows,
      rowHeight: round3(rowHeight),
      rowLines: rowLines,
      headerY: headerY,
      footerY: footerY,
      bleedBox: bleedBox,
      centerX: centerX,
      centerY: centerY,
      warnings: warnings
    };
  }

  /* Built-in Print & Editorial Presets (stored in mm, converted cleanly to active unit) */
  var PRESETS = {
    book_facing: {
      label: "Book (Facing)",
      layoutMode: "facing",
      topMm: 16, bottomMm: 20, insideMm: 20, outsideMm: 14,
      cols: 1, colGutterMm: 4, rows: 1, rowGutterMm: 4,
      showBleed: true, bleedMm: 3, showHeaderFooter: false
    },
    magazine_2col: {
      label: "Magazine 2-Col",
      layoutMode: "facing",
      topMm: 14, bottomMm: 16, insideMm: 18, outsideMm: 12,
      cols: 2, colGutterMm: 5, rows: 1, rowGutterMm: 5,
      showBleed: true, bleedMm: 3, showHeaderFooter: true, headerMm: 6, footerMm: 6
    },
    catalog_3col: {
      label: "Catalog 3-Col",
      layoutMode: "facing",
      topMm: 12, bottomMm: 14, insideMm: 16, outsideMm: 12,
      cols: 3, colGutterMm: 4, rows: 2, rowGutterMm: 5,
      showBleed: true, bleedMm: 3, showHeaderFooter: false
    },
    brochure_single: {
      label: "Brochure 10mm",
      layoutMode: "uniform",
      topMm: 10, bottomMm: 10, leftMm: 10, rightMm: 10,
      cols: 1, colGutterMm: 4, rows: 1, rowGutterMm: 4,
      showBleed: true, bleedMm: 3, showHeaderFooter: false
    },
    card_safe: {
      label: "Card Safe 5mm",
      layoutMode: "uniform",
      topMm: 5, bottomMm: 5, leftMm: 5, rightMm: 5,
      cols: 1, colGutterMm: 3, rows: 1, rowGutterMm: 3,
      showBleed: true, bleedMm: 3, showHeaderFooter: false
    }
  };

  function getPresetInUnit(presetKey, targetUnit) {
    var p = PRESETS[presetKey];
    if (!p) return null;
    var u = targetUnit || "mm";
    function c(mm) { return fromPt(toPt(mm || 0, "mm"), u); }
    return {
      layoutMode: p.layoutMode,
      top: c(p.topMm),
      bottom: c(p.bottomMm),
      left: c(p.leftMm !== undefined ? p.leftMm : p.insideMm),
      right: c(p.rightMm !== undefined ? p.rightMm : p.outsideMm),
      inside: c(p.insideMm !== undefined ? p.insideMm : p.leftMm),
      outside: c(p.outsideMm !== undefined ? p.outsideMm : p.rightMm),
      cols: p.cols || 1,
      colGutter: c(p.colGutterMm || 4),
      rows: p.rows || 1,
      rowGutter: c(p.rowGutterMm || 4),
      showBleed: !!p.showBleed,
      bleed: c(p.bleedMm || 3),
      showHeaderFooter: !!p.showHeaderFooter,
      headerOffset: c(p.headerMm || 6),
      footerOffset: c(p.footerMm || 6)
    };
  }

  var api = {
    toPt: toPt,
    fromPt: fromPt,
    parsePageRange: parsePageRange,
    resolveTargetIndices: resolveTargetIndices,
    resolvePageMarginsPt: resolvePageMarginsPt,
    computeArtboardPlan: computeArtboardPlan,
    PRESETS: PRESETS,
    getPresetInUnit: getPresetInUnit
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.ArtisMarginsMath = api;
  }
})(typeof window !== "undefined" ? window : (typeof global !== "undefined" ? global : this));
