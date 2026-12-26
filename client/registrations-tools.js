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
  var elCreaseColor = document.getElementById("reg-crease-color");
  var elCreaseAxis = document.getElementById("reg-crease-axis");
  var elCreaseMode = document.getElementById("reg-crease-mode");
  var elCreasePos = document.getElementById("reg-crease-pos");
  var elCreaseList = document.getElementById("reg-crease-list");

  var btnCenterV = document.getElementById("btn-crease-center-v");
  var btnCenterH = document.getElementById("btn-crease-center-h");
  var btnTriV = document.getElementById("btn-crease-trifold");
  var btnCreaseClear = document.getElementById("btn-crease-clear");
  var btnCreaseAdd = document.getElementById("btn-crease-add");

  var elTargetEn = document.getElementById("reg-target-en");
  var elTargetPlace = document.getElementById("reg-target-place");
  var elTargetSize = document.getElementById("reg-target-size");
  var elBarEn = document.getElementById("reg-bar-en");
  var elBarEdge = document.getElementById("reg-bar-edge");
  var elBarStyle = document.getElementById("reg-bar-style");
  var elSlugEn = document.getElementById("reg-slug-en");
  var elSlugEdge = document.getElementById("reg-slug-edge");
  var elSlugNote = document.getElementById("reg-slug-note");

  var btnApply = document.getElementById("btn-reg-apply");
  var btnToggle = document.getElementById("btn-reg-toggle");
  var btnClear = document.getElementById("btn-reg-clear");

  var currentUnit = "mm";
  var creases = [{ axis: "V", mode: "pct", val: 50 }];
  var CREASE_KEY = "artis_reg_creases";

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
      var pt = toPt(inp.value, currentUnit);
      inp.value = String(fromPt(pt, newUnit));
    });
    if (elCreaseMode && elCreaseMode.value === "unit" && elCreasePos && elCreasePos.value !== "") {
      elCreasePos.value = String(fromPt(toPt(elCreasePos.value, currentUnit), newUnit));
    }
    creases.forEach(function (cr) {
      if (cr.mode === "unit") {
        cr.val = fromPt(toPt(cr.val, currentUnit), newUnit);
      }
    });
    currentUnit = newUnit;
    saveCreases();
    renderCreases();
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
      });
      chip.appendChild(txt);
      chip.appendChild(rm);
      elCreaseList.appendChild(chip);
    });
  }

  function getPayload() {
    return {
      scope: elScope ? elScope.value : "active",
      unit: currentUnit,
      strokePt: elStrokePt ? (parseFloat(elStrokePt.value) || 0.25) : 0.25,
      lockLayer: elLock ? elLock.checked : true,
      cutEnabled: elCutEn ? elCutEn.checked : true,
      cutStyle: elCutStyle ? elCutStyle.value : "corners",
      cutColor: elCutColor ? elCutColor.value : "registration",
      cutX: elCutX ? (parseInt(elCutX.value, 10) || 1) : 1,
      cutY: elCutY ? (parseInt(elCutY.value, 10) || 1) : 1,
      cutGap: elCutGap ? (parseFloat(elCutGap.value) || 0) : 0,
      cutLen: elCutLen ? (parseFloat(elCutLen.value) || 5) : 5,
      cutOffset: elCutOff ? (parseFloat(elCutOff.value) || 0) : 3,
      bleedEnabled: elBleedEn ? elBleedEn.checked : true,
      bleed: elBleedVal ? (parseFloat(elBleedVal.value) || 0) : 3,
      bleedGuide: elBleedGuide ? elBleedGuide.checked : true,
      creaseEnabled: elCreaseEn ? elCreaseEn.checked : true,
      creaseStyle: elCreaseStyle ? elCreaseStyle.value : "ticks",
      creaseColor: elCreaseColor ? elCreaseColor.value : "spot",
      creases: creases,
      regEnabled: elTargetEn ? elTargetEn.checked : true,
      regPlace: elTargetPlace ? elTargetPlace.value : "4sides",
      regSize: elTargetSize ? (parseFloat(elTargetSize.value) || 3.5) : 3.5,
      barEnabled: elBarEn ? elBarEn.checked : true,
      barEdge: elBarEdge ? elBarEdge.value : "top",
      barStyle: elBarStyle ? elBarStyle.value : "cmyk_tints",
      slugEnabled: elSlugEn ? elSlugEn.checked : true,
      slugEdge: elSlugEdge ? elSlugEdge.value : "bottom",
      slugNote: elSlugNote ? elSlugNote.value.trim() : "",
      slugPlates: true
    };
  }

  function init() {
    loadCreases();

    if (typeof bridge.initPersistedControls === "function") {
      bridge.initPersistedControls([
        "reg-scope", "reg-unit", "reg-stroke-pt", "reg-lock",
        "reg-cut-en", "reg-cut-style", "reg-cut-color", "reg-cut-x", "reg-cut-y", "reg-cut-gap", "reg-cut-len", "reg-cut-off",
        "reg-bleed-en", "reg-bleed-val", "reg-bleed-guide",
        "reg-crease-en", "reg-crease-style", "reg-crease-color",
        "reg-target-en", "reg-target-place", "reg-target-size",
        "reg-bar-en", "reg-bar-edge", "reg-bar-style",
        "reg-slug-en", "reg-slug-edge", "reg-slug-note"
      ]);
    }

    if (elUnit) {
      currentUnit = elUnit.value || "mm";
      elUnit.addEventListener("change", function () { switchUnit(elUnit.value); });
    }

    renderCreases();

    if (btnCenterV) {
      btnCenterV.addEventListener("click", function () {
        creases = [{ axis: "V", mode: "pct", val: 50 }];
        saveCreases(); renderCreases();
        showToast("Crease: Center V (50%)", "idle");
      });
    }
    if (btnCenterH) {
      btnCenterH.addEventListener("click", function () {
        creases = [{ axis: "H", mode: "pct", val: 50 }];
        saveCreases(); renderCreases();
        showToast("Crease: Center H (50%)", "idle");
      });
    }
    if (btnTriV) {
      btnTriV.addEventListener("click", function () {
        creases = [
          { axis: "V", mode: "pct", val: 33.33 },
          { axis: "V", mode: "pct", val: 66.67 }
        ];
        saveCreases(); renderCreases();
        showToast("Creases: Tri-Fold V (1/3, 2/3)", "idle");
      });
    }
    if (btnCreaseClear) {
      btnCreaseClear.addEventListener("click", function () {
        creases = [];
        saveCreases(); renderCreases();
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
        saveCreases(); renderCreases();
      });
    }

    if (btnApply) btnApply.addEventListener("click", function () { evalHost("Artis_Reg_apply", [getPayload()], btnApply); });
    if (btnToggle) btnToggle.addEventListener("click", function () { evalHost("Artis_Reg_toggle", [], btnToggle); });
    if (btnClear) btnClear.addEventListener("click", function () { evalHost("Artis_Reg_clear", [], btnClear); });
  }

  init();
})();
