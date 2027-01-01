(function () {
  var bridge = window.ArtisBridge;
  if (!bridge) return;

  var features = bridge.features || {};
  if (features.cornersTab === false) return;

  var panel = document.getElementById("panel-corners");
  if (!panel) return;

  var evalHost = bridge.evalHost;
  var showToast = bridge.showToast;

  var styleBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-crn-style]"));
  var scaleBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-crn-scale]"));
  var patternBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-crn-pattern]"));

  var elUnitWrap = document.getElementById("crn-unit-wrap");
  var elUnit = document.getElementById("crn-unit");
  var elRadiusLbl = document.getElementById("crn-radius-lbl");
  var elMethod = document.getElementById("crn-method");
  var elRadius = document.getElementById("crn-radius");
  var elSmoothWrap = document.getElementById("crn-smooth-wrap");
  var elSmooth = document.getElementById("crn-smooth");

  var btnLink = document.getElementById("btn-crn-link");
  var btnPill = document.getElementById("btn-crn-pill");
  var btnApply = document.getElementById("btn-crn-apply");
  var btnReset = document.getElementById("btn-crn-reset");
  var btnSample = document.getElementById("btn-crn-sample");

  var elIndivGroup = document.getElementById("crn-indiv-group");
  var elOptsGroup = document.getElementById("crn-opts-group");
  var elTL = document.getElementById("crn-tl");
  var elTR = document.getElementById("crn-tr");
  var elBR = document.getElementById("crn-br");
  var elBL = document.getElementById("crn-bl");

  var elTarget = document.getElementById("crn-target");
  var elApplyMode = document.getElementById("crn-apply-mode");
  var elMinAngle = document.getElementById("crn-min-angle");
  var elMaxAngle = document.getElementById("crn-max-angle");

  var currentStyle = "round";
  var currentScale = "concentric_in"; // "concentric_in" | "concentric_out" | "fixed" | "percent"
  var currentUnit = "mm";
  var isLinked = true;
  var STYLE_KEY = "artis_crn_style";
  var SCALE_KEY = "artis_crn_scale";
  var LINK_KEY = "artis_crn_linked";
  var VALID_STYLES = { round: 1, squircle: 1, inverted: 1, chamfer: 1, notch: 1 };
  var VALID_SCALES = { concentric_in: 1, concentric_out: 1, fixed: 1, percent: 1 };
  var RADIUS_INPUTS = [elRadius, elTL, elTR, elBR, elBL];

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

  function switchUnit(newUnit) {
    if (!newUnit || newUnit === currentUnit || newUnit === "%") return;
    RADIUS_INPUTS.forEach(function (inp) {
      if (!inp || inp.value === "") return;
      inp.value = String(fromPt(toPt(inp.value, currentUnit), newUnit));
    });
    currentUnit = newUnit;
  }

  function setStyle(style) {
    if (!VALID_STYLES[style]) style = "round";
    currentStyle = style;
    try { localStorage.setItem(STYLE_KEY, style); } catch (e) {}
    styleBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-crn-style") === style ? "true" : "false");
    });
    if (elSmoothWrap) elSmoothWrap.hidden = (style !== "squircle");
  }

  function normalizeScaleMode(m) {
    if (m === "smart") return "concentric_in";
    return VALID_SCALES[m] ? m : "concentric_in";
  }

  function setScaleMode(scaleMode, skipValueAdjust) {
    scaleMode = normalizeScaleMode(scaleMode);
    var prev = currentScale;
    currentScale = scaleMode;
    try { localStorage.setItem(SCALE_KEY, scaleMode); } catch (e) {}
    scaleBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-crn-scale") === scaleMode ? "true" : "false");
    });
    var isPct = (scaleMode === "percent");
    if (elUnitWrap) elUnitWrap.hidden = isPct;
    if (elRadiusLbl) {
      elRadiusLbl.textContent = isPct
        ? "Ratio %"
        : (scaleMode === "concentric_in" ? "Inner R" : (scaleMode === "concentric_out" ? "Outer R" : "Radius"));
    }
    if (!skipValueAdjust && prev !== scaleMode) {
      if (isPct) {
        RADIUS_INPUTS.forEach(function (inp) {
          if (!inp) return;
          var n = parseFloat(inp.value);
          if (isNaN(n) || n <= 0 || n > 100) inp.value = "25";
        });
      } else if (prev === "percent") {
        var defByU = { mm: "5", cm: "0.5", "in": "0.2", pt: "12", px: "12" };
        var dVal = defByU[currentUnit] || "5";
        RADIUS_INPUTS.forEach(function (inp) {
          if (inp && parseFloat(inp.value) > 0) inp.value = dVal;
        });
      }
    }
  }

  function setLinked(linked) {
    isLinked = !!linked;
    try { localStorage.setItem(LINK_KEY, isLinked ? "true" : "false"); } catch (e) {}
    if (btnLink) {
      btnLink.setAttribute("aria-pressed", isLinked ? "true" : "false");
      btnLink.setAttribute("data-tip", isLinked
        ? "Linked (click for individual TL/TR/BL/BR)"
        : "Individual corners (click to link all)");
    }
    if (elIndivGroup) elIndivGroup.hidden = isLinked;
    if (isLinked && elRadius) {
      var v = elRadius.value;
      if (elTL) elTL.value = v;
      if (elTR) elTR.value = v;
      if (elBR) elBR.value = v;
      if (elBL) elBL.value = v;
    }
    if (typeof bridge.fitPopupHeight === "function") {
      setTimeout(function () { bridge.fitPopupHeight("corners"); }, 35);
    }
  }

  function getPayload() {
    var r = elRadius ? (parseFloat(elRadius.value) || 0) : 0;
    var effUnit = (currentScale === "percent") ? "%" : currentUnit;
    return {
      style: currentStyle,
      scaleMode: currentScale,
      unit: effUnit,
      method: elMethod ? elMethod.value : "absolute",
      linked: isLinked,
      radius: r,
      tl: isLinked ? r : (elTL ? (parseFloat(elTL.value) || 0) : 0),
      tr: isLinked ? r : (elTR ? (parseFloat(elTR.value) || 0) : 0),
      br: isLinked ? r : (elBR ? (parseFloat(elBR.value) || 0) : 0),
      bl: isLinked ? r : (elBL ? (parseFloat(elBL.value) || 0) : 0),
      smoothness: elSmooth ? (parseFloat(elSmooth.value) || 0) : 60,
      target: elTarget ? elTarget.value : "all",
      applyMode: elApplyMode ? elApplyMode.value : "edit",
      minAngle: elMinAngle ? (parseFloat(elMinAngle.value) || 1) : 1,
      maxAngle: elMaxAngle ? (parseFloat(elMaxAngle.value) || 178) : 178
    };
  }

  function runApply(triggerBtn) {
    evalHost("Artis_Corners_apply", [getPayload()], triggerBtn || btnApply);
  }

  function applyCornerPattern(pattern) {
    var base = parseFloat(elRadius ? elRadius.value : "5");
    if (isNaN(base) || base <= 0) base = (currentScale === "percent") ? 30 : 5;
    var s = String(base);
    var map = {
      top:    [s, s, "0", "0"],
      bottom: ["0", "0", s, s],
      left:   [s, "0", "0", s],
      right:  ["0", s, s, "0"],
      diag1:  [s, "0", s, "0"],
      diag2:  ["0", s, "0", s]
    };
    var vals = map[pattern];
    if (!vals) return;
    setLinked(false);
    if (elTL) elTL.value = vals[0];
    if (elTR) elTR.value = vals[1];
    if (elBR) elBR.value = vals[2];
    if (elBL) elBL.value = vals[3];
    runApply(btnApply);
  }

  function loadSampledOpts(opts) {
    if (!opts) return;
    var sampledScale = opts.scaleMode || ((opts.unit === "%") ? "percent" : "fixed");
    if (opts.unit && opts.unit !== "%" && elUnit) {
      elUnit.value = opts.unit;
      currentUnit = opts.unit;
      if (elUnit._syncCustomTrigger) elUnit._syncCustomTrigger();
    }
    setScaleMode(sampledScale, true);
    if (opts.method && elMethod) {
      elMethod.value = opts.method;
      if (elMethod._syncCustomTrigger) elMethod._syncCustomTrigger();
    }
    if (opts.target && elTarget) {
      elTarget.value = opts.target;
      if (elTarget._syncCustomTrigger) elTarget._syncCustomTrigger();
    }
    if (elRadius && opts.radius !== undefined) elRadius.value = String(opts.radius);
    if (elTL && opts.tl !== undefined) elTL.value = String(opts.tl);
    if (elTR && opts.tr !== undefined) elTR.value = String(opts.tr);
    if (elBR && opts.br !== undefined) elBR.value = String(opts.br);
    if (elBL && opts.bl !== undefined) elBL.value = String(opts.bl);
    if (elSmooth && opts.smoothness !== undefined) elSmooth.value = String(opts.smoothness);
    if (elMinAngle && opts.minAngle !== undefined) elMinAngle.value = String(opts.minAngle);
    if (elMaxAngle && opts.maxAngle !== undefined) elMaxAngle.value = String(opts.maxAngle);
    if (opts.style) setStyle(opts.style);
    setLinked(!!opts.linked);
  }

  var CRN_PERSIST_IDS = [
    "crn-unit", "crn-method", "crn-radius", "crn-smooth",
    "crn-tl", "crn-tr", "crn-br", "crn-bl",
    "crn-target", "crn-apply-mode", "crn-min-angle", "crn-max-angle"
  ];

  function init() {
    if (typeof bridge.initPersistedControls === "function") {
      bridge.initPersistedControls(CRN_PERSIST_IDS);
    }

    try {
      var savedStyle = localStorage.getItem(STYLE_KEY);
      if (savedStyle && VALID_STYLES[savedStyle]) currentStyle = savedStyle;
      var savedScale = localStorage.getItem(SCALE_KEY);
      if (savedScale) currentScale = normalizeScaleMode(savedScale);
      if (localStorage.getItem(LINK_KEY) === "false") isLinked = false;
    } catch (e) {}

    if (elUnit) {
      var userPickedCrnUnit = false;
      currentUnit = elUnit.value || "mm";
      elUnit.addEventListener("change", function () {
        userPickedCrnUnit = true;
        switchUnit(elUnit.value);
      });
      window.addEventListener("artis:docUnit", function (e) {
        var d = e && e.detail;
        if (!d || !d.unit) return;
        if (d.changed) userPickedCrnUnit = false;
        if (userPickedCrnUnit) return;
        if (d.unit !== currentUnit) {
          if (currentScale !== "percent") switchUnit(d.unit);
          else currentUnit = d.unit;
          elUnit.value = d.unit;
          if (elUnit._syncCustomTrigger) elUnit._syncCustomTrigger();
        }
      });
    }

    styleBtns.forEach(function (b) {
      b.addEventListener("click", function () {
        setStyle(b.getAttribute("data-crn-style"));
      });
    });

    scaleBtns.forEach(function (b) {
      b.addEventListener("click", function () {
        setScaleMode(b.getAttribute("data-crn-scale"), false);
      });
    });

    if (btnLink) {
      btnLink.addEventListener("click", function () {
        setLinked(!isLinked);
      });
    }

    if (elOptsGroup) {
      elOptsGroup.addEventListener("toggle", function () {
        if (typeof bridge.fitPopupHeight === "function") {
          setTimeout(function () { bridge.fitPopupHeight("corners"); }, 35);
        }
      });
    }

    if (btnPill) {
      btnPill.addEventListener("click", function () {
        setScaleMode("percent", true);
        if (elRadius) elRadius.value = "100";
        setLinked(true);
        runApply(btnPill);
      });
    }

    patternBtns.forEach(function (b) {
      b.addEventListener("click", function () {
        applyCornerPattern(b.getAttribute("data-crn-pattern"));
      });
    });

    if (elRadius) {
      elRadius.addEventListener("input", function () {
        if (isLinked) {
          if (elTL) elTL.value = elRadius.value;
          if (elTR) elTR.value = elRadius.value;
          if (elBR) elBR.value = elRadius.value;
          if (elBL) elBL.value = elRadius.value;
        }
      });
    }

    // Pressing Enter in any radius/smooth input applies immediately
    [elRadius, elSmooth, elTL, elTR, elBR, elBL].forEach(function (inp) {
      if (!inp) return;
      inp.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          inp.blur();
          runApply(btnApply);
        }
      });
    });

    if (btnApply) btnApply.addEventListener("click", function () { runApply(btnApply); });
    if (btnReset) btnReset.addEventListener("click", function () { evalHost("Artis_Corners_reset", [], btnReset); });
    if (btnSample) {
      btnSample.addEventListener("click", function () {
        evalHost("Artis_Corners_inspect", [], btnSample, function (res) {
          if (res.data && res.data.sampleOpts) {
            loadSampledOpts(res.data.sampleOpts);
            showToast("Sampled corner style.", "success");
          } else {
            showToast("No saved Artis corner style on selection.", "warning");
          }
        });
      });
    }

    if (typeof bridge.registerTabReset === "function") {
      bridge.registerTabReset("corners", function () {
        if (typeof bridge.resetPersistedControls === "function") {
          bridge.resetPersistedControls(CRN_PERSIST_IDS);
        }
        try {
          localStorage.removeItem(STYLE_KEY);
          localStorage.removeItem(SCALE_KEY);
          localStorage.removeItem(LINK_KEY);
        } catch (e) {}
        currentUnit = (elUnit && elUnit.value) ? elUnit.value : "mm";
        setStyle("round");
        setScaleMode("concentric_in", true);
        setLinked(true);
        showToast("Restored Corners defaults", "idle");
      });
    }

    setStyle(currentStyle);
    setScaleMode(currentScale, true);
    setLinked(isLinked);
  }

  init();
})();
