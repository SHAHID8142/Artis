/* ============================================================================
 * ARTIS FORMA PREVIEW & ZERO-DEPENDENCY FOLDING DUMMY PDF GENERATOR
 * Renders interactive SVG sheet previews (Front / Back / X-Ray) + Slot Inspector
 * and generates lightweight A4/Letter wireframe Folding Dummy PDFs in pure JS.
 * ========================================================================== */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.ArtisFormaPreview = api;
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* --------------------------------------------------------------------------
   * 1. INTERACTIVE SVG PREVIEW (FRONT / BACK / X-RAY + SLOT INSPECTOR)
   * ------------------------------------------------------------------------ */
  function renderFormaSvg(container, forma, opts) {
    if (!container || !forma) return;
    var o = opts || {};
    var viewMode = o.viewMode || "front"; // "front" | "back" | "xray"
    var onSlotClick = o.onSlotClick || null;
    var sideLay = o.sideLay || "left";
    var selectedSlotKey = o.selectedSlotKey || "";

    var W = forma.sheetWPt;
    var H = forma.sheetHPt;
    var ns = "http://www.w3.org/2000/svg";

    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.setAttribute("class", "forma-preview-svg");
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");

    // Helper: convert Illustrator Y-up (0 = bottom) to SVG Y-down (0 = top)
    function toSvgY(yUp, h) {
      return H - (yUp + (h || 0));
    }

    // Paper sheet background
    var bg = document.createElementNS(ns, "rect");
    bg.setAttribute("x", "0");
    bg.setAttribute("y", "0");
    bg.setAttribute("width", String(W));
    bg.setAttribute("height", String(H));
    bg.setAttribute("fill", "#fafaf8");
    bg.setAttribute("stroke", "#444");
    bg.setAttribute("stroke-width", String(Math.max(1.5, W * 0.002)));
    svg.appendChild(bg);

    // Gripper zone bar(s)
    if (forma.gripperBotPt > 0) {
      var gb = document.createElementNS(ns, "rect");
      gb.setAttribute("x", "0");
      gb.setAttribute("y", String(H - forma.gripperBotPt));
      gb.setAttribute("width", String(W));
      gb.setAttribute("height", String(forma.gripperBotPt));
      gb.setAttribute("fill", "rgba(242, 103, 17, 0.16)");
      svg.appendChild(gb);
    }
    if (forma.gripperTopPt > 0) {
      var gt = document.createElementNS(ns, "rect");
      gt.setAttribute("x", "0");
      gt.setAttribute("y", "0");
      gt.setAttribute("width", String(W));
      gt.setAttribute("height", String(forma.gripperTopPt));
      gt.setAttribute("fill", "rgba(242, 103, 17, 0.16)");
      svg.appendChild(gt);
    }

    // Center cut line for Work & Turn
    if (forma.centerCutXPt != null) {
      var cut = document.createElementNS(ns, "line");
      cut.setAttribute("x1", String(forma.centerCutXPt));
      cut.setAttribute("y1", "0");
      cut.setAttribute("x2", String(forma.centerCutXPt));
      cut.setAttribute("y2", String(H));
      cut.setAttribute("stroke", "#c0392b");
      cut.setAttribute("stroke-width", String(Math.max(1.5, W * 0.002)));
      cut.setAttribute("stroke-dasharray", "12,8");
      svg.appendChild(cut);
    }

    function drawSlotList(slots, isOverlay) {
      for (var i = 0; i < slots.length; i++) {
        (function (s) {
          var sx = s.xPt;
          var sy = toSvgY(s.yPt, s.hPt);
          var g = document.createElementNS(ns, "g");
          g.setAttribute("class", "forma-slot" + (isOverlay ? " is-xray" : ""));
          g.style.cursor = isOverlay ? "default" : "pointer";

          var slotKey = s.formaNumber + ":" + s.side + ":" + s.row + ":" + s.col;
          var isSelected = (selectedSlotKey && selectedSlotKey === slotKey);
          var r = document.createElementNS(ns, "rect");
          r.setAttribute("x", String(sx));
          r.setAttribute("y", String(sy));
          r.setAttribute("width", String(s.wPt));
          r.setAttribute("height", String(s.hPt));
          r.setAttribute("fill", isOverlay
            ? "rgba(75, 139, 244, 0.14)"
            : (s.page === null ? "rgba(180, 180, 180, 0.25)" : "rgba(255, 255, 255, 0.92)"));
          r.setAttribute("stroke", isOverlay ? "#4b8bf4" : (isSelected ? "#f26711" : (s.isOverridden ? "#4b8bf4" : "#222")));
          r.setAttribute("stroke-width", String(Math.max(isSelected ? 2.5 : 1, W * (isSelected ? 0.004 : 0.0015))));
          if (isOverlay) r.setAttribute("stroke-dasharray", "8,6");
          g.appendChild(r);

          // Spine edge highlight
          var spineX = (s.spineEdge === "left") ? sx : (sx + s.wPt);
          var spLine = document.createElementNS(ns, "line");
          spLine.setAttribute("x1", String(spineX));
          spLine.setAttribute("y1", String(sy));
          spLine.setAttribute("x2", String(spineX));
          spLine.setAttribute("y2", String(sy + s.hPt));
          spLine.setAttribute("stroke", isOverlay ? "#4b8bf4" : "#27ae60");
          spLine.setAttribute("stroke-width", String(Math.max(2, W * 0.003)));
          g.appendChild(spLine);

          // Page number + orientation arrow
          var txt = document.createElementNS(ns, "text");
          var cx = sx + s.wPt / 2;
          var cy = sy + s.hPt / 2;
          var fontSize = Math.max(14, Math.min(s.wPt, s.hPt) * 0.26);
          txt.setAttribute("x", String(cx));
          txt.setAttribute("y", String(cy));
          txt.setAttribute("text-anchor", "middle");
          txt.setAttribute("dominant-baseline", "central");
          txt.setAttribute("font-family", "sans-serif");
          txt.setAttribute("font-weight", "700");
          txt.setAttribute("font-size", String(fontSize));
          txt.setAttribute("fill", isOverlay ? "#1e6de6" : (s.page === null ? "#888" : "#111"));
          if (s.rotation) {
            txt.setAttribute("transform", "rotate(" + s.rotation + " " + cx + " " + cy + ")");
          }
          txt.textContent = (s.page === null ? "Blank" : String(s.page)) + " \u2191";
          g.appendChild(txt);

          if (!isOverlay && onSlotClick) {
            g.addEventListener("click", function (ev) {
              ev.stopPropagation();
              onSlotClick(s);
            });
          }
          svg.appendChild(g);
        })(slots[i]);
      }
    }

    if (forma.pressMode === "workturn" || forma.pressMode === "worktumble") {
      drawSlotList(forma.frontSlots, false);
      drawSlotList(forma.backSlots, false);
    } else if (viewMode === "back") {
      drawSlotList(forma.backSlots, false);
    } else if (viewMode === "xray") {
      drawSlotList(forma.frontSlots, false);
      // Mirror Back slots horizontally to simulate looking through the sheet from Front
      var mirroredBack = [];
      for (var b = 0; b < forma.backSlots.length; b++) {
        var bs = forma.backSlots[b];
        mirroredBack.push({
          side: bs.side,
          row: bs.row,
          col: bs.col,
          localPage: bs.localPage,
          page: bs.page,
          rotation: bs.rotation,
          xPt: W - (bs.xPt + bs.wPt),
          yPt: bs.yPt,
          wPt: bs.wPt,
          hPt: bs.hPt,
          spineEdge: (bs.spineEdge === "left") ? "right" : "left"
        });
      }
      drawSlotList(mirroredBack, true);
    } else {
      drawSlotList(forma.frontSlots, false);
    }

    // Dynamic Spine Collation Mark
    var mOpts = o.marks || {};
    var cOpts = o.colorOpts || { mode: "auto" };
    var bb = forma.blockBoundsPt || { left: 18, bottom: forma.gripperBotPt || 18, right: W - 18, top: H - 18 };
    var sw = Math.max(1.2, W * 0.0018);

    function addLine(x1, y1, x2, y2, stroke, width, dash) {
      var l = document.createElementNS(ns, "line");
      l.setAttribute("x1", String(x1));
      l.setAttribute("y1", String(y1));
      l.setAttribute("x2", String(x2));
      l.setAttribute("y2", String(y2));
      l.setAttribute("stroke", stroke || "#111");
      l.setAttribute("stroke-width", String(width || sw));
      if (dash) l.setAttribute("stroke-dasharray", dash);
      svg.appendChild(l);
    }

    // Outer L-Bracket / Trim Marks preview
    if (mOpts.cropMarks !== false) {
      var tk = Math.max(14, W * 0.024);
      var off = Math.max(6, W * 0.01);
      var bTop = toSvgY(bb.top, 0);
      var bBot = toSvgY(bb.bottom, 0);
      var bL = bb.left, bR = bb.right;
      // Top-left, Top-right, Bottom-left, Bottom-right brackets
      addLine(bL - off - tk, bTop - off, bL - off, bTop - off, "#111", sw);
      addLine(bL - off, bTop - off - tk, bL - off, bTop - off, "#111", sw);
      addLine(bR + off, bTop - off, bR + off + tk, bTop - off, "#111", sw);
      addLine(bR + off, bTop - off - tk, bR + off, bTop - off, "#111", sw);
      addLine(bL - off - tk, bBot + off, bL - off, bBot + off, "#111", sw);
      addLine(bL - off, bBot + off, bL - off, bBot + off + tk, "#111", sw);
      addLine(bR + off, bBot + off, bR + off + tk, bBot + off, "#111", sw);
      addLine(bR + off, bBot + off, bR + off, bBot + off + tk, "#111", sw);
    }

    // Middle Marks preview (outer gap ticks + inner + intersections)
    if (mOpts.middleMarks !== false) {
      var mxs = forma.midXMarks || [];
      var mys = forma.midYMarks || [];
      var mtk = Math.max(12, W * 0.02);
      var moff = Math.max(5, W * 0.008);
      var mbTop = toSvgY(bb.top, 0);
      var mbBot = toSvgY(bb.bottom, 0);
      for (var mxi = 0; mxi < mxs.length; mxi++) {
        var mxp = mxs[mxi].xPt;
        var col = (mxs[mxi].kind === "spine") ? "#27ae60" : "#111";
        var dsh = (mxs[mxi].kind === "spine") ? "4,3" : null;
        addLine(mxp, mbTop - moff - mtk, mxp, mbTop - moff, col, sw, dsh);
        addLine(mxp, mbBot + moff, mxp, mbBot + moff + mtk, col, sw, dsh);
      }
      for (var myi = 0; myi < mys.length; myi++) {
        var myp = toSvgY(mys[myi].yPt, 0);
        addLine(bb.left - moff - mtk, myp, bb.left - moff, myp, "#111", sw);
        addLine(bb.right + moff, myp, bb.right + moff + mtk, myp, "#111", sw);
        for (var mxi2 = 0; mxi2 < mxs.length; mxi2++) {
          var ixp = mxs[mxi2].xPt;
          var crs = Math.max(6, W * 0.01);
          addLine(ixp - crs, myp, ixp + crs, myp, "#e67e22", sw);
          addLine(ixp, myp - crs, ixp, myp + crs, "#e67e22", sw);
        }
      }
    }

    // Center Crosshair (+) preview
    if (mOpts.centerCross) {
      var ccx = (bb.left + bb.right) / 2;
      var ccy = toSvgY((bb.bottom + bb.top) / 2, 0);
      var cr = Math.max(10, W * 0.016);
      var circ = document.createElementNS(ns, "circle");
      circ.setAttribute("cx", String(ccx));
      circ.setAttribute("cy", String(ccy));
      circ.setAttribute("r", String(cr * 0.65));
      circ.setAttribute("fill", "none");
      circ.setAttribute("stroke", "#d35400");
      circ.setAttribute("stroke-width", String(sw * 1.1));
      svg.appendChild(circ);
      addLine(ccx - cr, ccy, ccx + cr, ccy, "#d35400", sw * 1.1);
      addLine(ccx, ccy - cr, ccx, ccy + cr, "#d35400", sw * 1.1);
    }

    // G▼P Gripper mark preview
    if (mOpts.gripperMark !== false) {
      var gCx = (bb.left + bb.right) / 2;
      var isTopGp = (mOpts.gripperEdge === "top");
      var gpFontSz = Math.max(12, H * 0.022);
      var gY = isTopGp
        ? Math.max(gpFontSz + 4, toSvgY(bb.top, 0) - Math.max(8, H * 0.012))
        : Math.min(H - gpFontSz - 4, toSvgY(bb.bottom, 0) + Math.max(8, H * 0.012));
      var gHalf = Math.max(36, (bb.right - bb.left) * 0.14);
      addLine(gCx - gHalf, gY, gCx + gHalf, gY, "#d35400", sw * 1.3);
      var gpLbl = document.createElementNS(ns, "text");
      gpLbl.setAttribute("x", String(gCx));
      gpLbl.setAttribute("y", String(isTopGp ? gY - 3 : gY + gpFontSz));
      gpLbl.setAttribute("text-anchor", "middle");
      gpLbl.setAttribute("font-family", "sans-serif");
      gpLbl.setAttribute("font-weight", "700");
      gpLbl.setAttribute("font-size", String(gpFontSz));
      gpLbl.setAttribute("fill", "#d35400");
      gpLbl.textContent = isTopGp ? "G \u25B2 P" : "G \u25BC P";
      svg.appendChild(gpLbl);
    }

    // Color Badges / Tail Bar preview (reflects Auto / 4C / 2C / 1C K / Custom!)
    if (mOpts.colorBadges !== false) {
      var activeCols = [];
      var cmode = cOpts.mode || "auto";
      var ch = cOpts.channels || { c: true, m: true, y: true, k: true };
      var det = o.detectedPlates || null;
      if (cmode === "k1") {
        activeCols = ["#111111"];
      } else if (cmode === "cmyk") {
        activeCols = ["#00aeef", "#ec008c", "#fff200", "#111111"];
      } else if (cmode === "custom" || cmode === "2color") {
        if (ch.c) activeCols.push("#00aeef");
        if (ch.m) activeCols.push("#ec008c");
        if (ch.y) activeCols.push("#fff200");
        if (ch.k) activeCols.push("#111111");
        if (!activeCols.length) activeCols = ["#111111"];
      } else if (det && (det.c || det.m || det.y || det.k || (det.spots && det.spots.length))) {
        if (det.c) activeCols.push("#00aeef");
        if (det.m) activeCols.push("#ec008c");
        if (det.y) activeCols.push("#fff200");
        if (det.k) activeCols.push("#111111");
        if (det.spots) {
          for (var spi = 0; spi < det.spots.length; spi++) activeCols.push("#8e44ad");
        }
      } else {
        activeCols = ["#00aeef", "#ec008c", "#fff200", "#111111"];
      }

      var cPos = mOpts.colorMarkPos || "4corners";
      var bSz = Math.max(10, Math.min(18, W * 0.017));
      var bGap = bSz * 0.2;
      var drawStack = function (cx, yTopSvg) {
        for (var ci = 0; ci < activeCols.length; ci++) {
          var br = document.createElementNS(ns, "rect");
          br.setAttribute("x", String(cx - bSz / 2));
          br.setAttribute("y", String(yTopSvg + ci * (bSz + bGap)));
          br.setAttribute("width", String(bSz));
          br.setAttribute("height", String(bSz));
          br.setAttribute("rx", String(bSz * 0.2));
          br.setAttribute("fill", activeCols[ci]);
          br.setAttribute("stroke", "#111");
          br.setAttribute("stroke-width", String(sw * 0.7));
          svg.appendChild(br);
        }
      };
      var stackH = activeCols.length * bSz + Math.max(0, activeCols.length - 1) * bGap;
      var lxB = Math.max(bSz * 0.7, bb.left - bSz * 1.1);
      var rxB = Math.min(W - bSz * 0.7, bb.right + bSz * 1.1);
      var topSvgY = toSvgY(bb.top, 0);
      var botSvgY = toSvgY(bb.bottom, 0);

      if (cPos === "4corners" || cPos === "top") {
        drawStack(lxB, topSvgY);
        drawStack(rxB, topSvgY);
      }
      if (cPos === "4corners" || cPos === "bottom") {
        drawStack(lxB, botSvgY - stackH);
        drawStack(rxB, botSvgY - stackH);
      }
      if (cPos === "sides") {
        var midY = (topSvgY + botSvgY) / 2 - stackH / 2;
        drawStack(lxB, midY);
        drawStack(rxB, midY);
      }
      if (cPos === "tailbar") {
        var patches = Math.min(20, Math.max(4, Math.floor((bb.right - bb.left) / (bSz * 1.2))));
        for (var pi = 0; pi < patches; pi++) {
          var pr = document.createElementNS(ns, "rect");
          pr.setAttribute("x", String(bb.left + 8 + pi * bSz));
          pr.setAttribute("y", String(Math.max(2, topSvgY - bSz - 4)));
          pr.setAttribute("width", String(bSz));
          pr.setAttribute("height", String(bSz * 0.8));
          pr.setAttribute("fill", activeCols[pi % activeCols.length]);
          svg.appendChild(pr);
        }
      }
    }

    if (mOpts.collation !== false && forma.collationMark && viewMode !== "back") {
      var cm = forma.collationMark;
      var cmTick = document.createElementNS(ns, "rect");
      var tickW = Math.max(4, W * 0.006);
      cmTick.setAttribute("x", String(cm.xPt - tickW / 2));
      cmTick.setAttribute("y", String(toSvgY(cm.tickYBotPt, cm.tickYTopPt - cm.tickYBotPt)));
      cmTick.setAttribute("width", String(tickW));
      cmTick.setAttribute("height", String(Math.max(4, cm.tickYTopPt - cm.tickYBotPt)));
      cmTick.setAttribute("fill", "#111");
      svg.appendChild(cmTick);
    }

    // Side-lay mark (mirrored on Back)
    var layOnLeft = (viewMode === "back") ? (sideLay !== "left") : (sideLay === "left");
    var layTri = document.createElementNS(ns, "polygon");
    var triSz = Math.max(12, H * 0.025);
    var layY = H - forma.gripperBotPt - H * 0.15;
    if (layOnLeft) {
      layTri.setAttribute("points", "0," + (layY - triSz) + " " + triSz + "," + layY + " 0," + (layY + triSz));
    } else {
      layTri.setAttribute("points", W + "," + (layY - triSz) + " " + (W - triSz) + "," + layY + " " + W + "," + (layY + triSz));
    }
    layTri.setAttribute("fill", "#f26711");
    svg.appendChild(layTri);

    container.innerHTML = "";
    container.appendChild(svg);
  }

  /* --------------------------------------------------------------------------
   * 2. ZERO-DEPENDENCY PURE-JS FOLDING DUMMY PDF GENERATOR (PDF 1.4)
   * ------------------------------------------------------------------------ */
  function escapePdfText(str) {
    return String(str).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  }

  function generateFoldingDummyPdf(plan, opts) {
    var o = opts || {};
    var paper = (o.paper === "letter") ? { w: 612, h: 792 } : { w: 595.28, h: 841.89 }; // A4 default
    var formaIdx = Math.max(0, (parseInt(o.formaIndex, 10) || 1) - 1);
    var forma = (plan && plan.formas && plan.formas[formaIdx]) ? plan.formas[formaIdx] : null;
    if (!forma) throw new Error("No forma available for Folding Dummy PDF.");

    // Fit forma sheet onto landscape A4/Letter with 24 pt margin
    var pageW = paper.h; // Landscape
    var pageH = paper.w;
    var margin = 24;
    var scale = Math.min((pageW - margin * 2) / forma.sheetWPt, (pageH - margin * 2 - 20) / forma.sheetHPt);
    var offX = (pageW - forma.sheetWPt * scale) / 2;
    var offY = (pageH - forma.sheetHPt * scale) / 2 - 6;

    function buildSideStream(slots, sideTitle) {
      var cmds = [];
      cmds.push("q");
      cmds.push("0.2 w 0.3 0.3 0.3 RG");
      cmds.push(offX.toFixed(2) + " " + offY.toFixed(2) + " " + (forma.sheetWPt * scale).toFixed(2) + " " + (forma.sheetHPt * scale).toFixed(2) + " re S");

      // Header label
      cmds.push("BT /F1 10 Tf 0 0 0 rg " + margin + " " + (pageH - 18) + " Td (" + escapePdfText("Artis Folding Dummy - Forma " + forma.formaNumber + " (" + sideTitle + ")") + ") Tj ET");

      for (var i = 0; i < slots.length; i++) {
        var s = slots[i];
        var sx = offX + s.xPt * scale;
        var sy = offY + s.yPt * scale;
        var sw = s.wPt * scale;
        var sh = s.hPt * scale;

        cmds.push("0.6 w 0.1 0.1 0.1 RG " + sx.toFixed(2) + " " + sy.toFixed(2) + " " + sw.toFixed(2) + " " + sh.toFixed(2) + " re S");

        // Spine dashed line
        var spX = (s.spineEdge === "left") ? sx : (sx + sw);
        cmds.push("q [4 3] 0 d 1.0 w 0.1 0.6 0.2 RG " + spX.toFixed(2) + " " + sy.toFixed(2) + " m " + spX.toFixed(2) + " " + (sy + sh).toFixed(2) + " l S Q");

        var label = (s.page === null) ? "BLK" : String(s.page);
        var fSz = Math.max(12, Math.min(sw, sh) * 0.32);
        var cx = sx + sw / 2;
        var cy = sy + sh / 2;
        if (s.rotation === 180) {
          cmds.push("BT /F1 " + fSz.toFixed(1) + " Tf 0 0 0 rg -1 0 0 -1 " + (cx + fSz * 0.3).toFixed(2) + " " + (cy - fSz * 0.3).toFixed(2) + " Tm (" + escapePdfText(label + " ^") + ") Tj ET");
        } else {
          cmds.push("BT /F1 " + fSz.toFixed(1) + " Tf 0 0 0 rg 1 0 0 1 " + (cx - fSz * 0.3).toFixed(2) + " " + (cy - fSz * 0.3).toFixed(2) + " Tm (" + escapePdfText(label + " ^") + ") Tj ET");
        }
      }
      cmds.push("Q");
      return cmds.join("\n");
    }

    var pageStreams = [];
    if (forma.pressMode === "workturn" || forma.pressMode === "worktumble") {
      pageStreams.push(buildSideStream(forma.frontSlots.concat(forma.backSlots), forma.pressMode.toUpperCase()));
    } else {
      pageStreams.push(buildSideStream(forma.frontSlots, "FRONT"));
      pageStreams.push(buildSideStream(forma.backSlots, "BACK"));
    }

    // Assemble PDF 1.4 objects
    var objs = [];
    objs.push("1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj");
    var pageKids = [];
    var fontObjNum = 3;
    var nextObj = 4;
    var pageObjs = [];

    for (var p = 0; p < pageStreams.length; p++) {
      var pageObjNum = nextObj++;
      var contentObjNum = nextObj++;
      pageKids.push(pageObjNum + " 0 R");
      var st = pageStreams[p];
      pageObjs.push(pageObjNum + " 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 " + pageW.toFixed(2) + " " + pageH.toFixed(2) + "] /Resources << /Font << /F1 " + fontObjNum + " 0 R >> >> /Contents " + contentObjNum + " 0 R >> endobj");
      pageObjs.push(contentObjNum + " 0 obj << /Length " + st.length + " >> stream\n" + st + "\nendstream endobj");
    }

    objs.push("2 0 obj << /Type /Pages /Kids [" + pageKids.join(" ") + "] /Count " + pageKids.length + " >> endobj");
    objs.push("3 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj");
    for (var k = 0; k < pageObjs.length; k++) objs.push(pageObjs[k]);

    var pdf = "%PDF-1.4\n";
    var offsets = [0];
    for (var oIdx = 0; oIdx < objs.length; oIdx++) {
      offsets.push(pdf.length);
      pdf += objs[oIdx] + "\n";
    }
    var xrefPos = pdf.length;
    pdf += "xref\n0 " + (objs.length + 1) + "\n";
    pdf += "0000000000 65535 f \n";
    for (var x = 1; x < offsets.length; x++) {
      var offStr = ("0000000000" + offsets[x]).slice(-10);
      pdf += offStr + " 00000 n \n";
    }
    pdf += "trailer << /Size " + (objs.length + 1) + " /Root 1 0 R >>\nstartxref\n" + xrefPos + "\n%%EOF";
    return pdf;
  }

  return {
    renderFormaSvg: renderFormaSvg,
    generateFoldingDummyPdf: generateFoldingDummyPdf
  };
});
