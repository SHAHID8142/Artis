/* ============================================================================
 * ARTIS — Automated Text Tab Stops Manager UI Controller
 * Modular & cleanly removable via ARTIS_FEATURES.tabsManager
 * ========================================================================== */
(function () {
  var bridge = window.ArtisBridge;
  var math = window.ArtisTabsMath;
  if (!bridge || !math) return;
  if (bridge.features && bridge.features.tabsManager === false) return;

  var panel = document.getElementById("panel-tabs");
  if (!panel) return;

  var evalHost = bridge.evalHost;
  var evalHostBg = bridge.evalHostBg || evalHost;
  var showToast = bridge.showToast;

  var elUnit = document.getElementById("tabs-unit");
  var elWidthWrap = document.getElementById("tabs-width-wrap");
  var elWidth = document.getElementById("tabs-width");
  var elMode = document.getElementById("tabs-mode");
  var elCount = document.getElementById("tabs-count");
  var elStart = document.getElementById("tabs-start");
  var elEndWrap = document.getElementById("tabs-end-wrap");
  var elEnd = document.getElementById("tabs-end");
  var elStep = document.getElementById("tabs-step");
  var elAlign = document.getElementById("tabs-align");
  var elPattern = document.getElementById("tabs-pattern");
  var elLeaderPreset = document.getElementById("tabs-leader-preset");
  var elLeaderCustom = document.getElementById("tabs-leader-custom");
  var elLeaderScope = document.getElementById("tabs-leader-scope");
  var elDecWrap = document.getElementById("tabs-dec-wrap");
  var elDecimalChar = document.getElementById("tabs-decimal-char");
  var elApplyMode = document.getElementById("tabs-apply-mode");
  var elScope = document.getElementById("tabs-scope");
  var elShiftAmt = document.getElementById("tabs-shift-amt");
  var elAdvanced = document.getElementById("tabs-advanced");

  var elSelInfo = document.getElementById("tabs-sel-info");
  var elRulerBox = document.getElementById("tabs-ruler-box");
  var elStopList = document.getElementById("tabs-stop-list");
  var elStopCountBadge = document.getElementById("tabs-stop-count");

  var btnRead = document.getElementById("btn-tabs-read");
  var btnMatchDetected = document.getElementById("btn-tabs-match-detected");
  var btnGenerate = document.getElementById("btn-tabs-generate");
  var btnGenApply = document.getElementById("btn-tabs-gen-apply");
  var btnAddStop = document.getElementById("btn-tabs-add-stop");
  var btnShiftMinus = document.getElementById("btn-tabs-shift-minus");
  var btnShiftPlus = document.getElementById("btn-tabs-shift-plus");
  var btnScaleFit = document.getElementById("btn-tabs-scale-fit");
  var btnSort = document.getElementById("btn-tabs-sort");
  var btnClearList = document.getElementById("btn-tabs-clear-list");
  var btnClearText = document.getElementById("btn-tabs-clear-text");
  var btnApply = document.getElementById("btn-tabs-apply");

  var presetBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-tabs-preset]"));
  var quickAlignBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-quick-align]"));

  var currentUnit = "mm";
  var lastDocUnit = null;
  var userPickedUnit = false;
  var userEditedDist = false;
  var lastFrameWidthPt = math.toPt(100, "mm");
  var detectedTabChars = 0;
  var stops = []; // [{ posPt, align, decimalChar, leader }]
  var highlightedIndex = -1;

  var DEFAULT_DIST_BY_UNIT = { mm: 20, cm: 2, "in": 0.5, pt: 36, px: 36 };
  var DEFAULT_SHIFT_BY_UNIT = { mm: 5, cm: 0.5, "in": 0.25, pt: 10, px: 10 };

  function adoptDocUnit(docUnit) {
    if (!docUnit || !math.VALID_UNITS[docUnit]) return;
    var docSwitched = (lastDocUnit !== null && lastDocUnit !== docUnit);
    lastDocUnit = docUnit;
    if (docSwitched) userPickedUnit = false;
    if (userPickedUnit) return;
    if (docUnit !== currentUnit) {
      if (!userEditedDist) {
        // Use a clean round distance for the document's ruler unit (e.g. 0.5 in, 20 mm, 2 cm, 36 pt)
        currentUnit = docUnit;
        if (elUnit) {
          elUnit.value = docUnit;
          if (elUnit._syncCustomTrigger) elUnit._syncCustomTrigger();
        }
        if (elStep) elStep.value = String(DEFAULT_DIST_BY_UNIT[docUnit] || 20);
        if (elShiftAmt) elShiftAmt.value = String(DEFAULT_SHIFT_BY_UNIT[docUnit] || 5);
        if (elWidth) elWidth.value = String(math.fromPt(lastFrameWidthPt, docUnit));
        rebuildFromQuickControls();
      } else {
        switchUnit(docUnit);
        if (elUnit) {
          elUnit.value = docUnit;
          if (elUnit._syncCustomTrigger) elUnit._syncCustomTrigger();
        }
      }
    }
  }

  var ALIGN_META = {
    left:    { short: "L", label: "Left",    color: "#4b8bf4" },
    center:  { short: "C", label: "Center",  color: "#e6a23c" },
    right:   { short: "R", label: "Right",   color: "#54b87e" },
    decimal: { short: "D", label: "Decimal", color: "#b07ef2" }
  };

  function fmtVal(pt) {
    var v = math.fromPt(pt, currentUnit);
    return String(Math.round(v * 100) / 100);
  }

  function getLeaderValue() {
    if (!elLeaderPreset) return "";
    var v = elLeaderPreset.value;
    if (v === "custom") return elLeaderCustom ? String(elLeaderCustom.value || "").slice(0, 8) : "";
    return v;
  }

  function syncQuickAlignButtons(alignKey) {
    quickAlignBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-quick-align") === alignKey ? "true" : "false");
    });
  }

  function syncModeVisibility() {
    var mode = elMode ? elMode.value : "fixed";
    var isFixed = (mode === "fixed");
    if (elEndWrap) elEndWrap.hidden = isFixed;
    if (elWidthWrap) elWidthWrap.hidden = isFixed;
    if (elLeaderCustom && elLeaderPreset) {
      elLeaderCustom.hidden = (elLeaderPreset.value !== "custom");
    }
    if (elDecWrap && elAlign) {
      elDecWrap.hidden = (elAlign.value !== "decimal");
    }
    if (elAlign) syncQuickAlignButtons(elAlign.value);
  }

  /* Rebuild stops live when the user adjusts Simple Quick Bar (Count / Distance) */
  function rebuildFromQuickControls() {
    var count = Math.max(1, Math.min(50, parseInt(elCount ? elCount.value : "3", 10) || 1));
    var stepPt = math.toPt(elStep ? elStep.value : 20, currentUnit);
    if (!isFinite(stepPt) || stepPt <= 0.1) return;
    if (elMode && elMode.value !== "fixed") {
      elMode.value = "fixed";
      if (elMode._syncCustomTrigger) elMode._syncCustomTrigger();
    }
    stops = math.generateStops({
      mode: "fixed",
      count: count,
      widthPt: lastFrameWidthPt || 283.465,
      startPt: math.toPt(elStart ? elStart.value : 0, currentUnit),
      stepPt: stepPt,
      align: elAlign ? elAlign.value : "left",
      alignPattern: elPattern ? elPattern.value : "uniform",
      leader: getLeaderValue(),
      leaderScope: elLeaderScope ? elLeaderScope.value : "last",
      decimalChar: elDecimalChar ? elDecimalChar.value : "."
    });
    highlightedIndex = stops.length > 0 ? 0 : -1;
    renderAll();
  }

  function switchUnit(newUnit) {
    if (!math.VALID_UNITS[newUnit] || newUnit === currentUnit) return;
    var unitFields = [elWidth, elStart, elEnd, elStep, elShiftAmt];
    unitFields.forEach(function (inp) {
      if (!inp || inp.value === "") return;
      var pt = math.toPt(inp.value, currentUnit);
      inp.value = String(math.fromPt(pt, newUnit));
    });
    currentUnit = newUnit;
    renderAll();
  }

  /* ========================================================================
   * LIVE SVG TAB RULER PREVIEW
   * ====================================================================== */
  function renderRuler() {
    if (!elRulerBox) return;
    var widthPt = Math.max(10, math.toPt(elWidth ? elWidth.value : 100, currentUnit) || lastFrameWidthPt || 283.465);
    var maxStopPt = 0;
    for (var i = 0; i < stops.length; i++) {
      if (stops[i].posPt > maxStopPt) maxStopPt = stops[i].posPt;
    }
    var spanPt = Math.max(widthPt, maxStopPt * 1.04);
    var spanUnit = Math.max(1, math.fromPt(spanPt, currentUnit));

    var svgW = 540;
    var svgH = 58;
    var padL = 14;
    var padR = 18;
    var trackW = svgW - padL - padR;

    function xOf(pt) {
      return padL + (pt / spanPt) * trackW;
    }

    // Choose clean tick interval
    var rawTick = spanUnit / 8;
    var mag = Math.pow(10, Math.floor(Math.log(rawTick) / Math.LN10));
    var norm = rawTick / mag;
    var tickStep = (norm <= 1.5 ? 1 : (norm <= 3 ? 2 : (norm <= 7 ? 5 : 10))) * mag;
    if (!isFinite(tickStep) || tickStep <= 0) tickStep = 10;

    var parts = [];
    parts.push('<svg class="tabs-ruler-svg" viewBox="0 0 ' + svgW + ' ' + svgH + '" preserveAspectRatio="none">');

    // Frame width background band
    var frameRightX = xOf(widthPt);
    parts.push('<rect x="' + padL + '" y="22" width="' + Math.max(2, frameRightX - padL) + '" height="28" rx="2" fill="var(--surface-input)" stroke="var(--border-subtle)" stroke-width="1"/>');
    // Right frame edge marker
    parts.push('<line x1="' + frameRightX.toFixed(1) + '" y1="16" x2="' + frameRightX.toFixed(1) + '" y2="52" stroke="var(--accent)" stroke-width="1" stroke-dasharray="2,2" opacity="0.65"/>');

    // Ruler baseline & ticks
    parts.push('<line x1="' + padL + '" y1="22" x2="' + (svgW - padR) + '" y2="22" stroke="var(--border-input)" stroke-width="1"/>');
    for (var tv = 0; tv <= spanUnit + tickStep * 0.01; tv += tickStep) {
      var tx = xOf(math.toPt(tv, currentUnit));
      if (tx > svgW - padR + 1) break;
      parts.push('<line x1="' + tx.toFixed(1) + '" y1="16" x2="' + tx.toFixed(1) + '" y2="22" stroke="var(--text-muted)" stroke-width="1"/>');
      var lbl = (Math.round(tv * 100) / 100) + (tv === 0 ? (" " + currentUnit) : "");
      parts.push('<text x="' + tx.toFixed(1) + '" y="12" text-anchor="' + (tv === 0 ? "start" : "middle") + '" font-size="8.5" fill="var(--text-muted)" font-family="var(--font-mono)">' + lbl + '</text>');
    }

    // Leader lines preview & tab pins
    var prevX = padL;
    for (var s = 0; s < stops.length; s++) {
      var st = stops[s];
      var sx = xOf(st.posPt);
      var meta = ALIGN_META[st.align] || ALIGN_META.left;
      var isHi = (s === highlightedIndex);

      if (st.leader && sx - prevX > 8) {
        parts.push('<line x1="' + (prevX + 4).toFixed(1) + '" y1="40" x2="' + (sx - 4).toFixed(1) + '" y2="40" stroke="' + meta.color + '" stroke-width="1.2" stroke-dasharray="1.5,3" opacity="0.7"/>');
      }

      parts.push('<g class="tabs-ruler-pin' + (isHi ? ' is-active' : '') + '" data-pin-idx="' + s + '">');
      // Wide invisible hit area for effortless drag/click
      parts.push('<rect x="' + (sx - 8).toFixed(1) + '" y="18" width="16" height="36" fill="transparent"/>');
      parts.push('<line x1="' + sx.toFixed(1) + '" y1="22" x2="' + sx.toFixed(1) + '" y2="50" stroke="' + meta.color + '" stroke-width="' + (isHi ? "2" : "1.2") + '" opacity="0.9"/>');
      // Alignment glyph at top of track
      if (st.align === "left") {
        parts.push('<path d="M' + sx.toFixed(1) + ' 33 L' + sx.toFixed(1) + ' 24 L' + (sx + 6).toFixed(1) + ' 24" fill="none" stroke="' + meta.color + '" stroke-width="2" stroke-linecap="round"/>');
      } else if (st.align === "right") {
        parts.push('<path d="M' + sx.toFixed(1) + ' 33 L' + sx.toFixed(1) + ' 24 L' + (sx - 6).toFixed(1) + ' 24" fill="none" stroke="' + meta.color + '" stroke-width="2" stroke-linecap="round"/>');
      } else if (st.align === "center") {
        parts.push('<path d="M' + (sx - 5).toFixed(1) + ' 24 L' + (sx + 5).toFixed(1) + ' 24 M' + sx.toFixed(1) + ' 24 L' + sx.toFixed(1) + ' 33" fill="none" stroke="' + meta.color + '" stroke-width="2" stroke-linecap="round"/>');
      } else {
        parts.push('<path d="M' + (sx - 5).toFixed(1) + ' 24 L' + (sx + 5).toFixed(1) + ' 24 M' + sx.toFixed(1) + ' 24 L' + sx.toFixed(1) + ' 33" fill="none" stroke="' + meta.color + '" stroke-width="2" stroke-linecap="round"/>');
        parts.push('<circle cx="' + (sx + 4).toFixed(1) + '" cy="31" r="1.6" fill="' + meta.color + '"/>');
      }
      parts.push('<text x="' + sx.toFixed(1) + '" y="47" text-anchor="middle" font-size="8" font-weight="600" fill="' + meta.color + '" font-family="var(--font-mono)">' + (s + 1) + meta.short + '</text>');
      parts.push('</g>');
      prevX = sx;
    }

    parts.push('</svg>');
    elRulerBox.innerHTML = parts.join("");

    // Click & drag-to-reposition pins directly along the ruler
    var pins = elRulerBox.querySelectorAll("[data-pin-idx]");
    for (var pi = 0; pi < pins.length; pi++) {
      (function (pinEl) {
        pinEl.addEventListener("mousedown", function (ev) {
          if (ev.button !== 0) return;
          ev.preventDefault();
          ev.stopPropagation();
          var idx = parseInt(pinEl.getAttribute("data-pin-idx"), 10);
          if (isNaN(idx) || !stops[idx]) return;
          highlightedIndex = idx;
          var startX = ev.clientX;
          var moved = false;

          function onMove(mv) {
            if (Math.abs(mv.clientX - startX) > 2) moved = true;
            var rect = elRulerBox.getBoundingClientRect();
            var relSvgX = ((mv.clientX - rect.left) / Math.max(1, rect.width)) * svgW;
            var frac = Math.max(0.005, Math.min(1, (relSvgX - padL) / trackW));
            var rawPt = frac * spanPt;
            // Snap gently to 0.5mm / 0.05in / 1pt unless Shift held for fine control
            var unitVal = math.fromPt(rawPt, currentUnit);
            var snap = mv.shiftKey ? 0.01 : (currentUnit === "in" ? 0.05 : (currentUnit === "cm" ? 0.1 : 0.5));
            unitVal = Math.max(snap, Math.round(unitVal / snap) * snap);
            stops[idx].posPt = math.roundPt(math.toPt(unitVal, currentUnit));
            renderRuler();
            var row = elStopList ? elStopList.querySelector('[data-stop-row="' + idx + '"]') : null;
            if (row) {
              var posInput = row.querySelector(".tabs-row-pos");
              if (posInput) posInput.value = fmtVal(stops[idx].posPt);
            }
          }

          function onUp() {
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
            if (!moved) {
              renderRuler();
              var row = elStopList ? elStopList.querySelector('[data-stop-row="' + idx + '"]') : null;
              if (row) {
                var prevActive = elStopList.querySelectorAll(".tabs-stop-row.is-active");
                for (var k = 0; k < prevActive.length; k++) prevActive[k].classList.remove("is-active");
                row.classList.add("is-active");
                if (row.scrollIntoView) row.scrollIntoView({ block: "nearest" });
              }
            }
          }

          window.addEventListener("mousemove", onMove);
          window.addEventListener("mouseup", onUp);
        });
      })(pins[pi]);
    }
  }

  /* ========================================================================
   * EDITABLE PER-TAB STOP ROWS
   * ====================================================================== */
  function renderStopList() {
    if (!elStopList) return;
    if (elStopCountBadge) {
      elStopCountBadge.textContent = stops.length + (stops.length === 1 ? " stop" : " stops");
    }

    if (stops.length === 0) {
      elStopList.innerHTML = '<div class="tabs-empty-state">No tab stops yet — set Count &amp; click <strong>Generate</strong>, pick a Preset, or click <strong>+ Add</strong>.</div>';
      return;
    }

    elStopList.innerHTML = "";
    stops.forEach(function (st, idx) {
      var row = document.createElement("div");
      row.className = "tabs-stop-row" + (idx === highlightedIndex ? " is-active" : "");
      row.setAttribute("data-stop-row", String(idx));

      // # index badge
      var num = document.createElement("span");
      num.className = "tabs-row-idx";
      num.textContent = "#" + (idx + 1);
      row.appendChild(num);

      // Position numeric input (enhanced with ▲/▼ stepper)
      var posWrap = document.createElement("div");
      posWrap.className = "tabs-row-pos-wrap";
      var posInp = document.createElement("input");
      posInp.type = "number";
      posInp.className = "input input-num-xs tabs-row-pos";
      posInp.min = "0.1";
      posInp.step = (currentUnit === "in") ? "0.125" : (currentUnit === "cm" ? "0.5" : "1");
      posInp.value = fmtVal(st.posPt);
      posInp.setAttribute("aria-label", "Tab " + (idx + 1) + " position (" + currentUnit + ")");
      posInp.addEventListener("input", function () {
        var pt = math.toPt(posInp.value, currentUnit);
        if (isFinite(pt) && pt > 0.05) {
          stops[idx].posPt = math.roundPt(pt);
          highlightedIndex = idx;
          renderRuler();
        }
      });
      posInp.addEventListener("focus", function () {
        highlightedIndex = idx;
        renderRuler();
      });
      posWrap.appendChild(posInp);
      row.appendChild(posWrap);

      // Unit suffix tag
      var uTag = document.createElement("span");
      uTag.className = "swatch-tag tabs-row-unit";
      uTag.textContent = currentUnit;
      row.appendChild(uTag);

      // 4-way Alignment Segmented Buttons (L / C / R / D)
      var seg = document.createElement("div");
      seg.className = "tabs-align-seg";
      ["left", "center", "right", "decimal"].forEach(function (alKey) {
        var m = ALIGN_META[alKey];
        var ab = document.createElement("button");
        ab.type = "button";
        ab.tabIndex = -1;
        ab.className = "btn tabs-align-btn";
        ab.setAttribute("aria-pressed", st.align === alKey ? "true" : "false");
        ab.setAttribute("data-align-key", alKey);
        ab.setAttribute("data-tip", m.label + " align");
        ab.textContent = m.short;
        ab.addEventListener("click", function () {
          stops[idx].align = alKey;
          highlightedIndex = idx;
          renderAll();
        });
        seg.appendChild(ab);
      });
      row.appendChild(seg);

      // Decimal char input (only shown for Decimal alignment)
      if (st.align === "decimal") {
        var decInp = document.createElement("input");
        decInp.type = "text";
        decInp.maxLength = 1;
        decInp.className = "input tabs-row-dec";
        decInp.value = st.decimalChar || ".";
        decInp.setAttribute("data-tip", "Decimal character (e.g. . or ,)");
        decInp.setAttribute("aria-label", "Decimal character");
        decInp.addEventListener("input", function () {
          stops[idx].decimalChar = decInp.value ? decInp.value.charAt(0) : ".";
        });
        row.appendChild(decInp);
      }

      // Leader compact input (quick dot/dash/underscore or custom)
      var ldWrap = document.createElement("div");
      ldWrap.className = "tabs-row-leader-wrap";
      var ldInp = document.createElement("input");
      ldInp.type = "text";
      ldInp.maxLength = 8;
      ldInp.className = "input tabs-row-leader";
      ldInp.placeholder = "Leader";
      ldInp.value = st.leader || "";
      ldInp.setAttribute("data-tip", "Tab leader (e.g. . or - or _)");
      ldInp.setAttribute("aria-label", "Tab leader");
      ldInp.addEventListener("input", function () {
        stops[idx].leader = String(ldInp.value || "").slice(0, 8);
        renderRuler();
      });
      ldWrap.appendChild(ldInp);

      // Quick leader cycle button (. -> - -> _ -> clear)
      var ldQuick = document.createElement("button");
      ldQuick.type = "button";
      ldQuick.tabIndex = -1;
      ldQuick.className = "btn btn-outline tabs-row-ld-btn";
      ldQuick.textContent = st.leader ? st.leader : "···";
      ldQuick.setAttribute("data-tip", "Cycle leader (. / .  / - / _ / none)");
      ldQuick.addEventListener("click", function () {
        var cycle = ["", ".", ". ", "-", "_"];
        var curIdx = cycle.indexOf(stops[idx].leader || "");
        stops[idx].leader = cycle[(curIdx + 1) % cycle.length];
        renderAll();
      });
      ldWrap.appendChild(ldQuick);
      row.appendChild(ldWrap);

      // Delete stop button
      var delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.tabIndex = -1;
      delBtn.className = "btn btn-icon-only tabs-row-del";
      delBtn.setAttribute("aria-label", "Remove tab stop");
      delBtn.setAttribute("data-tip", "Remove tab stop");
      delBtn.textContent = "×";
      delBtn.addEventListener("click", function () {
        stops.splice(idx, 1);
        if (highlightedIndex >= stops.length) highlightedIndex = stops.length - 1;
        renderAll();
      });
      row.appendChild(delBtn);

      elStopList.appendChild(row);
    });

    if (typeof bridge.enhanceNumericSteppers === "function") {
      bridge.enhanceNumericSteppers(elStopList);
    }
  }

  function renderAll() {
    syncModeVisibility();
    renderRuler();
    renderStopList();
  }

  /* ========================================================================
   * ACTIONS & HOST CALLS
   * ====================================================================== */
  function readFromSelection(quiet) {
    var onInspect = function (res) {
      var d = res.data || {};
      if (d.docUnit && math.VALID_UNITS[d.docUnit]) {
        adoptDocUnit(d.docUnit);
      }
      if (!d.hasSelection) {
        detectedTabChars = 0;
        if (elSelInfo) elSelInfo.textContent = "No text selected — pick a frame in Illustrator";
        if (btnMatchDetected) btnMatchDetected.hidden = true;
        renderAll();
        return;
      }

      lastFrameWidthPt = d.frameWidthPt || 283.465;
      if (elWidth) elWidth.value = fmtVal(lastFrameWidthPt);

      detectedTabChars = d.tabCharCount || 0;
      if (btnMatchDetected) {
        btnMatchDetected.hidden = !(detectedTabChars > 0);
        btnMatchDetected.textContent = "Match " + detectedTabChars + " Tab" + (detectedTabChars === 1 ? "" : "s");
      }

      if (elSelInfo) {
        var scopeLbl = d.isTextRange
          ? (d.paragraphCount + " para(s)")
          : (d.frameCount + " " + (d.frameKind || "text") + " frame(s)");
        var tabNote = detectedTabChars > 0 ? (" • " + detectedTabChars + " \\t/line") : "";
        elSelInfo.textContent = scopeLbl + " • W " + fmtVal(lastFrameWidthPt) + " " + currentUnit + tabNote;
      }

      if (Array.isArray(d.existingStops) && d.existingStops.length > 0) {
        stops = math.normalizeStops(d.existingStops);
        if (elCount) elCount.value = String(stops.length);
        highlightedIndex = 0;
        renderAll();
      } else {
        // Text has 0 custom stops yet — keep Quick Bar preview stops ready to Apply immediately
        rebuildFromQuickControls();
      }
    };
    if (quiet) {
      evalHostBg("Artis_Tabs_inspect", [], onInspect);
    } else {
      evalHost("Artis_Tabs_inspect", [], btnRead, onInspect, false);
    }
  }

  function runGenerate(andApply) {
    var widthPt = math.toPt(elWidth ? elWidth.value : 100, currentUnit);
    if (!isFinite(widthPt) || widthPt <= 1) widthPt = lastFrameWidthPt || 283.465;
    var generated = math.generateStops({
      mode: elMode ? elMode.value : "even_end",
      count: elCount ? parseInt(elCount.value, 10) : 3,
      widthPt: widthPt,
      startPt: math.toPt(elStart ? elStart.value : 0, currentUnit),
      endPt: math.toPt(elEnd ? elEnd.value : 0, currentUnit),
      stepPt: math.toPt(elStep ? elStep.value : 20, currentUnit),
      align: elAlign ? elAlign.value : "left",
      alignPattern: elPattern ? elPattern.value : "uniform",
      leader: getLeaderValue(),
      leaderScope: elLeaderScope ? elLeaderScope.value : "all",
      decimalChar: elDecimalChar ? elDecimalChar.value : "."
    });
    stops = generated;
    highlightedIndex = stops.length > 0 ? 0 : -1;
    renderAll();
    if (andApply) {
      applyToSelection();
    } else {
      showToast("Generated " + stops.length + " tab stop(s)", "idle");
    }
  }

  function applyToSelection() {
    var clean = math.normalizeStops(stops);
    if (clean.length === 0) {
      // Automatically generate from Quick Bar (Tabs × Distance) so Apply always works cleanly
      rebuildFromQuickControls();
      clean = math.normalizeStops(stops);
    }
    if (clean.length === 0) {
      showToast("Enter a positive Distance (> 0) and Tabs count (>= 1).", "error");
      return;
    }
    stops = clean;
    renderAll();
    evalHost("Artis_Tabs_apply", [{
      stops: clean,
      mode: elApplyMode ? elApplyMode.value : "replace",
      scope: elScope ? elScope.value : "auto"
    }], btnApply);
  }

  function clearTextTabs() {
    evalHost("Artis_Tabs_clear", [{
      scope: elScope ? elScope.value : "auto"
    }], btnClearText, function () {
      stops = [];
      highlightedIndex = -1;
      renderAll();
    });
  }

  /* ========================================================================
   * EVENT WIRING
   * ====================================================================== */
  if (elUnit) {
    elUnit.addEventListener("change", function () {
      userPickedUnit = true;
      switchUnit(elUnit.value);
    });
  }
  window.addEventListener("artis:docUnit", function (e) {
    if (e && e.detail && e.detail.unit) adoptDocUnit(e.detail.unit);
  });
  if (elCount) {
    elCount.addEventListener("input", rebuildFromQuickControls);
    elCount.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); applyToSelection(); }
    });
  }
  if (elStep) {
    elStep.addEventListener("input", function () {
      userEditedDist = true;
      rebuildFromQuickControls();
    });
    elStep.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); applyToSelection(); }
    });
  }
  quickAlignBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      var alKey = btn.getAttribute("data-quick-align") || "left";
      if (elAlign) {
        elAlign.value = alKey;
        if (elAlign._syncCustomTrigger) elAlign._syncCustomTrigger();
      }
      syncQuickAlignButtons(alKey);
      for (var i = 0; i < stops.length; i++) {
        stops[i].align = alKey;
      }
      renderAll();
    });
  });
  if (elMode) elMode.addEventListener("change", syncModeVisibility);
  if (elAlign) {
    elAlign.addEventListener("change", function () {
      syncModeVisibility();
      for (var i = 0; i < stops.length; i++) stops[i].align = elAlign.value;
      renderAll();
    });
  }
  if (elLeaderPreset) elLeaderPreset.addEventListener("change", syncModeVisibility);
  if (elWidth) elWidth.addEventListener("input", renderRuler);
  if (elAdvanced) {
    elAdvanced.addEventListener("toggle", function () {
      if (typeof bridge.fitPopupHeight === "function") {
        setTimeout(function () { bridge.fitPopupHeight("tabs"); }, 35);
      }
    });
  }

  if (btnRead) btnRead.addEventListener("click", function () { readFromSelection(false); });
  if (btnMatchDetected) {
    btnMatchDetected.addEventListener("click", function () {
      if (detectedTabChars > 0 && elCount) {
        elCount.value = String(detectedTabChars);
        rebuildFromQuickControls();
      }
    });
  }
  if (btnGenerate) btnGenerate.addEventListener("click", function () { runGenerate(false); });
  if (btnGenApply) btnGenApply.addEventListener("click", function () { runGenerate(true); });
  if (btnApply) btnApply.addEventListener("click", applyToSelection);
  if (btnClearText) btnClearText.addEventListener("click", clearTextTabs);

  // Auto-read newly selected text frame when returning focus to the Tabs popup
  // Deferred & cancelled on mousedown so clicking Apply/Generate works on the very first click!
  var lastAutoFocusRead = 0;
  var tabsFocusTimer = null;
  document.addEventListener("mousedown", function () {
    if (tabsFocusTimer) { clearTimeout(tabsFocusTimer); tabsFocusTimer = null; }
  });
  window.addEventListener("focus", function () {
    if (!panel || panel.hidden) return;
    var now = Date.now();
    if (now - lastAutoFocusRead < 700) return;
    if (tabsFocusTimer) clearTimeout(tabsFocusTimer);
    tabsFocusTimer = setTimeout(function () {
      tabsFocusTimer = null;
      if (!panel || panel.hidden) return;
      lastAutoFocusRead = Date.now();
      readFromSelection(true);
    }, 180);
  });

  if (btnAddStop) {
    btnAddStop.addEventListener("click", function () {
      var stepPt = Math.max(8, math.toPt(elStep ? elStep.value : 20, currentUnit) || 36);
      var lastPt = stops.length > 0 ? stops[stops.length - 1].posPt : 0;
      stops.push({
        posPt: math.roundPt(lastPt + stepPt),
        align: elAlign ? elAlign.value : "left",
        decimalChar: elDecimalChar ? elDecimalChar.value : ".",
        leader: getLeaderValue()
      });
      highlightedIndex = stops.length - 1;
      renderAll();
    });
  }

  if (btnShiftMinus) {
    btnShiftMinus.addEventListener("click", function () {
      var delta = math.toPt(elShiftAmt ? elShiftAmt.value : 5, currentUnit);
      if (delta > 0 && stops.length > 0) {
        stops = math.shiftStops(stops, -delta);
        renderAll();
      }
    });
  }
  if (btnShiftPlus) {
    btnShiftPlus.addEventListener("click", function () {
      var delta = math.toPt(elShiftAmt ? elShiftAmt.value : 5, currentUnit);
      if (delta > 0 && stops.length > 0) {
        stops = math.shiftStops(stops, delta);
        renderAll();
      }
    });
  }
  if (btnScaleFit) {
    btnScaleFit.addEventListener("click", function () {
      if (stops.length === 0) return;
      var targetW = math.toPt(elWidth ? elWidth.value : 100, currentUnit);
      var maxPos = stops[stops.length - 1].posPt;
      if (targetW > 1 && maxPos > 0.1) {
        stops = math.scaleStopsToWidth(stops, maxPos, targetW);
        renderAll();
        showToast("Scaled stops to fit " + fmtVal(targetW) + " " + currentUnit, "idle");
      }
    });
  }
  if (btnSort) {
    btnSort.addEventListener("click", function () {
      stops = math.normalizeStops(stops);
      renderAll();
    });
  }
  if (btnClearList) {
    btnClearList.addEventListener("click", function () {
      stops = [];
      highlightedIndex = -1;
      renderAll();
    });
  }

  presetBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      var key = btn.getAttribute("data-tabs-preset");
      var widthPt = math.toPt(elWidth ? elWidth.value : 100, currentUnit) || lastFrameWidthPt || 283.465;
      stops = math.buildPreset(key, widthPt);
      if (elCount) elCount.value = String(stops.length);
      highlightedIndex = stops.length > 0 ? 0 : -1;
      renderAll();
      showToast("Loaded preset (" + stops.length + " stop" + (stops.length === 1 ? "" : "s") + ")", "idle");
    });
  });

  var TABS_PERSIST_IDS = [
    "tabs-count", "tabs-step", "tabs-unit", "tabs-align", "tabs-mode",
    "tabs-start", "tabs-end", "tabs-pattern",
    "tabs-leader-preset", "tabs-leader-custom", "tabs-leader-scope",
    "tabs-decimal-char", "tabs-apply-mode", "tabs-scope"
  ];

  if (typeof bridge.initPersistedControls === "function") {
    bridge.initPersistedControls(TABS_PERSIST_IDS);
  }
  if (elUnit && elUnit.value && math.VALID_UNITS[elUnit.value]) {
    currentUnit = elUnit.value;
  }

  if (typeof bridge.registerTabReset === "function") {
    bridge.registerTabReset("tabs", function () {
      userPickedUnit = false;
      if (typeof bridge.resetPersistedControls === "function") {
        bridge.resetPersistedControls(TABS_PERSIST_IDS);
      }
      currentUnit = (elUnit && elUnit.value && math.VALID_UNITS[elUnit.value]) ? elUnit.value : "mm";
      highlightedIndex = -1;
      stops = math.generateStops({
        mode: "fixed",
        count: Math.max(1, parseInt(elCount ? elCount.value : "3", 10) || 3),
        widthPt: lastFrameWidthPt,
        stepPt: math.toPt(elStep ? elStep.value : 20, currentUnit) || math.toPt(20, "mm"),
        align: elAlign ? elAlign.value : "left",
        alignPattern: "uniform"
      });
      renderAll();
      showToast("Restored Tabs defaults", "idle");
    });
  }

  // Expose auto-refresh hook when popup opens or switches to Tabs
  window.ArtisTabsRefresh = function () {
    readFromSelection(true);
  };

  // Seed default stops from Quick Bar (Count × Distance)
  stops = math.generateStops({
    mode: "fixed",
    count: Math.max(1, parseInt(elCount ? elCount.value : "3", 10) || 3),
    widthPt: lastFrameWidthPt,
    stepPt: math.toPt(elStep ? elStep.value : 20, currentUnit) || math.toPt(20, "mm"),
    align: elAlign ? elAlign.value : "left",
    alignPattern: "uniform"
  });
  renderAll();
})();
