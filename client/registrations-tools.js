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
  var elOutlineText = document.getElementById("reg-outline-text");
  var elReplaceTarget = document.getElementById("reg-replace-target");
  var elLock = document.getElementById("reg-lock");

  var elCustomPreset = document.getElementById("reg-custom-preset");
  var btnPresetSave = document.getElementById("btn-reg-preset-save");
  var btnPresetDel = document.getElementById("btn-reg-preset-del");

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
  var elBleedSub = document.getElementById("reg-bleed-sub");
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
  var elGripperSub = document.getElementById("reg-gripper-sub");
  var elGripperEdge = document.getElementById("reg-gripper-edge");
  var elCenterCross = document.getElementById("reg-center-cross");
  var elSideLay = document.getElementById("reg-sidelay");
  var elTargetEn = document.getElementById("reg-target-en");
  var elTargetSub = document.getElementById("reg-target-sub");
  var elTargetPlace = document.getElementById("reg-target-place");
  var elTargetSize = document.getElementById("reg-target-size");
  var elBarEn = document.getElementById("reg-bar-en");
  var elBarSub = document.getElementById("reg-bar-sub");
  var elBarEdge = document.getElementById("reg-bar-edge");
  var elBarStyle = document.getElementById("reg-bar-style");
  var elSlugEn = document.getElementById("reg-slug-en");
  var elSlugSub = document.getElementById("reg-slug-sub");
  var elSlugEdge = document.getElementById("reg-slug-edge");
  var elSlugNote = document.getElementById("reg-slug-note");
  var elSlugMeta = document.getElementById("reg-slug-meta");

  var elPreviewBox = document.getElementById("reg-preview-box");
  var elLiveSummary = document.getElementById("reg-live-summary");
  var btnApply = document.getElementById("btn-reg-apply");
  var btnToggle = document.getElementById("btn-reg-toggle");
  var btnClearTarget = document.getElementById("btn-reg-clear-target");
  var btnClear = document.getElementById("btn-reg-clear");
  var presetBtns = Array.prototype.slice.call(document.querySelectorAll("[data-reg-preset]"));

  var currentUnit = "mm";
  var userPickedRegUnit = false;
  var creases = [];
  var CREASE_KEY = "artis_reg_creases";
  var CUSTOM_PRESETS_KEY = "artis_reg_custom_presets_v1";
  var previewTimer = null;

  var PERSISTED_IDS = [
    "reg-scope", "reg-unit", "reg-stroke-pt", "reg-outline-text", "reg-replace-target", "reg-lock",
    "reg-cut-en", "reg-cut-style", "reg-cut-color", "reg-cut-x", "reg-cut-y", "reg-cut-gap", "reg-cut-len", "reg-cut-off",
    "reg-bleed-en", "reg-bleed-val", "reg-bleed-guide",
    "reg-crease-en", "reg-crease-style", "reg-crease-dash", "reg-crease-color",
    "reg-crease-axis", "reg-crease-mode", "reg-crease-pos",
    "reg-cmyk-badges", "reg-smart-plates", "reg-gripper-en", "reg-gripper-edge", "reg-center-cross", "reg-sidelay",
    "reg-target-en", "reg-target-place", "reg-target-size",
    "reg-bar-en", "reg-bar-edge", "reg-bar-style",
    "reg-slug-en", "reg-slug-edge", "reg-slug-note", "reg-slug-meta"
  ];

  var REG_PRESETS = {
    press_standard: {
      label: "Press Standard (4×2 + CMYK + G▼P)",
      scope: "auto", cutEn: true, cutStyle: "bracket", cutX: 4, cutY: 2, cutGapMm: 0, markDistMm: 3,
      bleedEn: false, bleedMm: 3, creaseEn: false, creaseDash: "dotted", creases: [],
      cmykBadges: "4corners", gripperEn: true, gripperEdge: "bottom", centerCross: true,
      regEn: false, regPlace: "4sides", barEn: false, barEdge: "top", slugEn: true
    },
    gang_sheet: {
      label: "Gang Sheet 5×2",
      scope: "active", cutEn: true, cutStyle: "bracket", cutX: 5, cutY: 2, cutGapMm: 0, markDistMm: 3,
      bleedEn: true, bleedMm: 3, creaseEn: false, creaseDash: "dashed", creases: [],
      cmykBadges: "4corners", gripperEn: true, gripperEdge: "bottom", centerCross: true,
      regEn: false, regPlace: "4sides", barEn: false, barEdge: "top", slugEn: true
    },
    bifold: {
      label: "Bi-Fold Brochure",
      scope: "active", cutEn: true, cutStyle: "bracket", cutX: 1, cutY: 1, cutGapMm: 0, markDistMm: 3,
      bleedEn: true, bleedMm: 3, creaseEn: true, creaseStyle: "ticks", creaseDash: "dotted",
      creases: [{ axis: "V", mode: "pct", val: 50 }],
      cmykBadges: "4corners", gripperEn: true, gripperEdge: "bottom", centerCross: false,
      regEn: false, regPlace: "4sides", barEn: false, barEdge: "top", slugEn: true
    },
    trifold: {
      label: "Tri-Fold Brochure",
      scope: "active", cutEn: true, cutStyle: "bracket", cutX: 1, cutY: 1, cutGapMm: 0, markDistMm: 3,
      bleedEn: true, bleedMm: 3, creaseEn: true, creaseStyle: "ticks", creaseDash: "dotted",
      creases: [{ axis: "V", mode: "pct", val: 33.33 }, { axis: "V", mode: "pct", val: 66.67 }],
      cmykBadges: "4corners", gripperEn: true, gripperEdge: "bottom", centerCross: false,
      regEn: false, regPlace: "4sides", barEn: false, barEdge: "top", slugEn: true
    },
    packaging: {
      label: "Packaging / Box (All 8 Bullseyes)",
      scope: "auto", cutEn: true, cutStyle: "bracket", cutX: 1, cutY: 1, cutGapMm: 0, markDistMm: 3,
      bleedEn: true, bleedMm: 3, creaseEn: true, creaseStyle: "both", creaseDash: "dashed",
      creases: [{ axis: "V", mode: "pct", val: 50 }, { axis: "H", mode: "pct", val: 50 }],
      cmykBadges: "4corners", gripperEn: true, gripperEdge: "bottom", centerCross: true,
      regEn: true, regPlace: "all8", barEn: false, barEdge: "top", slugEn: true
    },
    sticker: {
      label: "Stickers (Each Selected)",
      scope: "each_selected", cutEn: true, cutStyle: "corners", cutX: 1, cutY: 1, cutGapMm: 0, markDistMm: 2,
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

  function roundForUnit(v, unit) {
    var factor = (unit === "in") ? 1000 : ((unit === "cm") ? 100 : 10);
    return Math.round(v * factor) / factor;
  }

  function fromPt(pt, unit) {
    var v = pt;
    if (unit === "mm") v = pt * (25.4 / 72);
    else if (unit === "cm") v = pt * (2.54 / 72);
    else if (unit === "in") v = pt / 72;
    return roundForUnit(v, unit);
  }

  var UNIT_INPUTS = [elCutGap, elCutLen, elCutOff, elBleedVal, elTargetSize];

  function persistEl(el) {
    if (!el) return;
    if (typeof bridge.savePersistedControl === "function") {
      bridge.savePersistedControl(el);
    }
  }

  function persistAllControls() {
    PERSISTED_IDS.forEach(function (id) {
      persistEl(document.getElementById(id));
    });
  }

  function switchUnit(newUnit) {
    if (newUnit === currentUnit) return;
    UNIT_INPUTS.forEach(function (inp) {
      if (!inp || inp.value === "") return;
      inp.value = String(fromPt(toPt(inp.value, currentUnit), newUnit));
      persistEl(inp);
    });
    if (elCreaseMode && elCreaseMode.value === "unit" && elCreasePos && elCreasePos.value !== "") {
      elCreasePos.value = String(fromPt(toPt(elCreasePos.value, currentUnit), newUnit));
      persistEl(elCreasePos);
    }
    creases.forEach(function (cr) {
      if (cr.mode === "unit") cr.val = fromPt(toPt(cr.val, currentUnit), newUnit);
    });
    currentUnit = newUnit;
    if (elUnit) {
      elUnit.value = newUnit;
      if (elUnit._syncCustomTrigger) elUnit._syncCustomTrigger();
      persistEl(elUnit);
    }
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
      empty.textContent = "No lines";
      elCreaseList.appendChild(empty);
      return;
    }
    var kindLabel = { spot: "Cr", perf: "Perf", diecut: "Die", registration: "Fold", cyan: "C" };
    creases.forEach(function (cr, idx) {
      var chip = document.createElement("span");
      chip.className = "preflight-chip";
      var kTag = cr.kind && kindLabel[cr.kind] ? (kindLabel[cr.kind] + " ") : "";
      var txt = document.createElement("span");
      txt.textContent = kTag + cr.axis + " @ " + cr.val + (cr.mode === "pct" ? "%" : currentUnit);
      var rm = document.createElement("button");
      rm.type = "button";
      rm.className = "preflight-chip-btn";
      rm.textContent = "×";
      rm.setAttribute("aria-label", "Remove line");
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
    if (elBleedSub && elBleedEn) elBleedSub.classList.toggle("reg-sub-off", !elBleedEn.checked);
    if (elGripperSub && elGripperEn) elGripperSub.classList.toggle("reg-sub-off", !elGripperEn.checked);
    if (elTargetSub && elTargetEn) elTargetSub.classList.toggle("reg-sub-off", !elTargetEn.checked);
    if (elBarSub && elBarEn) elBarSub.classList.toggle("reg-sub-off", !elBarEn.checked);
    if (elSlugSub && elSlugEn) elSlugSub.classList.toggle("reg-sub-off", !elSlugEn.checked);
  }

  function getPayload() {
    var markDistVal = elCutOff ? Math.max(0, parseFloat(elCutOff.value) || 0) : 3;
    return {
      scope: elScope ? elScope.value : "auto",
      unit: currentUnit,
      strokePt: elStrokePt ? (parseFloat(elStrokePt.value) || 0.25) : 0.25,
      outlineText: elOutlineText ? elOutlineText.checked : false,
      replaceTarget: elReplaceTarget ? elReplaceTarget.checked : true,
      lockLayer: elLock ? elLock.checked : true,
      cutEnabled: elCutEn ? elCutEn.checked : true,
      cutStyle: elCutStyle ? elCutStyle.value : "bracket",
      cutColor: elCutColor ? elCutColor.value : "registration",
      cutX: elCutX ? Math.max(1, parseInt(elCutX.value, 10) || 1) : 1,
      cutY: elCutY ? Math.max(1, parseInt(elCutY.value, 10) || 1) : 1,
      cutGap: elCutGap ? (parseFloat(elCutGap.value) || 0) : 0,
      cutLen: elCutLen ? (parseFloat(elCutLen.value) || 5) : 5,
      cutOffset: markDistVal,
      markDist: markDistVal,
      bleedEnabled: elBleedEn ? elBleedEn.checked : false,
      bleed: elBleedVal ? (parseFloat(elBleedVal.value) || 0) : 3,
      bleedGuide: elBleedGuide ? elBleedGuide.checked : true,
      creaseEnabled: elCreaseEn ? elCreaseEn.checked : false,
      creaseStyle: elCreaseStyle ? elCreaseStyle.value : "ticks",
      creaseDash: elCreaseDash ? elCreaseDash.value : "dashed",
      creaseColor: elCreaseColor ? elCreaseColor.value : "spot",
      creases: creases,
      cmykBadges: elCmykBadges ? elCmykBadges.value : "4corners",
      smartPlates: elSmartPlates ? elSmartPlates.checked : true,
      gripperEnabled: elGripperEn ? elGripperEn.checked : true,
      gripperEdge: elGripperEdge ? elGripperEdge.value : "bottom",
      centerCross: elCenterCross ? elCenterCross.checked : true,
      sideLay: elSideLay ? elSideLay.value : "off",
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
   * LIVE THEME-AWARE SVG BLUEPRINT PREVIEW (CRISP IN BOTH LIGHT & DARK!)
   * ====================================================================== */
  function renderPreview() {
    syncCardStates();
    if (!elPreviewBox) return;
    var p = getPayload();
    var isLight = (document.documentElement && document.documentElement.getAttribute("data-theme") === "light");
    var inkMain = isLight ? "#222428" : "#e2e4e8";
    var inkSub = isLight ? "#606670" : "#9aa0a8";
    var sheetFill = isLight ? "#ffffff" : "rgba(255,255,255,0.06)";
    var sheetStroke = isLight ? "rgba(0,0,0,0.22)" : "rgba(255,255,255,0.24)";

    var ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 220 136");
    svg.setAttribute("class", "reg-preview-svg");

    var L = 36, T = 24, W = 148, H = 86, R = L + W, B = T + H;
    // Reflect Mark Dist visually in preview (1..10px proportional to pt distance)
    var distPt = toPt(p.markDist, p.unit);
    var bleedPt = p.bleedEnabled ? toPt(p.bleed, p.unit) : 0;
    var effPt = p.bleedEnabled ? Math.max(distPt, bleedPt + 1.5) : distPt;
    var gap = Math.max(1.5, Math.min(9.5, 1.5 + effPt * 0.35));
    var len = 7.5;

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
      poly.setAttribute("fill", "none"); poly.setAttribute("stroke", inkMain); poly.setAttribute("stroke-width", "1.1");
      svg.appendChild(poly);
    }

    function addCmykStack(cx, yTop) {
      var cols = ["#00aeef", "#ec008c", "#fff200", "#111111"];
      for (var i = 0; i < 4; i++) {
        var r = document.createElementNS(ns, "rect");
        r.setAttribute("x", String(cx - 2.4)); r.setAttribute("y", String(yTop + i * 5.0));
        r.setAttribute("width", "4.8"); r.setAttribute("height", "4.2"); r.setAttribute("rx", "0.9");
        r.setAttribute("fill", cols[i]); r.setAttribute("stroke", inkMain); r.setAttribute("stroke-width", "0.45");
        svg.appendChild(r);
      }
    }

    function addBullseye(cx, cy) {
      var c = document.createElementNS(ns, "circle");
      c.setAttribute("cx", String(cx)); c.setAttribute("cy", String(cy)); c.setAttribute("r", "2.8");
      c.setAttribute("fill", "none"); c.setAttribute("stroke", "#e8650a"); c.setAttribute("stroke-width", "0.9");
      svg.appendChild(c);
      addLine(cx - 4.3, cy, cx + 4.3, cy, "#e8650a", 0.8);
      addLine(cx, cy - 4.3, cx, cy + 4.3, "#e8650a", 0.8);
    }

    // Bleed box
    if (p.bleedEnabled && p.bleed > 0) {
      var bPad = Math.max(2, Math.min(gap - 0.8, 3.5));
      var br = document.createElementNS(ns, "rect");
      br.setAttribute("x", String(L - bPad)); br.setAttribute("y", String(T - bPad));
      br.setAttribute("width", String(W + bPad * 2)); br.setAttribute("height", String(H + bPad * 2));
      br.setAttribute("fill", "none"); br.setAttribute("stroke", "#0099d6");
      br.setAttribute("stroke-width", "0.8"); br.setAttribute("stroke-dasharray", "3,2");
      svg.appendChild(br);
    }

    // Trim / Paper sheet rect
    var art = document.createElementNS(ns, "rect");
    art.setAttribute("x", String(L)); art.setAttribute("y", String(T));
    art.setAttribute("width", String(W)); art.setAttribute("height", String(H));
    art.setAttribute("fill", sheetFill);
    art.setAttribute("stroke", p.cutEnabled && p.cutStyle === "full_box" ? inkMain : sheetStroke);
    art.setAttribute("stroke-width", "0.9");
    svg.appendChild(art);

    var hasBotG = p.gripperEnabled && p.gripperEdge === "bottom";
    var hasTopG = p.gripperEnabled && p.gripperEdge === "top";

    // Cut marks + X x Y grid
    if (p.cutEnabled) {
      if (p.cutStyle === "bracket") {
        addBracket(L - gap, T - gap, -1, -1);
        addBracket(R + gap, T - gap, 1, -1);
        addBracket(L - gap, B + gap, -1, 1);
        addBracket(R + gap, B + gap, 1, 1);
      } else {
        addLine(L - gap - len, T, L - gap, T, inkMain, 1); addLine(L, T - gap - len, L, T - gap, inkMain, 1);
        addLine(R + gap, T, R + gap + len, T, inkMain, 1); addLine(R, T - gap - len, R, T - gap, inkMain, 1);
        addLine(L - gap - len, B, L - gap, B, inkMain, 1); addLine(L, B + gap, L, B + gap + len, inkMain, 1);
        addLine(R + gap, B, R + gap + len, B, inkMain, 1); addLine(R, B + gap, R, B + gap + len, inkMain, 1);
      }

      var cx = Math.min(12, p.cutX);
      var cy = Math.min(12, p.cutY);
      for (var i = 1; i < cx; i++) {
        var x = L + (W * i) / cx;
        var isMid = Math.abs(x - (L + W / 2)) < 2;
        if (!(hasTopG && isMid)) addLine(x, T - gap - len, x, T - gap, inkMain, 0.9);
        if (!(hasBotG && isMid)) addLine(x, B + gap, x, B + gap + len, inkMain, 0.9);
      }
      for (var j = 1; j < cy; j++) {
        var y = T + (H * j) / cy;
        addLine(L - gap - len, y, L - gap, y, inkMain, 0.9);
        addLine(R + gap, y, R + gap + len, y, inkMain, 0.9);
      }
    }

    // 4-Corner CMYK Badges aligned with Mark Dist
    if (p.cmykBadges !== "off") {
      var bxOff = gap + (p.cutEnabled ? (len * 0.5) : 4);
      if (p.cmykBadges === "4corners" || p.cmykBadges === "top2") {
        addCmykStack(L - bxOff, T + 2); addCmykStack(R + bxOff, T + 2);
      }
      if (p.cmykBadges === "4corners" || p.cmykBadges === "bottom2") {
        addCmykStack(L - bxOff, B - 21); addCmykStack(R + bxOff, B - 21);
      }
    }

    // Center Crosshair (+)
    if (p.centerCross) {
      addLine(L + W / 2 - 5, T + H / 2, L + W / 2 + 5, T + H / 2, inkMain, 0.9);
      addLine(L + W / 2, T + H / 2 - 5, L + W / 2, T + H / 2 + 5, inkMain, 0.9);
    }

    // G ▼ P Gripper Mark aligned on Mark Dist band
    if (p.gripperEnabled) {
      var gy = hasTopG ? (T - gap) : (B + gap);
      var gx = L + W / 2;
      addLine(gx - 20, gy, gx + 20, gy, inkMain, 1);
      var gt = document.createElementNS(ns, "text");
      gt.setAttribute("x", String(gx)); gt.setAttribute("y", String(hasTopG ? (gy - 2.5) : (gy + 7.5)));
      gt.setAttribute("text-anchor", "middle"); gt.setAttribute("font-size", "6.8");
      gt.setAttribute("font-weight", "700"); gt.setAttribute("fill", inkMain);
      gt.textContent = hasTopG ? "G ▲ P" : "G ▼ P";
      svg.appendChild(gt);
    }

    // Side-Lay Guide preview (Left / Right bar + inward triangle)
    if (p.sideLay === "left" || p.sideLay === "right") {
      var isLL = (p.sideLay === "left");
      var slY = hasTopG ? (T + H * 0.30) : (B - H * 0.30);
      var slX = isLL ? (L - gap - 3.5) : (R + gap + 1.5);
      var slR = document.createElementNS(ns, "rect");
      slR.setAttribute("x", String(slX)); slR.setAttribute("y", String(slY - 5));
      slR.setAttribute("width", "2.2"); slR.setAttribute("height", "10");
      slR.setAttribute("fill", inkMain);
      svg.appendChild(slR);
      var tri = document.createElementNS(ns, "polygon");
      var tx0 = isLL ? (slX - 0.8) : (slX + 3.0);
      var tx1 = isLL ? (slX - 4.0) : (slX + 6.2);
      tri.setAttribute("points", tx0 + "," + slY + " " + tx1 + "," + (slY - 2.4) + " " + tx1 + "," + (slY + 2.4));
      tri.setAttribute("fill", inkMain);
      svg.appendChild(tri);
    }

    // Finishing lines (Crease / Perf / Die-Cut / Fold — each rendered in its true color & dash!)
    if (p.creaseEnabled && p.creases.length > 0) {
      var defDashStr = (p.creaseDash === "dotted") ? "1.2,2" : ((p.creaseDash === "long") ? "5,2.5" : "3,2");
      var maxUnitV = 0, maxUnitH = 0;
      for (var m0 = 0; m0 < p.creases.length; m0++) {
        if (p.creases[m0].mode === "unit") {
          var mv = Math.max(0, Number(p.creases[m0].val) || 0);
          if (p.creases[m0].axis === "V" && mv > maxUnitV) maxUnitV = mv;
          if (p.creases[m0].axis === "H" && mv > maxUnitH) maxUnitH = mv;
        }
      }
      var refSpanV = Math.max(toPt(210, "mm"), toPt(maxUnitV, p.unit) * 1.25);
      var refSpanH = Math.max(toPt(297, "mm"), toPt(maxUnitH, p.unit) * 1.25);

      for (var k = 0; k < p.creases.length; k++) {
        var cr = p.creases[k];
        var lk = cr.kind || p.creaseColor || "spot";
        var crCol = (lk === "perf" || lk === "cyan") ? "#0099d6" : ((lk === "diecut") ? "#d92b2b" : ((lk === "registration") ? inkMain : "#e0007a"));
        var dStr = (lk === "diecut") ? null : ((lk === "perf") ? "1.2,2" : defDashStr);
        var frac;
        if (cr.mode === "pct") {
          frac = Math.max(0.02, Math.min(0.98, (Number(cr.val) || 0) / 100));
        } else {
          var cPt = toPt(cr.val, p.unit);
          frac = Math.max(0.08, Math.min(0.92, cPt / (cr.axis === "V" ? refSpanV : refSpanH)));
        }
        if (cr.axis === "V") {
          var vx = L + W * frac;
          var hitMid = Math.abs(vx - (L + W / 2)) < 2;
          if (p.creaseStyle !== "dashed") {
            if (!(hasTopG && hitMid)) addLine(vx, T - gap - len, vx, T - gap, crCol, 1.1, dStr);
            if (!(hasBotG && hitMid)) addLine(vx, B + gap, vx, B + gap + len, crCol, 1.1, dStr);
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
      var bOff = gap + len * 0.7;
      if (rp === "4sides" || rp === "all8" || rp === "tb") {
        if (!hasTopG) addBullseye((L + R) / 2, T - bOff);
        if (!hasBotG) addBullseye((L + R) / 2, B + bOff);
      }
      if (rp === "4sides" || rp === "all8" || rp === "lr") {
        addBullseye(L - bOff - 3, (T + B) / 2); addBullseye(R + bOff + 3, (T + B) / 2);
      }
      if (rp === "4corners" || rp === "all8") {
        addBullseye(L - bOff - 4, T - bOff - 2); addBullseye(R + bOff + 4, T - bOff - 2);
        addBullseye(L - bOff - 4, B + bOff + 2); addBullseye(R + bOff + 4, B + bOff + 2);
      }
    }

    // Color Bar preview indicator
    if (p.barEnabled) {
      var barCols = ["#00aeef", "#ec008c", "#fff200", "#111111"];
      var isVert = (p.barEdge === "left" || p.barEdge === "right");
      for (var bi = 0; bi < 8; bi++) {
        var brRect = document.createElementNS(ns, "rect");
        if (!isVert) {
          var barY = (p.barEdge === "top") ? Math.max(2, T - gap - len - 5) : Math.min(130, B + gap + len + 2);
          brRect.setAttribute("x", String(L + 10 + bi * 6)); brRect.setAttribute("y", String(barY));
          brRect.setAttribute("width", "5.5"); brRect.setAttribute("height", "3.2");
        } else {
          var barX = (p.barEdge === "left") ? Math.max(2, L - gap - len - 6) : Math.min(214, R + gap + len + 2);
          brRect.setAttribute("x", String(barX)); brRect.setAttribute("y", String(T + 10 + bi * 6));
          brRect.setAttribute("width", "3.2"); brRect.setAttribute("height", "5.5");
        }
        brRect.setAttribute("fill", barCols[bi % 4]);
        svg.appendChild(brRect);
      }
    }

    // Press details indicator (aligned cleanly with Mark Dist band, clamped left of G▼P)
    if (p.slugEnabled) {
      var sy = (p.slugEdge === "top") ? (T - gap - 3.5) : (B + gap + 5);
      addLine(L + 3, sy, L + 44, sy, inkSub, 1.8);
    }

    elPreviewBox.innerHTML = "";
    elPreviewBox.appendChild(svg);

    if (elLiveSummary) {
      var parts = [];
      if (p.cutEnabled) parts.push("Cut " + p.cutX + "×" + p.cutY);
      parts.push("Dist " + p.markDist + p.unit);
      if (p.cmykBadges !== "off") parts.push((p.smartPlates ? "Auto" : "CMYK") + "(" + p.cmykBadges + ")");
      if (p.gripperEnabled) parts.push("G▼P");
      if (p.sideLay !== "off") parts.push("Lay:" + (p.sideLay === "left" ? "L" : "R"));
      if (p.centerCross) parts.push("+");
      if (p.creaseEnabled && p.creases.length) parts.push(p.creases.length + " Line" + (p.creases.length === 1 ? "" : "s"));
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
    if (elCutOff && pr.markDistMm !== undefined) elCutOff.value = String(fromPt(toPt(pr.markDistMm, "mm"), currentUnit));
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
    persistAllControls();
    renderCreases();
    renderPreview();
    showToast("Preset: " + pr.label, "idle");
  }

  function getCustomPresets() {
    try {
      var raw = localStorage.getItem(CUSTOM_PRESETS_KEY);
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr)) return arr;
      }
    } catch (e) {}
    return [];
  }

  function refreshCustomPresets(selectedId) {
    if (!elCustomPreset) return;
    var list = getCustomPresets();
    elCustomPreset.innerHTML = '<option value="">Saved…</option>';
    list.forEach(function (pr) {
      var opt = document.createElement("option");
      opt.value = pr.id;
      opt.textContent = "★ " + pr.name;
      elCustomPreset.appendChild(opt);
    });
    if (selectedId) elCustomPreset.value = selectedId;
    if (elCustomPreset._syncCustomTrigger) elCustomPreset._syncCustomTrigger();
  }

  function applyFullSnapshot(d) {
    if (!d) return;
    if (d.unit && d.unit !== currentUnit) {
      currentUnit = d.unit;
      if (elUnit) { elUnit.value = d.unit; if (elUnit._syncCustomTrigger) elUnit._syncCustomTrigger(); }
    }
    var setSel = function (el, val) { if (el && val !== undefined) { el.value = String(val); if (el._syncCustomTrigger) el._syncCustomTrigger(); } };
    var setVal = function (el, val) { if (el && val !== undefined) el.value = String(val); };
    var setChk = function (el, val) { if (el && val !== undefined) el.checked = !!val; };
    setSel(elScope, d.scope); setVal(elStrokePt, d.strokePt); setChk(elOutlineText, d.outlineText);
    setChk(elReplaceTarget, d.replaceTarget); setChk(elLock, d.lockLayer);
    setChk(elCutEn, d.cutEnabled); setSel(elCutStyle, d.cutStyle); setSel(elCutColor, d.cutColor);
    setVal(elCutX, d.cutX); setVal(elCutY, d.cutY); setVal(elCutGap, d.cutGap); setVal(elCutLen, d.cutLen); setVal(elCutOff, d.markDist);
    setChk(elBleedEn, d.bleedEnabled); setVal(elBleedVal, d.bleed); setChk(elBleedGuide, d.bleedGuide);
    setChk(elCreaseEn, d.creaseEnabled); setSel(elCreaseStyle, d.creaseStyle); setSel(elCreaseDash, d.creaseDash); setSel(elCreaseColor, d.creaseColor);
    creases = Array.isArray(d.creases) ? d.creases.map(function (c) { return { axis: c.axis, mode: c.mode, val: c.val, kind: c.kind }; }) : [];
    setSel(elCmykBadges, d.cmykBadges); setChk(elSmartPlates, d.smartPlates);
    setChk(elGripperEn, d.gripperEnabled); setSel(elGripperEdge, d.gripperEdge);
    setChk(elCenterCross, d.centerCross); setSel(elSideLay, d.sideLay || "off");
    setChk(elTargetEn, d.regEnabled); setSel(elTargetPlace, d.regPlace); setVal(elTargetSize, d.regSize);
    setChk(elBarEn, d.barEnabled); setSel(elBarEdge, d.barEdge); setSel(elBarStyle, d.barStyle);
    setChk(elSlugEn, d.slugEnabled); setSel(elSlugEdge, d.slugEdge); setVal(elSlugNote, d.slugNote); setChk(elSlugMeta, d.slugMeta);
    saveCreases();
    persistAllControls();
    renderCreases();
    renderPreview();
  }

  function restoreDefaults() {
    userPickedRegUnit = false;
    if (typeof bridge.resetPersistedControls === "function") {
      bridge.resetPersistedControls(PERSISTED_IDS);
    }
    currentUnit = (elUnit && elUnit.value) ? elUnit.value : "mm";
    creases = [];
    try { localStorage.removeItem(CREASE_KEY); } catch (e) {}
    renderCreases();
    renderPreview();
    showToast("Restored Marks defaults", "idle");
  }

  function init() {
    loadCreases();

    if (typeof bridge.initPersistedControls === "function") {
      bridge.initPersistedControls(PERSISTED_IDS);
    }

    if (elUnit) {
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
        }
      });
    }

    if (elCreaseMode && elCreasePos) {
      elCreaseMode.addEventListener("change", function () {
        var v = parseFloat(elCreasePos.value);
        if (elCreaseMode.value === "pct") {
          if (isNaN(v) || v <= 0 || v >= 100) elCreasePos.value = "50";
        } else {
          if (isNaN(v) || v <= 0) elCreasePos.value = String(fromPt(toPt(50, "mm"), currentUnit));
        }
        persistEl(elCreasePos);
      });
    }

    presetBtns.forEach(function (b) {
      b.addEventListener("click", function () { applyPreset(b.getAttribute("data-reg-preset")); });
    });

    [
      elScope, elOutlineText, elReplaceTarget, elCutEn, elCutStyle, elCutColor, elBleedEn, elBleedGuide,
      elCreaseEn, elCreaseStyle, elCreaseDash, elCreaseColor,
      elCmykBadges, elSmartPlates, elGripperEn, elGripperEdge, elCenterCross, elSideLay,
      elTargetEn, elTargetPlace, elBarEn, elBarEdge, elBarStyle, elSlugEn, elSlugEdge, elSlugMeta
    ].forEach(function (el) {
      if (el) el.addEventListener("change", renderPreview);
    });

    refreshCustomPresets("");
    if (elCustomPreset) {
      elCustomPreset.addEventListener("change", function () {
        var id = elCustomPreset.value;
        if (!id) return;
        var list = getCustomPresets();
        for (var i = 0; i < list.length; i++) {
          if (list[i].id === id) {
            applyFullSnapshot(list[i].data);
            showToast("Loaded preset: " + list[i].name, "idle");
            break;
          }
        }
      });
    }
    if (btnPresetSave) {
      btnPresetSave.addEventListener("click", function () {
        var name = window.prompt("Save Marks preset name (e.g. Heidelberg 4C, Box Crease+Perf):");
        if (!name || !name.trim()) return;
        var list = getCustomPresets();
        var id = "m_" + Date.now();
        list.push({ id: id, name: name.trim(), data: getPayload() });
        try { localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(list)); } catch (e) {}
        refreshCustomPresets(id);
        showToast("Saved Marks preset: " + name.trim(), "ok");
      });
    }
    if (btnPresetDel) {
      btnPresetDel.addEventListener("click", function () {
        var id = elCustomPreset ? elCustomPreset.value : "";
        if (!id) { showToast("Select a saved preset to delete.", "warn"); return; }
        var list = getCustomPresets().filter(function (p) { return p.id !== id; });
        try { localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(list)); } catch (e) {}
        refreshCustomPresets("");
        showToast("Deleted saved Marks preset.", "ok");
      });
    }

    [elStrokePt, elCutX, elCutY, elCutGap, elCutLen, elCutOff, elBleedVal, elTargetSize, elSlugNote].forEach(function (el) {
      if (el) el.addEventListener("input", schedulePreview);
    });

    // Re-render preview cleanly when Light/Dark theme toggles
    window.addEventListener("storage", function (e) {
      if (e.key === "artis_theme_mode" || e.key === "artis_theme_resolved") renderPreview();
    });
    if (typeof MutationObserver !== "undefined" && document.documentElement) {
      new MutationObserver(function () { renderPreview(); }).observe(document.documentElement, {
        attributes: true, attributeFilter: ["data-theme"]
      });
    }

    if (btnCenterV) {
      btnCenterV.addEventListener("click", function () {
        if (elCreaseEn) { elCreaseEn.checked = true; persistEl(elCreaseEn); }
        creases = [{ axis: "V", mode: "pct", val: 50, kind: elCreaseColor ? elCreaseColor.value : "spot" }];
        saveCreases(); renderCreases(); renderPreview();
      });
    }
    if (btnCenterH) {
      btnCenterH.addEventListener("click", function () {
        if (elCreaseEn) { elCreaseEn.checked = true; persistEl(elCreaseEn); }
        creases = [{ axis: "H", mode: "pct", val: 50, kind: elCreaseColor ? elCreaseColor.value : "spot" }];
        saveCreases(); renderCreases(); renderPreview();
      });
    }
    if (btnTriV) {
      btnTriV.addEventListener("click", function () {
        if (elCreaseEn) { elCreaseEn.checked = true; persistEl(elCreaseEn); }
        var k = elCreaseColor ? elCreaseColor.value : "spot";
        creases = [{ axis: "V", mode: "pct", val: 33.33, kind: k }, { axis: "V", mode: "pct", val: 66.67, kind: k }];
        saveCreases(); renderCreases(); renderPreview();
      });
    }
    if (btnFromSel) {
      btnFromSel.addEventListener("click", function () {
        var sc = elScope ? elScope.value : "auto";
        evalHost("Artis_Reg_creasesFromSelection", [currentUnit, sc], btnFromSel, function (res) {
          if (res.data && res.data.creases && res.data.creases.length) {
            if (elCreaseEn) { elCreaseEn.checked = true; persistEl(elCreaseEn); }
            var k = elCreaseColor ? elCreaseColor.value : "spot";
            creases = res.data.creases.map(function (c) { return { axis: c.axis, mode: c.mode, val: c.val, kind: k }; });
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
        var mode = elCreaseMode ? elCreaseMode.value : "pct";
        var val = parseFloat(elCreasePos ? elCreasePos.value : "50");
        if (isNaN(val) || val <= 0) return;
        if (mode === "pct") val = Math.max(0.1, Math.min(99.9, val));
        if (elCreaseEn) { elCreaseEn.checked = true; persistEl(elCreaseEn); }
        creases.push({
          axis: elCreaseAxis ? elCreaseAxis.value : "V",
          mode: mode,
          val: val,
          kind: elCreaseColor ? elCreaseColor.value : "spot"
        });
        saveCreases(); renderCreases(); renderPreview();
      });
    }

    if (btnApply) btnApply.addEventListener("click", function () { evalHost("Artis_Reg_apply", [getPayload()], btnApply); });
    if (btnToggle) btnToggle.addEventListener("click", function () { evalHost("Artis_Reg_toggle", [], btnToggle); });
    if (btnClearTarget) {
      btnClearTarget.addEventListener("click", function () {
        evalHost("Artis_Reg_clear", [{ clearMode: "target", scope: elScope ? elScope.value : "auto" }], btnClearTarget);
      });
    }
    if (btnClear) btnClear.addEventListener("click", function () { evalHost("Artis_Reg_clear", [{ clearMode: "all" }], btnClear); });

    if (typeof bridge.registerTabReset === "function") {
      bridge.registerTabReset("registrations", restoreDefaults);
    }

    renderCreases();
    renderPreview();
  }

  init();
})();
