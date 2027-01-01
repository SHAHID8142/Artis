/* ============================================================================
 * ARTIS — MARGINS & FACING-PAGES STUDIO UI CONTROLLER
 * Supports Single-Page & Multi-Page artboard targeting (Active, All, Range,
 * Odd, Even), Uniform / Facing (Mirrored Inside/Outside LTR & RTL) / Custom
 * Odd-Even margins, Columns/Rows modular grids, Bleed, Header/Footer, Center
 * crosshairs, live SVG preview, and auto-adopted Illustrator document units.
 * ========================================================================== */
(function () {
  var bridge = window.ArtisBridge;
  var math = window.ArtisMarginsMath;
  if (!bridge || !math) return;

  var features = bridge.features || {};
  if (features.marginsStudio === false) return;

  var panel = document.getElementById("panel-margins");
  if (!panel) return;

  var evalHost = bridge.evalHost;
  var evalHostBg = bridge.evalHostBg || evalHost;
  var showToast = bridge.showToast;

  var scopeBtns  = Array.prototype.slice.call(panel.querySelectorAll("[data-mrg-scope]"));
  var layoutBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-mrg-layout]"));
  var dirBtns    = Array.prototype.slice.call(panel.querySelectorAll("[data-mrg-dir]"));
  var presetBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-mrg-preset]"));

  var elRangeWrap   = document.getElementById("mrg-range-wrap");
  var elRange       = document.getElementById("mrg-range");
  var elRangeParity = document.getElementById("mrg-range-parity");
  var elFacingOpts  = document.getElementById("mrg-facing-opts");
  var elDirGroup    = document.getElementById("mrg-dir-group");
  var elStartPage   = document.getElementById("mrg-start-page");
  var elDocInfo     = document.getElementById("mrg-doc-info");
  var btnInspect    = document.getElementById("btn-mrg-inspect");

  var elUnit        = document.getElementById("mrg-unit");
  var btnLink       = document.getElementById("btn-mrg-link");

  var elUniformBox  = document.getElementById("mrg-uniform-fields");
  var elFacingBox   = document.getElementById("mrg-facing-fields");
  var elCustomBox   = document.getElementById("mrg-custom-fields");

  var elTop         = document.getElementById("mrg-top");
  var elBottom      = document.getElementById("mrg-bottom");
  var elLeft        = document.getElementById("mrg-left");
  var elRight       = document.getElementById("mrg-right");

  var elFTop        = document.getElementById("mrg-f-top");
  var elFBottom     = document.getElementById("mrg-f-bottom");
  var elFInside     = document.getElementById("mrg-f-inside");
  var elFOutside    = document.getElementById("mrg-f-outside");

  var elOddTop      = document.getElementById("mrg-odd-top");
  var elOddBottom   = document.getElementById("mrg-odd-bottom");
  var elOddLeft     = document.getElementById("mrg-odd-left");
  var elOddRight    = document.getElementById("mrg-odd-right");
  var elEvenTop     = document.getElementById("mrg-even-top");
  var elEvenBottom  = document.getElementById("mrg-even-bottom");
  var elEvenLeft    = document.getElementById("mrg-even-left");
  var elEvenRight   = document.getElementById("mrg-even-right");
  var btnMirror     = document.getElementById("btn-mrg-mirror");

  var elAdvGroup    = document.getElementById("mrg-adv-group");
  var elCols        = document.getElementById("mrg-cols");
  var elColGutter   = document.getElementById("mrg-col-gutter");
  var elRows        = document.getElementById("mrg-rows");
  var elRowGutter   = document.getElementById("mrg-row-gutter");
  var elShowBleed   = document.getElementById("mrg-show-bleed");
  var elBleed       = document.getElementById("mrg-bleed");
  var elShowCenter  = document.getElementById("mrg-show-center");
  var elCenterTo    = document.getElementById("mrg-center-to");
  var elShowHF      = document.getElementById("mrg-show-hf");
  var elHdrOff      = document.getElementById("mrg-hdr-off");
  var elFtrOff      = document.getElementById("mrg-ftr-off");
  var elGuideStyle  = document.getElementById("mrg-guide-style");
  var elGuideShape  = document.getElementById("mrg-guide-shape");
  var elReplace     = document.getElementById("mrg-replace");
  var elLockLayer   = document.getElementById("mrg-lock-layer");

  var elPreviewBox  = document.getElementById("mrg-preview-box");
  var btnVis        = document.getElementById("btn-mrg-vis");
  var btnLock       = document.getElementById("btn-mrg-lock");
  var btnClearTgt   = document.getElementById("btn-mrg-clear-target");
  var btnClearAll   = document.getElementById("btn-mrg-clear-all");
  var btnApply      = document.getElementById("btn-mrg-apply");

  var currentScope  = "active";   // "active" | "all" | "range" | "odd" | "even"
  var currentLayout = "uniform";  // "uniform" | "facing" | "custom"
  var currentDir    = "ltr";      // "ltr" | "rtl"
  var currentUnit   = "mm";
  var isLinked      = false;
  var userPickedUnit = false;
  var docMeta       = { totalArtboards: 1, activeIndex: 0, activeW: 595.28, activeH: 841.89, hasLayer: false, layerLocked: true, layerVisible: true };
  var previewTimer  = null;

  var DIMENSION_INPUTS = [
    elTop, elBottom, elLeft, elRight,
    elFTop, elFBottom, elFInside, elFOutside,
    elOddTop, elOddBottom, elOddLeft, elOddRight,
    elEvenTop, elEvenBottom, elEvenLeft, elEvenRight,
    elColGutter, elRowGutter, elBleed, elHdrOff, elFtrOff
  ];

  function numVal(el, fallback) {
    if (!el) return fallback || 0;
    var n = parseFloat(el.value);
    return isNaN(n) ? (fallback || 0) : n;
  }

  function intVal(el, fallback) {
    if (!el) return fallback || 1;
    var n = parseInt(el.value, 10);
    return isNaN(n) ? (fallback || 1) : n;
  }

  function fitHeight() {
    if (typeof bridge.fitPopupHeight === "function") {
      setTimeout(function () { bridge.fitPopupHeight("margins"); }, 40);
    }
  }

  function convertAllUnits(newUnit) {
    if (!newUnit || newUnit === currentUnit) return;
    DIMENSION_INPUTS.forEach(function (inp) {
      if (!inp || inp.value === "") return;
      var pt = math.toPt(inp.value, currentUnit);
      inp.value = String(math.fromPt(pt, newUnit));
    });
    currentUnit = newUnit;
    updateDocInfoLabel();
    schedulePreview();
  }

  function setScope(scope, skipFit) {
    if (["active", "all", "range", "odd", "even"].indexOf(scope) < 0) scope = "active";
    currentScope = scope;
    try { localStorage.setItem("artis_mrg_scope", scope); } catch (e) {}
    scopeBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-mrg-scope") === scope ? "true" : "false");
    });
    if (elRangeWrap) elRangeWrap.hidden = (scope !== "range");
    syncFacingOptsVisibility();
    schedulePreview();
    if (!skipFit) fitHeight();
  }

  function setLayoutMode(mode, skipFit) {
    if (["uniform", "facing", "custom"].indexOf(mode) < 0) mode = "uniform";
    currentLayout = mode;
    try { localStorage.setItem("artis_mrg_layout", mode); } catch (e) {}
    layoutBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-mrg-layout") === mode ? "true" : "false");
    });
    if (elUniformBox) elUniformBox.hidden = (mode !== "uniform");
    if (elFacingBox)  elFacingBox.hidden  = (mode !== "facing");
    if (elCustomBox)  elCustomBox.hidden  = (mode !== "custom");
    if (btnLink)      btnLink.hidden      = (mode === "custom");
    syncFacingOptsVisibility();
    schedulePreview();
    if (!skipFit) fitHeight();
  }

  function setDirection(dir) {
    currentDir = (dir === "rtl") ? "rtl" : "ltr";
    try { localStorage.setItem("artis_mrg_dir", currentDir); } catch (e) {}
    dirBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-mrg-dir") === currentDir ? "true" : "false");
    });
    schedulePreview();
  }

  function syncFacingOptsVisibility() {
    var needsParity = (currentLayout !== "uniform") || (currentScope === "odd") || (currentScope === "even") || (currentScope === "range");
    if (elFacingOpts) elFacingOpts.hidden = !needsParity;
    if (elDirGroup) elDirGroup.hidden = (currentLayout === "uniform");
  }

  function setLinked(linked) {
    isLinked = !!linked;
    try { localStorage.setItem("artis_mrg_linked", isLinked ? "true" : "false"); } catch (e) {}
    if (btnLink) {
      btnLink.setAttribute("aria-pressed", isLinked ? "true" : "false");
      btnLink.setAttribute("data-tip", isLinked
        ? "All 4 sides linked (click to edit independently)"
        : "Independent sides (click to link all 4 sides)");
    }
    if (isLinked) {
      if (currentLayout === "uniform" && elTop) {
        var v = elTop.value;
        if (elBottom) elBottom.value = v;
        if (elLeft) elLeft.value = v;
        if (elRight) elRight.value = v;
      } else if (currentLayout === "facing" && elFTop) {
        var fv = elFTop.value;
        if (elFBottom) elFBottom.value = fv;
        if (elFInside) elFInside.value = fv;
        if (elFOutside) elFOutside.value = fv;
      }
      schedulePreview();
    }
  }

  function getPayload() {
    return {
      scope: currentScope,
      range: elRange ? elRange.value : "",
      rangeParity: elRangeParity ? elRangeParity.value : "all",
      layoutMode: currentLayout,
      direction: currentDir,
      startPage: Math.max(1, intVal(elStartPage, 1)),
      unit: currentUnit,
      top: numVal(currentLayout === "facing" ? elFTop : elTop, 10),
      bottom: numVal(currentLayout === "facing" ? elFBottom : elBottom, 10),
      left: numVal(elLeft, 10),
      right: numVal(elRight, 10),
      inside: numVal(elFInside, 15),
      outside: numVal(elFOutside, 10),
      oddTop: numVal(elOddTop, 10),
      oddBottom: numVal(elOddBottom, 10),
      oddLeft: numVal(elOddLeft, 15),
      oddRight: numVal(elOddRight, 10),
      evenTop: numVal(elEvenTop, 10),
      evenBottom: numVal(elEvenBottom, 10),
      evenLeft: numVal(elEvenLeft, 10),
      evenRight: numVal(elEvenRight, 15),
      cols: Math.max(1, Math.min(24, intVal(elCols, 1))),
      colGutter: Math.max(0, numVal(elColGutter, 4)),
      rows: Math.max(1, Math.min(24, intVal(elRows, 1))),
      rowGutter: Math.max(0, numVal(elRowGutter, 4)),
      showBleed: !!(elShowBleed && elShowBleed.checked),
      bleed: Math.max(0, numVal(elBleed, 3)),
      showCenter: !!(elShowCenter && elShowCenter.checked),
      centerTo: elCenterTo ? elCenterTo.value : "margins",
      showHeaderFooter: !!(elShowHF && elShowHF.checked),
      headerOffset: Math.max(0, numVal(elHdrOff, 6)),
      footerOffset: Math.max(0, numVal(elFtrOff, 6)),
      guideStyle: elGuideStyle ? elGuideStyle.value : "guides",
      guideShape: elGuideShape ? elGuideShape.value : "box",
      replaceExisting: !(elReplace && !elReplace.checked),
      lockLayer: !(elLockLayer && !elLockLayer.checked)
    };
  }

  function updateDocInfoLabel() {
    if (!elDocInfo) return;
    var wU = math.fromPt(docMeta.activeW, currentUnit);
    var hU = math.fromPt(docMeta.activeH, currentUnit);
    var o = getPayload();
    var targets = math.resolveTargetIndices(o, docMeta.totalArtboards, docMeta.activeIndex);
    var pgLabel = docMeta.totalArtboards + (docMeta.totalArtboards === 1 ? " pg" : " pgs");
    elDocInfo.textContent = pgLabel + " (" + targets.length + " target) · " + wU + "×" + hU + " " + currentUnit;
  }

  function syncLayerToggleBtns() {
    if (btnVis) {
      btnVis.textContent = docMeta.layerVisible ? "Hide" : "Show";
      btnVis.setAttribute("aria-pressed", docMeta.layerVisible ? "false" : "true");
    }
    if (btnLock) {
      btnLock.textContent = docMeta.layerLocked ? "Unlock" : "Lock";
      btnLock.setAttribute("aria-pressed", docMeta.layerLocked ? "true" : "false");
    }
  }

  /* ---------- Live SVG Single / Facing Spread Preview ---------- */

  function renderPageSvg(xOff, yOff, pW, pH, plan, label, isInvalid) {
    var wPt = docMeta.activeW > 1 ? docMeta.activeW : 595.28;
    var hPt = docMeta.activeH > 1 ? docMeta.activeH : 841.89;
    var sx = pW / wPt;
    var sy = pH / hPt;
    var s = [];

    // Bleed dashed outline
    if (plan && plan.valid && plan.bleedBox) {
      var bPad = Math.min(6, Math.max(2, plan.bleedBox.bleedPt * sx));
      s.push('<rect x="' + (xOff - bPad).toFixed(1) + '" y="' + (yOff - bPad).toFixed(1) +
        '" width="' + (pW + bPad * 2).toFixed(1) + '" height="' + (pH + bPad * 2).toFixed(1) +
        '" fill="none" stroke="#ec008c" stroke-width="0.9" stroke-dasharray="2.5,2" opacity="0.8"/>');
    }

    // Artboard paper rectangle
    s.push('<rect x="' + xOff.toFixed(1) + '" y="' + yOff.toFixed(1) +
      '" width="' + pW.toFixed(1) + '" height="' + pH.toFixed(1) +
      '" fill="var(--surface-input)" stroke="var(--border-strong)" stroke-width="1"/>');

    if (!plan || !plan.valid || isInvalid) {
      s.push('<text x="' + (xOff + pW / 2).toFixed(1) + '" y="' + (yOff + pH / 2 + 3).toFixed(1) +
        '" text-anchor="middle" fill="#e05252" font-size="9" font-weight="600">Exceeds size</text>');
      return s.join("");
    }

    var bx = xOff + plan.box.left * sx;
    var by = yOff + plan.box.top * sy;
    var bw = plan.box.width * sx;
    var bh = plan.box.height * sy;

    // Live area tint + margin border
    s.push('<rect x="' + bx.toFixed(1) + '" y="' + by.toFixed(1) +
      '" width="' + bw.toFixed(1) + '" height="' + bh.toFixed(1) +
      '" fill="rgba(0,174,239,0.09)" stroke="#00aeef" stroke-width="1"/>');

    // Columns
    for (var c = 0; c < plan.colLines.length; c++) {
      var cx = xOff + plan.colLines[c] * sx;
      s.push('<line x1="' + cx.toFixed(1) + '" y1="' + by.toFixed(1) +
        '" x2="' + cx.toFixed(1) + '" y2="' + (by + bh).toFixed(1) +
        '" stroke="#00aeef" stroke-width="0.65" opacity="0.65"/>');
    }
    // Rows
    for (var r = 0; r < plan.rowLines.length; r++) {
      var ry = yOff + plan.rowLines[r] * sy;
      s.push('<line x1="' + bx.toFixed(1) + '" y1="' + ry.toFixed(1) +
        '" x2="' + (bx + bw).toFixed(1) + '" y2="' + ry.toFixed(1) +
        '" stroke="#00aeef" stroke-width="0.65" opacity="0.65"/>');
    }
    // Header / Footer
    if (plan.headerY !== null) {
      var hy = yOff + plan.headerY * sy;
      s.push('<line x1="' + bx.toFixed(1) + '" y1="' + hy.toFixed(1) +
        '" x2="' + (bx + bw).toFixed(1) + '" y2="' + hy.toFixed(1) +
        '" stroke="#f28c26" stroke-width="0.8" stroke-dasharray="2,1.5"/>');
    }
    if (plan.footerY !== null) {
      var fy = yOff + plan.footerY * sy;
      s.push('<line x1="' + bx.toFixed(1) + '" y1="' + fy.toFixed(1) +
        '" x2="' + (bx + bw).toFixed(1) + '" y2="' + fy.toFixed(1) +
        '" stroke="#f28c26" stroke-width="0.8" stroke-dasharray="2,1.5"/>');
    }
    // Center cross
    if (plan.centerX !== null && plan.centerY !== null) {
      var mx = xOff + plan.centerX * sx;
      var my = yOff + plan.centerY * sy;
      s.push('<line x1="' + mx.toFixed(1) + '" y1="' + by.toFixed(1) +
        '" x2="' + mx.toFixed(1) + '" y2="' + (by + bh).toFixed(1) +
        '" stroke="#f28c26" stroke-width="0.7" stroke-dasharray="2,2" opacity="0.85"/>');
      s.push('<line x1="' + bx.toFixed(1) + '" y1="' + my.toFixed(1) +
        '" x2="' + (bx + bw).toFixed(1) + '" y2="' + my.toFixed(1) +
        '" stroke="#f28c26" stroke-width="0.7" stroke-dasharray="2,2" opacity="0.85"/>');
    }

    // Page badge inside live box
    s.push('<text x="' + (bx + bw / 2).toFixed(1) + '" y="' + (by + bh / 2 + 3).toFixed(1) +
      '" text-anchor="middle" fill="var(--text-secondary)" font-size="9" font-weight="600">' + label + '</text>');
    return s.join("");
  }

  function renderPreview() {
    if (!elPreviewBox) return;
    updateDocInfoLabel();
    var o = getPayload();
    var wPt = docMeta.activeW > 1 ? docMeta.activeW : 595.28;
    var hPt = docMeta.activeH > 1 ? docMeta.activeH : 841.89;
    var aspect = wPt / hPt;
    var isSpread = (currentLayout !== "uniform");

    var svgW = 196;
    var svgH = 124;
    var maxH = 88;
    var maxPageW = isSpread ? 78 : 140;
    var pH = maxH;
    var pW = pH * aspect;
    if (pW > maxPageW) {
      pW = maxPageW;
      pH = pW / aspect;
    }
    var y0 = (svgH - 18 - pH) * 0.5 + 4;
    var parts = [];

    if (!isSpread) {
      var planSingle = math.computeArtboardPlan(wPt, hPt, o, o.startPage);
      var x0 = (svgW - pW) * 0.5;
      parts.push(renderPageSvg(x0, y0, pW, pH, planSingle, "Single"));
      var foot = planSingle.valid
        ? ("Live: " + math.fromPt(planSingle.box.width, currentUnit) + " × " + math.fromPt(planSingle.box.height, currentUnit) + " " + currentUnit)
        : "Margins exceed artboard";
      parts.push('<text x="' + (svgW / 2) + '" y="' + (svgH - 4) + '" text-anchor="middle" fill="var(--text-muted)" font-size="9">' + foot + '</text>');
    } else {
      var planOdd  = math.computeArtboardPlan(wPt, hPt, o, 1);
      var planEven = math.computeArtboardPlan(wPt, hPt, o, 2);
      var leftPlan  = (currentDir === "ltr") ? planEven : planOdd;
      var rightPlan = (currentDir === "ltr") ? planOdd  : planEven;
      var leftLbl   = (currentDir === "ltr") ? "Even (2)" : "Odd (1)";
      var rightLbl  = (currentDir === "ltr") ? "Odd (1)"  : "Even (2)";

      var xLeft = (svgW - pW * 2) * 0.5;
      var xRight = xLeft + pW;
      parts.push(renderPageSvg(xLeft, y0, pW, pH, leftPlan, leftLbl));
      parts.push(renderPageSvg(xRight, y0, pW, pH, rightPlan, rightLbl));

      // Center spine line
      parts.push('<line x1="' + xRight.toFixed(1) + '" y1="' + (y0 - 4).toFixed(1) +
        '" x2="' + xRight.toFixed(1) + '" y2="' + (y0 + pH + 4).toFixed(1) +
        '" stroke="#f26711" stroke-width="1.4" stroke-dasharray="3,2"/>');

      var footTxt = (planOdd.valid && planEven.valid)
        ? ("Spine (" + currentDir.toUpperCase() + ") · Live " + math.fromPt(planOdd.box.width, currentUnit) + "×" + math.fromPt(planOdd.box.height, currentUnit) + " " + currentUnit)
        : "Margins exceed artboard";
      parts.push('<text x="' + (svgW / 2) + '" y="' + (svgH - 4) + '" text-anchor="middle" fill="var(--text-muted)" font-size="9">' + footTxt + '</text>');
    }

    elPreviewBox.innerHTML = '<svg class="mrg-preview-svg" viewBox="0 0 ' + svgW + ' ' + svgH + '" role="img" aria-label="Margin layout preview">' + parts.join("") + "</svg>";
  }

  function schedulePreview() {
    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(renderPreview, 30);
  }

  function inspectDoc(silent) {
    var onInspect = function (res) {
      if (!res || !res.data) return;
      var d = res.data;
      docMeta.totalArtboards = d.totalArtboards || 1;
      docMeta.activeIndex    = d.activeIndex || 0;
      docMeta.activeW        = d.activeW || 595.28;
      docMeta.activeH        = d.activeH || 841.89;
      docMeta.hasLayer       = !!d.hasLayer;
      docMeta.layerLocked    = !!d.layerLocked;
      docMeta.layerVisible   = d.layerVisible !== false;
      if (d.unit && !userPickedUnit && d.unit !== currentUnit) {
        convertAllUnits(d.unit);
        if (elUnit) {
          elUnit.value = d.unit;
          if (elUnit._syncCustomTrigger) elUnit._syncCustomTrigger();
        }
      }
      syncLayerToggleBtns();
      renderPreview();
    };
    if (silent) {
      evalHostBg("Artis_Margins_inspect", [], onInspect);
    } else {
      evalHost("Artis_Margins_inspect", [], btnInspect, onInspect, false);
    }
  }

  function applyPreset(key) {
    var p = math.getPresetInUnit(key, currentUnit);
    if (!p) return;
    setLayoutMode(p.layoutMode, true);
    if (p.layoutMode === "facing") {
      if (elFTop) elFTop.value = String(p.top);
      if (elFBottom) elFBottom.value = String(p.bottom);
      if (elFInside) elFInside.value = String(p.inside);
      if (elFOutside) elFOutside.value = String(p.outside);
      if (currentScope === "active" && docMeta.totalArtboards > 1) setScope("all", true);
    } else {
      if (elTop) elTop.value = String(p.top);
      if (elBottom) elBottom.value = String(p.bottom);
      if (elLeft) elLeft.value = String(p.left);
      if (elRight) elRight.value = String(p.right);
    }
    if (elCols) elCols.value = String(p.cols);
    if (elColGutter) elColGutter.value = String(p.colGutter);
    if (elRows) elRows.value = String(p.rows);
    if (elRowGutter) elRowGutter.value = String(p.rowGutter);
    if (elShowBleed) elShowBleed.checked = !!p.showBleed;
    if (elBleed) elBleed.value = String(p.bleed);
    if (elShowHF) elShowHF.checked = !!p.showHeaderFooter;
    if (elHdrOff) elHdrOff.value = String(p.headerOffset);
    if (elFtrOff) elFtrOff.value = String(p.footerOffset);
    renderPreview();
    fitHeight();
    showToast("Loaded preset: " + math.PRESETS[key].label, "idle");
  }

  function runApply() {
    var payload = getPayload();
    evalHost("Artis_Margins_apply", [payload], btnApply, function (res) {
      if (res && res.data) {
        docMeta.hasLayer = true;
        docMeta.layerLocked = !!res.data.layerLocked;
        docMeta.layerVisible = res.data.layerVisible !== false;
        syncLayerToggleBtns();
      }
    });
  }

  var MRG_PERSIST_IDS = [
    "mrg-unit", "mrg-range", "mrg-range-parity", "mrg-start-page",
    "mrg-top", "mrg-bottom", "mrg-left", "mrg-right",
    "mrg-f-top", "mrg-f-bottom", "mrg-f-inside", "mrg-f-outside",
    "mrg-odd-top", "mrg-odd-bottom", "mrg-odd-left", "mrg-odd-right",
    "mrg-even-top", "mrg-even-bottom", "mrg-even-left", "mrg-even-right",
    "mrg-cols", "mrg-col-gutter", "mrg-rows", "mrg-row-gutter",
    "mrg-show-bleed", "mrg-bleed", "mrg-show-center", "mrg-center-to",
    "mrg-show-hf", "mrg-hdr-off", "mrg-ftr-off",
    "mrg-guide-style", "mrg-guide-shape", "mrg-replace", "mrg-lock-layer"
  ];

  function init() {
    if (typeof bridge.initPersistedControls === "function") {
      bridge.initPersistedControls(MRG_PERSIST_IDS);
    }

    try {
      var sScope = localStorage.getItem("artis_mrg_scope");
      if (sScope) currentScope = sScope;
      var sLayout = localStorage.getItem("artis_mrg_layout");
      if (sLayout) currentLayout = sLayout;
      var sDir = localStorage.getItem("artis_mrg_dir");
      if (sDir) currentDir = sDir;
      if (localStorage.getItem("artis_mrg_linked") === "true") isLinked = true;
    } catch (e) {}

    if (elUnit) {
      currentUnit = elUnit.value || "mm";
      elUnit.addEventListener("change", function () {
        userPickedUnit = true;
        convertAllUnits(elUnit.value);
      });
      window.addEventListener("artis:docUnit", function (e) {
        var d = e && e.detail;
        if (!d || !d.unit) return;
        if (d.changed) userPickedUnit = false;
        if (userPickedUnit) return;
        if (d.unit !== currentUnit) {
          convertAllUnits(d.unit);
          elUnit.value = d.unit;
          if (elUnit._syncCustomTrigger) elUnit._syncCustomTrigger();
        }
      });
    }

    scopeBtns.forEach(function (b) {
      b.addEventListener("click", function () { setScope(b.getAttribute("data-mrg-scope"), false); });
    });
    layoutBtns.forEach(function (b) {
      b.addEventListener("click", function () { setLayoutMode(b.getAttribute("data-mrg-layout"), false); });
    });
    dirBtns.forEach(function (b) {
      b.addEventListener("click", function () { setDirection(b.getAttribute("data-mrg-dir")); });
    });
    presetBtns.forEach(function (b) {
      b.addEventListener("click", function () { applyPreset(b.getAttribute("data-mrg-preset")); });
    });

    if (btnLink) {
      btnLink.addEventListener("click", function () { setLinked(!isLinked); });
    }

    // Linked mirroring on Uniform & Facing inputs
    [elTop, elBottom, elLeft, elRight].forEach(function (inp) {
      if (!inp) return;
      inp.addEventListener("input", function () {
        if (isLinked && currentLayout === "uniform") {
          var v = inp.value;
          [elTop, elBottom, elLeft, elRight].forEach(function (other) {
            if (other && other !== inp) other.value = v;
          });
        }
        schedulePreview();
      });
    });

    [elFTop, elFBottom, elFInside, elFOutside].forEach(function (inp) {
      if (!inp) return;
      inp.addEventListener("input", function () {
        if (isLinked && currentLayout === "facing") {
          var v = inp.value;
          [elFTop, elFBottom, elFInside, elFOutside].forEach(function (other) {
            if (other && other !== inp) other.value = v;
          });
        }
        schedulePreview();
      });
    });

    // Mirror Odd -> Even (swaps Left <-> Right, copies Top & Bottom)
    if (btnMirror) {
      btnMirror.addEventListener("click", function () {
        if (elEvenTop && elOddTop) elEvenTop.value = elOddTop.value;
        if (elEvenBottom && elOddBottom) elEvenBottom.value = elOddBottom.value;
        if (elEvenLeft && elOddRight) elEvenLeft.value = elOddRight.value;
        if (elEvenRight && elOddLeft) elEvenRight.value = elOddLeft.value;
        schedulePreview();
        showToast("Mirrored Odd → Even (Left ↔ Right swapped).", "idle");
      });
    }

    // Live preview updates on all remaining inputs/selects/checkboxes
    var liveEls = [
      elRange, elRangeParity, elStartPage,
      elOddTop, elOddBottom, elOddLeft, elOddRight,
      elEvenTop, elEvenBottom, elEvenLeft, elEvenRight,
      elCols, elColGutter, elRows, elRowGutter,
      elShowBleed, elBleed, elShowCenter, elCenterTo,
      elShowHF, elHdrOff, elFtrOff, elGuideStyle, elGuideShape
    ];
    liveEls.forEach(function (el) {
      if (!el) return;
      el.addEventListener("input", schedulePreview);
      el.addEventListener("change", schedulePreview);
    });

    // Enter inside any numeric/range input applies immediately
    DIMENSION_INPUTS.concat([elRange, elStartPage, elCols, elRows]).forEach(function (inp) {
      if (!inp) return;
      inp.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          inp.blur();
          runApply();
        }
      });
    });

    if (elAdvGroup) {
      elAdvGroup.addEventListener("toggle", fitHeight);
    }

    if (btnInspect) btnInspect.addEventListener("click", function () { inspectDoc(false); });
    if (btnApply) btnApply.addEventListener("click", runApply);

    if (btnClearTgt) {
      btnClearTgt.addEventListener("click", function () {
        var p = getPayload();
        p.clearMode = "target";
        evalHost("Artis_Margins_clear", [p], btnClearTgt);
      });
    }
    if (btnClearAll) {
      btnClearAll.addEventListener("click", function () {
        evalHost("Artis_Margins_clear", [{ clearMode: "all" }], btnClearAll, function () {
          docMeta.hasLayer = false;
        });
      });
    }
    if (btnVis) {
      btnVis.addEventListener("click", function () {
        evalHost("Artis_Margins_toggleLayer", ["visible"], btnVis, function (res) {
          if (res && res.data) {
            docMeta.layerVisible = !!res.data.layerVisible;
            docMeta.layerLocked = !!res.data.layerLocked;
            syncLayerToggleBtns();
          }
        });
      });
    }
    if (btnLock) {
      btnLock.addEventListener("click", function () {
        evalHost("Artis_Margins_toggleLayer", ["lock"], btnLock, function (res) {
          if (res && res.data) {
            docMeta.layerVisible = !!res.data.layerVisible;
            docMeta.layerLocked = !!res.data.layerLocked;
            syncLayerToggleBtns();
          }
        });
      });
    }

    if (typeof bridge.registerTabReset === "function") {
      bridge.registerTabReset("margins", function () {
        userPickedUnit = false;
        if (typeof bridge.resetPersistedControls === "function") {
          bridge.resetPersistedControls(MRG_PERSIST_IDS);
        }
        try {
          localStorage.removeItem("artis_mrg_scope");
          localStorage.removeItem("artis_mrg_layout");
          localStorage.removeItem("artis_mrg_dir");
          localStorage.removeItem("artis_mrg_linked");
        } catch (e) {}
        currentUnit = (elUnit && elUnit.value) ? elUnit.value : "mm";
        setScope("active", true);
        setLayoutMode("uniform", true);
        setDirection("ltr");
        setLinked(false);
        renderPreview();
        showToast("Restored Margins defaults", "idle");
      });
    }

    setScope(currentScope, true);
    setLayoutMode(currentLayout, true);
    setDirection(currentDir);
    setLinked(isLinked);
    syncLayerToggleBtns();
    renderPreview();

    window.ArtisMarginsRefresh = function () {
      inspectDoc(true);
    };
  }

  init();
})();
