(function () {
  var bridge = window.ArtisBridge;
  if (!bridge) return;

  var features = bridge.features || {};
  if (features.registrationsTab === false) return;

  var evalHost = bridge.evalHost;
  var showToast = bridge.showToast;

  var elScope = document.getElementById("reg-scope");
  var elUnit = document.getElementById("reg-unit");
  var elStrokePt = document.getElementById("reg-stroke-pt");
  var elLock = document.getElementById("reg-lock");

  var elCardCut = document.getElementById("reg-card-cut");
  var elCardCrease = document.getElementById("reg-card-crease");

  var elCutEn = document.getElementById("reg-cut-en");
  var elCutStyle = document.getElementById("reg-cut-style");
  var elCutColor = document.getElementById("reg-cut-color");
  var elCutX = document.getElementById("reg-cut-x");
  var elCutY = document.getElementById("reg-cut-y");
  var elCutGap = document.getElementById("reg-cut-gap");
  var elCutLen = document.getElementById("reg-cut-len");
  var elCutOff = document.getElementById("reg-cut-off");
  var elBleedEn = document.getElementById("reg-bleed-en");
  var elBleedVal = document.getElementById("reg-bleed-val");
  var elBleedGuide = document.getElementById("reg-bleed-guide");

  var elCreaseEn = document.getElementById("reg-crease-en");
  var elCreaseStyle = document.getElementById("reg-crease-style");
  var elCreaseDash = document.getElementById("reg-crease-dash");
  var elCreaseColor = document.getElementById("reg-crease-color");
  var elCreaseAxis = document.getElementById("reg-crease-axis");
  var elCreaseMode = document.getElementById("reg-crease-mode");
  var elCreasePos = document.getElementById("reg-crease-pos");
  var elCreaseList = document.getElementById("reg-crease-list");

  var btnCenterV = document.getElementById("btn-crease-center-v");
  var btnCenterH = document.getElementById("btn-crease-center-h");
  var btnTriV = document.getElementById("btn-crease-trifold");
  var btnFromSel = document.getElementById("btn-crease-from-sel");
  var btnCreaseClear = document.getElementById("btn-crease-clear");
  var btnCreaseAdd = document.getElementById("btn-crease-add");

  var elCmykBadges = document.getElementById("reg-cmyk-badges");
  var elSmartPlates = document.getElementById("reg-smart-plates");
  var elGripperEn = document.getElementById("reg-gripper-en");
  var elGripperEdge = document.getElementById("reg-gripper-edge");
  var elCenterCross = document.getElementById("reg-center-cross");
  var elTargetEn = document.getElementById("reg-target-en");
  var elTargetPlace = document.getElementById("reg-target-place");
  var elTargetSize = document.getElementById("reg-target-size");
  var elBarEn = document.getElementById("reg-bar-en");
  var elBarEdge = document.getElementById("reg-bar-edge");
  var elBarStyle = document.getElementById("reg-bar-style");
  var elSlugEn = document.getElementById("reg-slug-en");
  var elSlugEdge = document.getElementById("reg-slug-edge");
  var elSlugNote = document.getElementById("reg-slug-note");
  var elSlugMeta = document.getElementById("reg-slug-meta");

  var elPreviewBox = document.getElementById("reg-preview-box");
  var elLiveSummary = document.getElementById("reg-live-summary");
  var btnApply = document.getElementById("btn-reg-apply");
  var btnToggle = document.getElementById("btn-reg-toggle");
  var btnClear = document.getElementById("btn-reg-clear");
  var presetBtns = Array.prototype.slice.call(document.querySelectorAll("[data-reg-preset]"));

  var currentUnit = "mm";
  var creases = [];
  var CREASE_KEY = "artis_reg_creases";
  var previewTimer = null;

  var REG_PRESETS = {
    press_standard: {
      label: "Press Standard (4×2 + CMYK + G▼P)",
      scope: "auto", cutEn: true, cutStyle: "bracket", cutX: 4, cutY: 2, cutGapMm: 0,
      bleedEn: false, bleedMm: 3, creaseEn: false, creaseDash: "dotted", creases: [],
      cmykBadges: "4corners", gripperEn: true, gripperEdge: "bottom", centerCross: true,
      regEn: false, regPlace: "4sides", barEn: false, barEdge: "top", slugEn: true
    },
    gang_sheet: {
      label: "Gang Sheet 5×2",
      scope: "active", cutEn: true, cutStyle: "bracket", cutX: 5, cutY: 2, cutGapMm: 0,
      bleedEn: true, bleedMm: 3, creaseEn: false, creaseDash: "dashed", creases: [],
      cmykBadges: "4corners", gripperEn: true, gripperEdge: "bottom", centerCross: true,
      regEn: false, regPlace: "4sides", barEn: false, barEdge: "top", slugEn: true
    },
    bifold: {
      label: "Bi-Fold Brochure",
      scope: "active", cutEn: true, cutStyle: "bracket", cutX: 1, cutY: 1, cutGapMm: 0,
      bleedEn: true, bleedMm: 3, creaseEn: true, creaseStyle: "ticks", creaseDash: "dotted",
      creases: [{ axis: "V", mode: "pct", val: 50 }],
      cmykBadges: "4corners", gripperEn: true, gripperEdge: "bottom", centerCross: false,
      regEn: false, regPlace: "4sides", barEn: false, barEdge: "top", slugEn: true
    },
    trifold: {
      label: "Tri-Fold Brochure",
      scope: "active", cutEn: true, cutStyle: "bracket", cutX: 1, cutY: 1, cutGapMm: 0,
      bleedEn: true, bleedMm: 3, creaseEn: true, creaseStyle: "ticks", creaseDash: "dotted",
      creases: [{ axis: "V", mode: "pct", val: 33.33 }, { axis: "V", mode: "pct", val: 66.67 }],
      cmykBadges: "4corners", gripperEn: true, gripperEdge: "bottom", centerCross: false,
      regEn: false, regPlace: "4sides", barEn: false, barEdge: "top", slugEn: true
    },
    packaging: {
      label: "Packaging / Box",
      scope: "auto", cutEn: true, cutStyle: "bracket", cutX: 1, cutY: 1, cutGapMm: 0,
      bleedEn: true, bleedMm: 3, creaseEn: true, creaseStyle: "both", creaseDash: "dashed",
      creases: [{ axis: "V", mode: "pct", val: 50 }, { axis: "H", mode: "pct", val: 50 }],
      cmykBadges: "4corners", gripperEn: true, gripperEdge: "bottom", centerCross: true,
      regEn: true, regPlace: "4sides", barEn: false, barEdge: "top", slugEn: true
    },
    sticker: {
      label: "Stickers (Each Selected)",
      scope: "each_selected", cutEn: true, cutStyle: "corners", cutX: 1, cutY: 1, cutGapMm: 0,
      bleedEn: true, bleedMm: 2, creaseEn: false, creaseDash: "dotted", creases: [],
      cmykBadges: "off", gripperEn: false, gripperEdge: "bottom", centerCross: false,
      regEn: false, regPlace: "4corners", barEn: false, barEdge: "top", slugEn: false
    }
  };

  function toPt(val, unit) {
    var n = parseFloat(val);
    if (isNaN(n)) return 0;
    if (unit === "mm") return n * (72 / 25.4);
    if (unit === "cm") return n * (72 / 2.54);
    if (unit === "in") return n * 72;
    return n;
  }

  function fromPt(pt, unit) {
    var v = pt;
    if (unit === "mm") v = pt * (25.4 / 72);
    else if (unit === "cm") v = pt * (2.54 / 72);
    else if (unit === "in") v = pt / 72;
    return Math.round(v * 1000) / 1000;
  }

  var UNIT_INPUTS = [elCutGap, elCutLen, elCutOff, elBleedVal, elTargetSize];

  function switchUnit(newUnit) {
    if (newUnit === currentUnit) return;
    UNIT_INPUTS.forEach(function (inp) {
      if (!inp || inp.value === "") return;
      inp.value = String(fromPt(toPt(inp.value, currentUnit), newUnit));
    });
    if (elCreaseMode && elCreaseMode.value === "unit" && elCreasePos && elCreasePos.value !== "") {
      elCreasePos.value = String(fromPt(toPt(elCreasePos.value, currentUnit), newUnit));
    }
    creases.forEach(function (cr) {
      if (cr.mode === "unit") cr.val = fromPt(toPt(cr.val, currentUnit), newUnit);
    });
    currentUnit = newUnit;
    saveCreases();
    renderCreases();
    renderPreview();
  }

  function saveCreases() {
    try { localStorage.setItem(CREASE_KEY, JSON.stringify(creases)); } catch (e) {}
  }

  function loadCreases() {
    try {
      var raw = localStorage.getItem(CREASE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) creases = parsed;
      }
    } catch (e) {}
  }

  function renderCreases() {
    if (!elCreaseList) return;
    elCreaseList.innerHTML = "";
    if (creases.length === 0) {
      var empty = document.createElement("span");
      empty.className = "swatch-tag";
      empty.textContent = "No creases";
      elCreaseList.appendChild(empty);
      return;
    }
    creases.forEach(function (cr, idx) {
      var chip = document.createElement("span");
      chip.className = "preflight-chip";
      var txt = document.createElement("span");
      txt.textContent = cr.axis + " @ " + cr.val + (cr.mode === "pct" ? "%" : currentUnit);
      var rm = document.createElement("button");
      rm.type = "button";
      rm.className = "preflight-chip-btn";
      rm.textContent = "×";
      rm.setAttribute("aria-label", "Remove crease");
      rm.addEventListener("click", function () {
        creases.splice(idx, 1);
        saveCreases();
        renderCreases();
        renderPreview();
      });
      chip.appendChild(txt);
      chip.appendChild(rm);
      elCreaseList.appendChild(chip);
    });
  }

  function syncCardStates() {
    if (elCardCut && elCutEn) elCardCut.classList.toggle("is-off", !elCutEn.checked && !(elBleedEn && elBleedEn.checked));
    if (elCardCrease && elCreaseEn) elCardCrease.classList.toggle("is-off", !elCreaseEn.checked);
  }

  function getPayload() {
    return {
      scope: elScope ? elScope.value : "auto",
      unit: currentUnit,
      strokePt: elStrokePt ? (parseFloat(elStrokePt.value) || 0.25) : 0.25,
      lockLayer: elLock ? elLock.checked : true,
      cutEnabled: elCutEn ? elCutEn.checked : true,
      cutStyle: elCutStyle ? elCutStyle.value : "bracket",
      cutColor: elCutColor ? elCutColor.value : "registration",
      cutX: elCutX ? Math.max(1, parseInt(elCutX.value, 10) || 1) : 1,
      cutY: elCutY ? Math.max(1, parseInt(elCutY.value, 10) || 1) : 1,
      cutGap: elCutGap ? (parseFloat(elCutGap.value) || 0) : 0,
      cutLen: elCutLen ? (parseFloat(elCutLen.value) || 5) : 5,
      cutOffset: elCutOff ? (parseFloat(elCutOff.value) || 0) : 3,
      bleedEnabled: elBleedEn ? elBleedEn.checked : false,
      bleed: elBleedVal ? (parseFloat(elBleedVal.value) || 0) : 3,
      bleedGuide: elBleedGuide ? elBleedGuide.checked : true,
      creaseEnabled: elCreaseEn ? elCreaseEn.checked : false,
      creaseStyle: elCreaseStyle ? elCreaseStyle.value : "ticks",
      creaseDash: elCreaseDash ? elCreaseDash.value : "dotted",
      creaseColor: elCreaseColor ? elCreaseColor.value : "spot",
      creases: creases,
      cmykBadges: elCmykBadges ? elCmykBadges.value : "4corners",
      smartPlates: elSmartPlates ? elSmartPlates.checked : true,
      gripperEnabled: elGripperEn ? elGripperEn.checked : true,
      gripperEdge: elGripperEdge ? elGripperEdge.value : "bottom",
      centerCross: elCenterCross ? elCenterCross.checked : true,
      regEnabled: elTargetEn ? elTargetEn.checked : false,
      regPlace: elTargetPlace ? elTargetPlace.value : "4sides",
      regSize: elTargetSize ? (parseFloat(elTargetSize.value) || 3.5) : 3.5,
      barEnabled: elBarEn ? elBarEn.checked : false,
      barEdge: elBarEdge ? elBarEdge.value : "top",
      barStyle: elBarStyle ? elBarStyle.value : "cmyk_tints",
      slugEnabled: elSlugEn ? elSlugEn.checked : true,
      slugEdge: elSlugEdge ? elSlugEdge.value : "bottom",
      slugNote: elSlugNote ? elSlugNote.value.trim() : "Details/instructions for the press.",
      slugMeta: elSlugMeta ? elSlugMeta.checked : false
    };
  }

  /* ========================================================================
   * LIVE SVG BLUEPRINT PREVIEW (MATCHES PRESS REFERENCE)
   * ====================================================================== */
  function renderPreview() {
    syncCardStates();
    if (!elPreviewBox) return;
    var p = getPayload();
    var ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 220 136");
    svg.setAttribute("class", "reg-preview-svg");

    var L = 32, T = 22, W = 156, H = 90, R = L + W, B = T + H;
    var gap = 4, len = 8;

    function addLine(x1, y1, x2, y2, stroke, sw, dash) {
      var l = document.createElementNS(ns, "line");
      l.setAttribute("x1", String(x1)); l.setAttribute("y1", String(y1));
      l.setAttribute("x2", String(x2)); l.setAttribute("y2", String(y2));
      l.setAttribute("stroke", stroke); l.setAttribute("stroke-width", String(sw || 1));
      if (dash) l.setAttribute("stroke-dasharray", dash);
      svg.appendChild(l);
    }

    function addBracket(x, y, dx, dy) {
      var poly = document.createElementNS(ns, "polyline");
      poly.setAttribute("points", (x + dx * len) + "," + y + " " + x + "," + y + " " + x + "," + (y + dy * len));
      poly.setAttribute("fill", "none"); poly.setAttribute("stroke", "#d8d8d8"); poly.setAttribute("stroke-width", "1.1");
      svg.appendChild(poly);
    }

    function addCmykStack(cx, yTop) {
      var cols = ["#00aeef", "#ec008c", "#fff200", "#111111"];
      for (var i = 0; i < 4; i++) {
        var r = document.createElementNS(ns, "rect");
        r.setAttribute("x", String(cx - 2.5)); r.setAttribute("y", String(yTop + i * 5.2));
        r.setAttribute("width", "5"); r.setAttribute("height", "4.4"); r.setAttribute("rx", "1");
        r.setAttribute("fill", cols[i]); r.setAttribute("stroke", "#666"); r.setAttribute("stroke-width", "0.5");
        svg.appendChild(r);
      }
    }

    function addBullseye(cx, cy) {
      var c = document.createElementNS(ns, "circle");
      c.setAttribute("cx", String(cx)); c.setAttribute("cy", String(cy)); c.setAttribute("r", "3");
      c.setAttribute("fill", "none"); c.setAttribute("stroke", "#f26711"); c.setAttribute("stroke-width", "0.9");
      svg.appendChild(c);
      addLine(cx - 4.5, cy, cx + 4.5, cy, "#f26711", 0.8);
      addLine(cx, cy - 4.5, cx, cy + 4.5, "#f26711", 0.8);
    }

    // Bleed box
    if (p.bleedEnabled && p.bleed > 0) {
      var br = document.createElementNS(ns, "rect");
      br.setAttribute("x", String(L - 3)); br.setAttribute("y", String(T - 3));
      br.setAttribute("width", String(W + 6)); br.setAttribute("height", String(H + 6));
      br.setAttribute("fill", "none"); br.setAttribute("stroke", "#00aeef");
      br.setAttribute("stroke-width", "0.75"); br.setAttribute("stroke-dasharray", "3,2");
      svg.appendChild(br);
    }

    // Trim rect
    var art = document.createElementNS(ns, "rect");
    art.setAttribute("x", String(L)); art.setAttribute("y", String(T));
    art.setAttribute("width", String(W)); art.setAttribute("height", String(H));
    art.setAttribute("fill", "rgba(255,255,255,0.05)");
    art.setAttribute("stroke", p.cutEnabled && p.cutStyle === "full_box" ? "#e4e4e4" : "rgba(160,160,160,0.35)");
    art.setAttribute("stroke-width", "0.9");
    svg.appendChild(art);

    var hasBotG = p.gripperEnabled && p.gripperEdge === "bottom";
    var hasTopG = p.gripperEnabled && p.gripperEdge === "top";

    // Cut marks + X x Y grid
    if (p.cutEnabled) {
      var col = "#d8d8d8";
      if (p.cutStyle === "bracket") {
        addBracket(L - gap, T - gap, -1, -1);
        addBracket(R + gap, T - gap, 1, -1);
        addBracket(L - gap, B + gap, -1, 1);
        addBracket(R + gap, B + gap, 1, 1);
      } else {
        addLine(L - gap - len, T, L - gap, T, col, 1); addLine(L, T - gap - len, L, T - gap, col, 1);
        addLine(R + gap, T, R + gap + len, T, col, 1); addLine(R, T - gap - len, R, T - gap, col, 1);
        addLine(L - gap - len, B, L - gap, B, col, 1); addLine(L, B + gap, L, B + gap + len, col, 1);
        addLine(R + gap, B, R + gap + len, B, col, 1); addLine(R, B + gap, R, B + gap + len, col, 1);
      }

      var cx = Math.min(12, p.cutX);
      var cy = Math.min(12, p.cutY);
      for (var i = 1; i < cx; i++) {
        var x = L + (W * i) / cx;
        var isMid = Math.abs(x - (L + W / 2)) < 2;
        if (!(hasTopG && isMid)) addLine(x, T - gap - len, x, T - gap, col, 0.9);
        if (!(hasBotG && isMid)) addLine(x, B + gap, x, B + gap + len, col, 0.9);
      }
      for (var j = 1; j < cy; j++) {
        var y = T + (H * j) / cy;
        addLine(L - gap - len, y, L - gap, y, col, 0.9);
        addLine(R + gap, y, R + gap + len, y, col, 0.9);
      }
    }

    // 4-Corner CMYK Badges
    if (p.cmykBadges !== "off") {
      if (p.cmykBadges === "4corners" || p.cmykBadges === "top2") {
        addCmykStack(L - 7, T + 2); addCmykStack(R + 7, T + 2);
      }
      if (p.cmykBadges === "4corners" || p.cmykBadges === "bottom2") {
        addCmykStack(L - 7, B - 22); addCmykStack(R + 7, B - 22);
      }
    }

    // Center Crosshair (+)
    if (p.centerCross) {
      addLine(L + W / 2 - 5, T + H / 2, L + W / 2 + 5, T + H / 2, "#e4e4e4", 0.9);
      addLine(L + W / 2, T + H / 2 - 5, L + W / 2, T + H / 2 + 5, "#e4e4e4", 0.9);
    }

    // G ▼ P Gripper Mark
    if (p.gripperEnabled) {
      var gy = hasTopG ? (T - 8) : (B + 8);
      var gx = L + W / 2;
      addLine(gx - 22, gy, gx + 22, gy, "#e4e4e4", 1);
      var gt = document.createElementNS(ns, "text");
      gt.setAttribute("x", String(gx)); gt.setAttribute("y", String(hasTopG ? (gy - 2) : (gy + 8)));
      gt.setAttribute("text-anchor", "middle"); gt.setAttribute("font-size", "7"); gt.setAttribute("fill", "#e4e4e4");
      gt.textContent = hasTopG ? "G ▲ P" : "G ▼ P";
      svg.appendChild(gt);
    }

    // Creases (Dotted / Dashed)
    if (p.creaseEnabled && p.creases.length > 0) {
      var crCol = (p.creaseColor === "cyan") ? "#00aeef" : (p.creaseColor === "registration" ? "#e4e4e4" : "#ec008c");
      var dStr = (p.creaseDash === "dotted") ? "1.2,2" : ((p.creaseDash === "long") ? "5,2.5" : "3,2");
      for (var k = 0; k < p.creases.length; k++) {
        var cr = p.creases[k];
        var frac = (cr.mode === "pct") ? (Math.max(0, Math.min(100, Number(cr.val) || 0)) / 100) : 0.5;
        if (cr.axis === "V") {
          var vx = L + W * frac;
          if (p.creaseStyle !== "dashed") {
            addLine(vx, T - gap - len, vx, T - gap, crCol, 1.1, dStr);
            addLine(vx, B + gap, vx, B + gap + len, crCol, 1.1, dStr);
          }
          if (p.creaseStyle !== "ticks") addLine(vx, T, vx, B, crCol, 1, dStr);
        } else {
          var hy = T + H * frac;
          if (p.creaseStyle !== "dashed") {
            addLine(L - gap - len, hy, L - gap, hy, crCol, 1.1, dStr);
            addLine(R + gap, hy, R + gap + len, hy, crCol, 1.1, dStr);
          }
          if (p.creaseStyle !== "ticks") addLine(L, hy, R, hy, crCol, 1, dStr);
        }
      }
    }

    // Optional Bullseyes
    if (p.regEnabled) {
      var rp = p.regPlace;
      if (rp === "4sides" || rp === "all8" || rp === "tb") {
        if (!hasTopG) addBullseye((L + R) / 2, T - 10);
        if (!hasBotG) addBullseye((L + R) / 2, B + 10);
      }
      if (rp === "4sides" || rp === "all8" || rp === "lr") {
        addBullseye(L - 12, (T + B) / 2); addBullseye(R + 12, (T + B) / 2);
      }
    }

    // Press details indicator
    if (p.slugEnabled) {
      var sy = (p.slugEdge === "top") ? 13 : (B + 12);
      addLine(L + 2, sy, L + 54, sy, "#888", 1.8);
    }

    elPreviewBox.innerHTML = "";
    elPreviewBox.appendChild(svg);

    if (elLiveSummary) {
      var parts = [];
      if (p.cutEnabled) parts.push("Cut " + p.cutX + "×" + p.cutY);
      if (p.cmykBadges !== "off") parts.push((p.smartPlates ? "Auto Plates" : "CMYK") + "(" + p.cmykBadges + ")");
      if (p.gripperEnabled) parts.push("G▼P");
      if (p.centerCross) parts.push("+");
      if (p.creaseEnabled && p.creases.length) parts.push(p.creases.length + " Crease");
      elLiveSummary.textContent = parts.length ? parts.join(" · ") : "No marks enabled";
    }
  }

  function schedulePreview() {
    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(renderPreview, 60);
  }

  function applyPreset(key) {
    var pr = REG_PRESETS[key];
    if (!pr) return;
    if (elScope) { elScope.value = pr.scope; if (elScope._syncCustomTrigger) elScope._syncCustomTrigger(); }
    if (elCutEn) elCutEn.checked = pr.cutEn;
    if (elCutStyle) { elCutStyle.value = pr.cutStyle; if (elCutStyle._syncCustomTrigger) elCutStyle._syncCustomTrigger(); }
    if (elCutX) elCutX.value = String(pr.cutX);
    if (elCutY) elCutY.value = String(pr.cutY);
    if (elCutGap) elCutGap.value = String(fromPt(toPt(pr.cutGapMm, "mm"), currentUnit));
    if (elBleedEn) elBleedEn.checked = pr.bleedEn;
    if (elBleedVal) elBleedVal.value = String(fromPt(toPt(pr.bleedMm, "mm"), currentUnit));
    if (elCreaseEn) elCreaseEn.checked = pr.creaseEn;
    if (pr.creaseStyle && elCreaseStyle) { elCreaseStyle.value = pr.creaseStyle; if (elCreaseStyle._syncCustomTrigger) elCreaseStyle._syncCustomTrigger(); }
    if (pr.creaseDash && elCreaseDash) { elCreaseDash.value = pr.creaseDash; if (elCreaseDash._syncCustomTrigger) elCreaseDash._syncCustomTrigger(); }
    creases = pr.creases.map(function (c) { return { axis: c.axis, mode: c.mode, val: c.val }; });
    if (elCmykBadges && pr.cmykBadges) { elCmykBadges.value = pr.cmykBadges; if (elCmykBadges._syncCustomTrigger) elCmykBadges._syncCustomTrigger(); }
    if (elGripperEn) elGripperEn.checked = !!pr.gripperEn;
    if (elGripperEdge && pr.gripperEdge) { elGripperEdge.value = pr.gripperEdge; if (elGripperEdge._syncCustomTrigger) elGripperEdge._syncCustomTrigger(); }
    if (elCenterCross) elCenterCross.checked = !!pr.centerCross;
    if (elTargetEn) elTargetEn.checked = !!pr.regEn;
    if (elTargetPlace) { elTargetPlace.value = pr.regPlace; if (elTargetPlace._syncCustomTrigger) elTargetPlace._syncCustomTrigger(); }
    if (elBarEn) elBarEn.checked = !!pr.barEn;
    if (elBarEdge) { elBarEdge.value = pr.barEdge; if (elBarEdge._syncCustomTrigger) elBarEdge._syncCustomTrigger(); }
    if (elSlugEn) elSlugEn.checked = !!pr.slugEn;
    saveCreases();
    renderCreases();
    renderPreview();
    showToast("Preset: " + pr.label, "idle");
  }

  function init() {
    loadCreases();

    if (typeof bridge.initPersistedControls === "function") {
      bridge.initPersistedControls([
        "reg-scope", "reg-unit", "reg-stroke-pt", "reg-lock",
        "reg-cut-en", "reg-cut-style", "reg-cut-color", "reg-cut-x", "reg-cut-y", "reg-cut-gap", "reg-cut-len", "reg-cut-off",
        "reg-bleed-en", "reg-bleed-val", "reg-bleed-guide",
        "reg-crease-en", "reg-crease-style", "reg-crease-dash", "reg-crease-color",
        "reg-cmyk-badges", "reg-smart-plates", "reg-gripper-en", "reg-gripper-edge", "reg-center-cross",
        "reg-target-en", "reg-target-place", "reg-target-size",
        "reg-bar-en", "reg-bar-edge", "reg-bar-style",
        "reg-slug-en", "reg-slug-edge", "reg-slug-note", "reg-slug-meta"
      ]);
    }

    if (elUnit) {
      var userPickedRegUnit = false;
      currentUnit = elUnit.value || "mm";
      elUnit.addEventListener("change", function () {
        userPickedRegUnit = true;
        switchUnit(elUnit.value);
      });
      window.addEventListener("artis:docUnit", function (e) {
        var d = e && e.detail;
        if (!d || !d.unit) return;
        if (d.changed) userPickedRegUnit = false;
        if (userPickedRegUnit) return;
        var mapped = (d.unit === "px") ? "pt" : d.unit;
        if (mapped !== currentUnit && (mapped === "mm" || mapped === "in" || mapped === "cm" || mapped === "pt")) {
          switchUnit(mapped);
          elUnit.value = mapped;
          if (elUnit._syncCustomTrigger) elUnit._syncCustomTrigger();
        }
      });
    }

    presetBtns.forEach(function (b) {
      b.addEventListener("click", function () { applyPreset(b.getAttribute("data-reg-preset")); });
    });

    [
      elScope, elCutEn, elCutStyle, elCutColor, elBleedEn, elBleedGuide,
      elCreaseEn, elCreaseStyle, elCreaseDash, elCreaseColor,
      elCmykBadges, elSmartPlates, elGripperEn, elGripperEdge, elCenterCross,
      elTargetEn, elTargetPlace, elBarEn, elBarEdge, elBarStyle, elSlugEn, elSlugEdge, elSlugMeta
    ].forEach(function (el) {
      if (el) el.addEventListener("change", renderPreview);
    });

    [elStrokePt, elCutX, elCutY, elCutGap, elCutLen, elCutOff, elBleedVal, elTargetSize, elSlugNote].forEach(function (el) {
      if (el) el.addEventListener("input", schedulePreview);
    });

    if (btnCenterV) {
      btnCenterV.addEventListener("click", function () {
        creases = [{ axis: "V", mode: "pct", val: 50 }];
        saveCreases(); renderCreases(); renderPreview();
      });
    }
    if (btnCenterH) {
      btnCenterH.addEventListener("click", function () {
        creases = [{ axis: "H", mode: "pct", val: 50 }];
        saveCreases(); renderCreases(); renderPreview();
      });
    }
    if (btnTriV) {
      btnTriV.addEventListener("click", function () {
        creases = [{ axis: "V", mode: "pct", val: 33.33 }, { axis: "V", mode: "pct", val: 66.67 }];
        saveCreases(); renderCreases(); renderPreview();
      });
    }
    if (btnFromSel) {
      btnFromSel.addEventListener("click", function () {
        evalHost("Artis_Reg_creasesFromSelection", [currentUnit], btnFromSel, function (res) {
          if (res.data && res.data.creases && res.data.creases.length) {
            creases = res.data.creases;
            saveCreases(); renderCreases(); renderPreview();
          }
        });
      });
    }
    if (btnCreaseClear) {
      btnCreaseClear.addEventListener("click", function () {
        creases = []; saveCreases(); renderCreases(); renderPreview();
      });
    }
    if (btnCreaseAdd) {
      btnCreaseAdd.addEventListener("click", function () {
        var val = parseFloat(elCreasePos ? elCreasePos.value : "50");
        if (isNaN(val)) return;
        creases.push({
          axis: elCreaseAxis ? elCreaseAxis.value : "V",
          mode: elCreaseMode ? elCreaseMode.value : "pct",
          val: val
        });
        saveCreases(); renderCreases(); renderPreview();
      });
    }

    if (btnApply) btnApply.addEventListener("click", function () { evalHost("Artis_Reg_apply", [getPayload()], btnApply); });
    if (btnToggle) btnToggle.addEventListener("click", function () { evalHost("Artis_Reg_toggle", [], btnToggle); });
    if (btnClear) btnClear.addEventListener("click", function () { evalHost("Artis_Reg_clear", [], btnClear); });

    renderCreases();
    renderPreview();
  }

  init();
})();
