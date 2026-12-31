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
    if (forma.collationMark && viewMode !== "back") {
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
