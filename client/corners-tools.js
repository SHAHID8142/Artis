(function () {
  var bridge = window.ArtisBridge;
  if (!bridge) return;

  var features = bridge.features || {};
  if (features.cornersTab === false) return;

  var evalHost = bridge.evalHost;
  var showToast = bridge.showToast;

  var styleBtns = Array.prototype.slice.call(document.querySelectorAll("[data-crn-style]"));
  var patternBtns = Array.prototype.slice.call(document.querySelectorAll("[data-crn-pattern]"));
  var quickRadiusBtns = Array.prototype.slice.call(document.querySelectorAll("[data-crn-quick]"));

  var elUnit = document.getElementById("crn-unit");
  var elMethod = document.getElementById("crn-method");
  var elRadius = document.getElementById("crn-radius");
  var elLinked = document.getElementById("crn-linked");
  var elSmoothWrap = document.getElementById("crn-smooth-wrap");
  var elSmooth = document.getElementById("crn-smooth");

  var elIndivGrid = document.getElementById("crn-indiv-grid");
  var elTL = document.getElementById("crn-tl");
  var elTR = document.getElementById("crn-tr");
  var elBR = document.getElementById("crn-br");
  var elBL = document.getElementById("crn-bl");

  var elTarget = document.getElementById("crn-target");
  var elApplyMode = document.getElementById("crn-apply-mode");
  var elMinAngle = document.getElementById("crn-min-angle");
  var elMaxAngle = document.getElementById("crn-max-angle");

  var elPreviewBox = document.getElementById("crn-preview-box");
  var elLiveSummary = document.getElementById("crn-live-summary");

  var btnInspect = document.getElementById("btn-crn-inspect");
  var btnSample = document.getElementById("btn-crn-sample");
  var btnApply = document.getElementById("btn-crn-apply");
  var btnReset = document.getElementById("btn-crn-reset");

  var currentStyle = "round";
  var currentUnit = "mm";
  var STYLE_KEY = "artis_crn_style";
  var previewTimer = null;

  var STYLE_LABELS = {
    round: "Round",
    squircle: "Squircle",
    inverted: "Inverted",
    chamfer: "Chamfer",
    notch: "Notch"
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

  var RADIUS_INPUTS = [elRadius, elTL, elTR, elBR, elBL];

  function switchUnit(newUnit) {
    if (newUnit === currentUnit) return;
    if (currentUnit !== "%" && newUnit !== "%") {
      RADIUS_INPUTS.forEach(function (inp) {
        if (!inp || inp.value === "") return;
        inp.value = String(fromPt(toPt(inp.value, currentUnit), newUnit));
      });
    } else if (newUnit === "%") {
      RADIUS_INPUTS.forEach(function (inp) {
        if (!inp) return;
        var n = parseFloat(inp.value);
        if (isNaN(n) || n <= 0) inp.value = "0";
        else inp.value = String(Math.min(100, Math.round(n)));
      });
    }
    currentUnit = newUnit;
    renderPreview();
  }

  function setStyle(style) {
    if (!STYLE_LABELS[style]) style = "round";
    currentStyle = style;
    try { localStorage.setItem(STYLE_KEY, style); } catch (e) {}
    styleBtns.forEach(function (b) {
      var active = b.getAttribute("data-crn-style") === style;
      b.setAttribute("aria-pressed", active ? "true" : "false");
    });
    if (elSmoothWrap) {
      elSmoothWrap.hidden = (style !== "squircle");
    }
    renderPreview();
  }

  function syncLinkState() {
    var linked = elLinked ? elLinked.checked : true;
    if (elIndivGrid) {
      elIndivGrid.classList.toggle("is-linked", linked);
    }
    if (linked && elRadius) {
      var v = elRadius.value;
      if (elTL) elTL.value = v;
      if (elTR) elTR.value = v;
      if (elBR) elBR.value = v;
      if (elBL) elBL.value = v;
    }
  }

  function applyCornerPattern(pattern) {
    var base = parseFloat(elRadius ? elRadius.value : "5");
    if (isNaN(base) || base <= 0) base = (currentUnit === "%") ? 40 : 5;
    var s = String(base);

    if (pattern === "pill") {
      if (elUnit) {
        elUnit.value = "%";
        if (elUnit._syncCustomTrigger) elUnit._syncCustomTrigger();
      }
      currentUnit = "%";
      if (elLinked) elLinked.checked = true;
      if (elRadius) elRadius.value = "100";
      syncLinkState();
      renderPreview();
      return;
    }

    if (pattern === "all") {
      if (elLinked) elLinked.checked = true;
      if (elRadius) elRadius.value = s;
      syncLinkState();
      renderPreview();
      return;
    }

    if (elLinked) elLinked.checked = false;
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
    if (elTL) elTL.value = vals[0];
    if (elTR) elTR.value = vals[1];
    if (elBR) elBR.value = vals[2];
    if (elBL) elBL.value = vals[3];
    syncLinkState();
    renderPreview();
  }

  function getPayload() {
    var linked = elLinked ? elLinked.checked : true;
    var r = elRadius ? (parseFloat(elRadius.value) || 0) : 0;
    return {
      style: currentStyle,
      unit: currentUnit,
      method: elMethod ? elMethod.value : "absolute",
      linked: linked,
      radius: r,
      tl: linked ? r : (elTL ? (parseFloat(elTL.value) || 0) : 0),
      tr: linked ? r : (elTR ? (parseFloat(elTR.value) || 0) : 0),
      br: linked ? r : (elBR ? (parseFloat(elBR.value) || 0) : 0),
      bl: linked ? r : (elBL ? (parseFloat(elBL.value) || 0) : 0),
      smoothness: elSmooth ? (parseFloat(elSmooth.value) || 0) : 60,
      target: elTarget ? elTarget.value : "all",
      applyMode: elApplyMode ? elApplyMode.value : "edit",
      minAngle: elMinAngle ? (parseFloat(elMinAngle.value) || 1) : 1,
      maxAngle: elMaxAngle ? (parseFloat(elMaxAngle.value) || 178) : 178
    };
  }

  /* ========================================================================
   * LIVE SVG CORNER GEOMETRY PREVIEW
   * ====================================================================== */
  function buildPreviewPathD(L, T, W, H, p) {
    var R = L + W;
    var B = T + H;
    var maxR = Math.min(W, H) * 0.48;
    var smooth = Math.max(0, Math.min(1, p.smoothness / 100));

    function normR(val) {
      if (!val || val <= 0) return 0;
      if (p.unit === "%") return Math.min(maxR, (Math.min(100, val) / 100) * maxR);
      var pt = toPt(val, p.unit);
      // Scale visual preview nicely so 0..36pt spans 0..maxR
      return Math.min(maxR, Math.max(3, (pt / 36) * maxR));
    }

    var rTL = normR(p.tl);
    var rTR = normR(p.tr);
    var rBR = normR(p.br);
    var rBL = normR(p.bl);

    // Clamp adjacent corners
    if (rTL + rTR > W) { var f1 = W / (rTL + rTR); rTL *= f1; rTR *= f1; }
    if (rBL + rBR > W) { var f2 = W / (rBL + rBR); rBL *= f2; rBR *= f2; }
    if (rTL + rBL > H) { var f3 = H / (rTL + rBL); rTL *= f3; rBL *= f3; }
    if (rTR + rBR > H) { var f4 = H / (rTR + rBR); rTR *= f4; rBR *= f4; }

    var kRound = 0.55228475;
    var kSq = Math.min(0.92, kRound * (1 + 0.32 * smooth));

    // Corner segment helper: enters at (sx, sy), corner vertex (vx, vy), exits at (ex, ey)
    function cornerCmd(sx, sy, vx, vy, ex, ey, r) {
      if (r <= 0.1) return "L " + vx + " " + vy + " ";
      if (p.style === "chamfer") {
        return "L " + sx + " " + sy + " L " + ex + " " + ey + " ";
      }
      if (p.style === "notch") {
        var qx = sx + ex - vx;
        var qy = sy + ey - vy;
        return "L " + sx + " " + sy + " L " + qx + " " + qy + " L " + ex + " " + ey + " ";
      }
      if (p.style === "inverted") {
        var qxI = sx + ex - vx;
        var qyI = sy + ey - vy;
        var c1x = sx + (qxI - sx) * kRound;
        var c1y = sy + (qyI - sy) * kRound;
        var c2x = ex + (qxI - ex) * kRound;
        var c2y = ey + (qyI - ey) * kRound;
        return "L " + sx + " " + sy + " C " + c1x + " " + c1y + " " + c2x + " " + c2y + " " + ex + " " + ey + " ";
      }
      var k = (p.style === "squircle") ? kSq : kRound;
      var cx1 = sx + (vx - sx) * k;
      var cy1 = sy + (vy - sy) * k;
      var cx2 = ex + (vx - ex) * k;
      var cy2 = ey + (vy - ey) * k;
      return "L " + sx + " " + sy + " C " + cx1 + " " + cy1 + " " + cx2 + " " + cy2 + " " + ex + " " + ey + " ";
    }

    var d = "M " + (L + rTL) + " " + T + " ";
    d += cornerCmd(R - rTR, T, R, T, R, T + rTR, rTR);
    d += cornerCmd(R, B - rBR, R, B, R - rBR, B, rBR);
    d += cornerCmd(L + rBL, B, L, B, L, B - rBL, rBL);
    d += cornerCmd(L, T + rTL, L, T, L + rTL, T, rTL);
    d += "Z";
    return d;
  }

  function renderPreview() {
    if (!elPreviewBox) return;
    var p = getPayload();
    var ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 180 110");
    svg.setAttribute("class", "crn-preview-svg");

    var L = 24, T = 16, W = 132, H = 78;

    // Ghost original sharp bounding rectangle
    var ghost = document.createElementNS(ns, "rect");
    ghost.setAttribute("x", String(L)); ghost.setAttribute("y", String(T));
    ghost.setAttribute("width", String(W)); ghost.setAttribute("height", String(H));
    ghost.setAttribute("fill", "none");
    ghost.setAttribute("stroke", "rgba(160,160,160,0.28)");
    ghost.setAttribute("stroke-width", "0.8");
    ghost.setAttribute("stroke-dasharray", "3,2");
    svg.appendChild(ghost);

    // Styled corner path
    var path = document.createElementNS(ns, "path");
    path.setAttribute("d", buildPreviewPathD(L, T, W, H, p));
    path.setAttribute("fill", "rgba(242, 103, 17, 0.14)");
    path.setAttribute("stroke", "#f26711");
    path.setAttribute("stroke-width", "1.6");
    path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path);

    // Corner labels
    var labels = [
      { t: "TL " + p.tl, x: L - 2, y: T - 4, anchor: "start" },
      { t: "TR " + p.tr, x: L + W + 2, y: T - 4, anchor: "end" },
      { t: "BL " + p.bl, x: L - 2, y: T + H + 11, anchor: "start" },
      { t: "BR " + p.br, x: L + W + 2, y: T + H + 11, anchor: "end" }
    ];
    for (var i = 0; i < labels.length; i++) {
      var tx = document.createElementNS(ns, "text");
      tx.setAttribute("x", String(labels[i].x));
      tx.setAttribute("y", String(labels[i].y));
      tx.setAttribute("text-anchor", labels[i].anchor);
      tx.setAttribute("font-size", "8");
      tx.setAttribute("fill", "#9b9b9b");
      tx.textContent = labels[i].t;
      svg.appendChild(tx);
    }

    elPreviewBox.innerHTML = "";
    elPreviewBox.appendChild(svg);

    if (elLiveSummary) {
      var radText = p.linked
        ? (p.radius + p.unit)
        : (p.tl + "/" + p.tr + "/" + p.br + "/" + p.bl + p.unit);
      var styleTxt = STYLE_LABELS[p.style] || p.style;
      if (p.style === "squircle") styleTxt += " " + p.smoothness + "%";
      elLiveSummary.textContent = styleTxt + " · " + radText + " · " + p.target;
    }
  }

  function schedulePreview() {
    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(renderPreview, 50);
  }

  function loadSampledOpts(opts) {
    if (!opts) return;
    if (opts.unit && elUnit) {
      elUnit.value = opts.unit;
      currentUnit = opts.unit;
      if (elUnit._syncCustomTrigger) elUnit._syncCustomTrigger();
    }
    if (opts.method && elMethod) {
      elMethod.value = opts.method;
      if (elMethod._syncCustomTrigger) elMethod._syncCustomTrigger();
    }
    if (opts.target && elTarget) {
      elTarget.value = opts.target;
      if (elTarget._syncCustomTrigger) elTarget._syncCustomTrigger();
    }
    if (elLinked) elLinked.checked = !!opts.linked;
    if (elRadius && opts.radius !== undefined) elRadius.value = String(opts.radius);
    if (elTL && opts.tl !== undefined) elTL.value = String(opts.tl);
    if (elTR && opts.tr !== undefined) elTR.value = String(opts.tr);
    if (elBR && opts.br !== undefined) elBR.value = String(opts.br);
    if (elBL && opts.bl !== undefined) elBL.value = String(opts.bl);
    if (elSmooth && opts.smoothness !== undefined) elSmooth.value = String(opts.smoothness);
    if (elMinAngle && opts.minAngle !== undefined) elMinAngle.value = String(opts.minAngle);
    if (elMaxAngle && opts.maxAngle !== undefined) elMaxAngle.value = String(opts.maxAngle);
    if (opts.style) setStyle(opts.style);
    syncLinkState();
    renderPreview();
  }

  function init() {
    if (typeof bridge.initPersistedControls === "function") {
      bridge.initPersistedControls([
        "crn-unit", "crn-method", "crn-radius", "crn-linked", "crn-smooth",
        "crn-tl", "crn-tr", "crn-br", "crn-bl",
        "crn-target", "crn-apply-mode", "crn-min-angle", "crn-max-angle"
      ]);
    }

    try {
      var savedStyle = localStorage.getItem(STYLE_KEY);
      if (savedStyle && STYLE_LABELS[savedStyle]) currentStyle = savedStyle;
    } catch (e) {}

    if (elUnit) {
      currentUnit = elUnit.value || "mm";
      elUnit.addEventListener("change", function () { switchUnit(elUnit.value); });
    }

    styleBtns.forEach(function (b) {
      b.addEventListener("click", function () {
        setStyle(b.getAttribute("data-crn-style"));
      });
    });

    patternBtns.forEach(function (b) {
      b.addEventListener("click", function () {
        applyCornerPattern(b.getAttribute("data-crn-pattern"));
      });
    });

    quickRadiusBtns.forEach(function (b) {
      b.addEventListener("click", function () {
        var val = b.getAttribute("data-crn-quick");
        if (val === "pill") {
          applyCornerPattern("pill");
          return;
        }
        if (elRadius) elRadius.value = val;
        if (elLinked && elLinked.checked) syncLinkState();
        else if (elLinked) {
          elLinked.checked = true;
          syncLinkState();
        }
        renderPreview();
      });
    });

    if (elLinked) {
      elLinked.addEventListener("change", function () {
        syncLinkState();
        renderPreview();
      });
    }

    if (elRadius) {
      elRadius.addEventListener("input", function () {
        if (elLinked && elLinked.checked) syncLinkState();
        schedulePreview();
      });
    }

    [elTL, elTR, elBR, elBL].forEach(function (inp) {
      if (!inp) return;
      inp.addEventListener("input", function () {
        if (elLinked && elLinked.checked) {
          elLinked.checked = false;
          syncLinkState();
        }
        schedulePreview();
      });
    });

    [elSmooth, elMinAngle, elMaxAngle].forEach(function (inp) {
      if (inp) inp.addEventListener("input", schedulePreview);
    });

    [elMethod, elTarget, elApplyMode].forEach(function (sel) {
      if (sel) sel.addEventListener("change", renderPreview);
    });

    if (btnInspect) {
      btnInspect.addEventListener("click", function () {
        evalHost("Artis_Corners_inspect", [], btnInspect, function (res) {
          if (res.data && elLiveSummary) {
            var w = fromPt(res.data.widthPt, currentUnit === "%" ? "mm" : currentUnit);
            var h = fromPt(res.data.heightPt, currentUnit === "%" ? "mm" : currentUnit);
            var u = (currentUnit === "%") ? "mm" : currentUnit;
            elLiveSummary.textContent = res.data.paths + " path(s) · " + w + "×" + h + u +
              (res.data.reeditable ? " · Re-editable" : "");
          }
        });
      });
    }

    if (btnSample) {
      btnSample.addEventListener("click", function () {
        evalHost("Artis_Corners_inspect", [], btnSample, function (res) {
          if (res.data && res.data.sampleOpts) {
            loadSampledOpts(res.data.sampleOpts);
            showToast("Sampled corner style from selection.", "success");
          } else {
            showToast("Selected path has no Artis corner history to sample.", "warning");
          }
        }, true);
      });
    }

    if (btnApply) {
      btnApply.addEventListener("click", function () {
        evalHost("Artis_Corners_apply", [getPayload()], btnApply);
      });
    }

    if (btnReset) {
      btnReset.addEventListener("click", function () {
        evalHost("Artis_Corners_reset", [], btnReset);
      });
    }

    setStyle(currentStyle);
    syncLinkState();
    renderPreview();
  }

  init();
})();
