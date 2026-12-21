(function () {
  /* Feature Toggles: set any tool to false to disable & hide it cleanly */
  var ARTIS_FEATURES = {
    printProfileSwitcher: true,
    clientProofGenerator: true,
    prepressPreflight: true,
    safePrintCopyExport: true,
    bleedCropMarks: true,
    tacInkAudit: true,
    formaImposition: true
  };

  var cs = new CSInterface();
  var shell = document.querySelector(".native-shell");
  var toastStack = document.getElementById("artis-toast-stack");
  var tooltipEl = document.getElementById("artis-tooltip");
  var themeBtn = document.getElementById("btn-theme-mode");
  var spacingGapInput = document.getElementById("spacing-gap");
  var lockPropBtn = document.getElementById("btn-lock-proportions");
  var tabs = Array.prototype.slice.call(document.querySelectorAll('[role="tab"]'));
  var panels = Array.prototype.slice.call(document.querySelectorAll('[role="tabpanel"]'));

  /* Color Limiter & CMYK Elements */
  var btnScanColors = document.getElementById("btn-scan-colors");
  var btnAutopickColors = document.getElementById("btn-autopick-colors");
  var colorLimitCount = document.getElementById("color-limit-count");
  var btnApplyColorLimit = document.getElementById("btn-apply-color-limit");
  var colorChipsList = document.getElementById("color-chips-list");
  var colorScanScope = document.getElementById("color-scan-scope");
  var optBlackCmy100 = document.getElementById("opt-black-cmy100");
  var optExpandEffects = document.getElementById("opt-expand-effects");
  var optTraceImages = document.getElementById("opt-trace-images");
  var optPsDither = document.getElementById("opt-ps-dither");
  var btnPsColors = document.getElementById("btn-ps-colors");
  var labelTraceImages = document.getElementById("label-trace-images");
  var chC = document.getElementById("ch-c");
  var chM = document.getElementById("ch-m");
  var chY = document.getElementById("ch-y");
  var chK = document.getElementById("ch-k");
  var btnPresetCmy = document.getElementById("btn-preset-cmy");
  var cmykMode = document.getElementById("cmyk-mode");
  var cmykMix = document.getElementById("cmyk-mix");
  var cmykScope = document.getElementById("cmyk-scope");
  var cmykTgtVectors = document.getElementById("cmyk-tgt-vectors");
  var cmykTgtText = document.getElementById("cmyk-tgt-text");
  var cmykTgtGradients = document.getElementById("cmyk-tgt-gradients");
  var cmykTgtLinked = document.getElementById("cmyk-tgt-linked");
  var cmykTgtEmbedded = document.getElementById("cmyk-tgt-embedded");
  var btnApplyCmyk = document.getElementById("btn-apply-cmyk-channels");

  var isBusy = false;
  var gapUserEdited = false;
  var lockProportions = true;

  try {
    if (localStorage.getItem("artis_lock_proportions") === "false") {
      lockProportions = false;
    }
  } catch (e) {}

  /* ========================================================================
   * 1. CEP BRIDGE & GLOBAL IN-FLIGHT LOCK
   * ====================================================================== */
  function setBusyState(busy, triggerBtn) {
    isBusy = busy;
    if (busy && typeof closeActiveDropdown === "function") closeActiveDropdown();
    if (shell) shell.classList.toggle("is-busy", busy);
    var allBtns = document.querySelectorAll(".btn");
    for (var i = 0; i < allBtns.length; i++) {
      allBtns[i].disabled = busy;
    }
    if (triggerBtn) {
      if (busy) triggerBtn.setAttribute("aria-busy", "true");
      else triggerBtn.removeAttribute("aria-busy");
    }
  }

  function evalHost(fnName, args, triggerBtn, onSuccess, quiet) {
    if (isBusy) return;
    setBusyState(true, triggerBtn);
    if (triggerBtn) triggerBtn.blur();

    var serializedArgs = (args || []).map(function (a) {
      return JSON.stringify(a);
    }).join(", ");

    var targetCall = (fnName.indexOf("Artis_") === 0) ? fnName : ("WB_" + fnName);
    cs.evalScript(targetCall + "(" + serializedArgs + ")", function (rawResult) {
      setBusyState(false, triggerBtn);

      if (!rawResult || rawResult === "EvalScript error.") {
        showToast("Illustrator could not run that command.", "error");
        return;
      }

      try {
        var res = JSON.parse(rawResult);
        var actionFolder = (res.data && res.data.folder) ? res.data.folder : "";
        if (!quiet && res.message) {
          showToast(
            res.message,
            res.ok ? "success" : "error",
            actionFolder ? "Open" : null,
            actionFolder ? function () { revealFolder(actionFolder); } : null
          );
        }
        if (res.warnings && res.warnings.length > 0) {
          showToast(res.warnings.join(" "), "warning");
        }
        if (res.ok && typeof onSuccess === "function") {
          onSuccess(res);
        }
      } catch (e) {
        if (!quiet) showToast(String(rawResult), "idle");
      }
    });
  }

  /* ========================================================================
   * 2. UI FEEDBACK (TOASTS & INSTANT TOOLTIPS)
   * ====================================================================== */
  function revealFolder(folderPath) {
    if (!folderPath) return;
    var nodeRequire = getCepRequire();
    if (!nodeRequire) return;
    try {
      var cp = nodeRequire("child_process");
      var os = nodeRequire("os");
      var cmd = (os.platform() === "win32") ? "explorer" : "open";
      cp.spawn(cmd, [folderPath], { detached: true, stdio: "ignore" }).unref();
    } catch (e) {}
  }

  function showToast(message, state, actionLabel, onAction) {
    if (!toastStack || !message) return;
    var kind = state || "idle";

    for (var i = 0; i < toastStack.children.length; i++) {
      var existing = toastStack.children[i];
      if (existing.getAttribute("data-msg") === message && !actionLabel) {
        var cnt = parseInt(existing.getAttribute("data-count") || "1", 10) + 1;
        existing.setAttribute("data-count", String(cnt));
        var countEl = existing.querySelector(".toast-count");
        if (!countEl) {
          countEl = document.createElement("span");
          countEl.className = "toast-count";
          existing.appendChild(countEl);
        }
        countEl.textContent = "×" + cnt;
        if (existing._timer) clearTimeout(existing._timer);
        scheduleToastDismiss(existing, message);
        return;
      }
    }

    while (toastStack.children.length >= 1) {
      toastStack.removeChild(toastStack.firstChild);
    }

    var toast = document.createElement("div");
    toast.className = "toast";
    toast.setAttribute("data-state", kind);
    toast.setAttribute("data-msg", message);
    toast.setAttribute("data-count", "1");
    toast.setAttribute("data-tip", message);

    var dot = document.createElement("span");
    dot.className = "toast-dot";
    dot.setAttribute("aria-hidden", "true");

    var text = document.createElement("span");
    text.className = "toast-text";
    text.textContent = message;

    toast.appendChild(dot);
    toast.appendChild(text);

    if (actionLabel && typeof onAction === "function") {
      var actBtn = document.createElement("button");
      actBtn.type = "button";
      actBtn.className = "toast-action-btn";
      actBtn.textContent = actionLabel;
      actBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        onAction();
      });
      toast.appendChild(actBtn);
    }

    toast.addEventListener("mouseenter", function () {
      if (toast._timer) clearTimeout(toast._timer);
    });
    toast.addEventListener("mouseleave", function () {
      scheduleToastDismiss(toast, message);
    });

    toastStack.appendChild(toast);
    scheduleToastDismiss(toast, message);
  }

  function scheduleToastDismiss(toast, message) {
    var words = String(message).split(/\s+/).length;
    var ms = 4000 + Math.ceil(words / 10) * 1000;
    toast._timer = setTimeout(function () {
      if (document.hidden) {
        scheduleToastDismiss(toast, message);
        return;
      }
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, ms);
  }

  function showTooltipFor(el) {
    if (!tooltipEl || !el) return;
    var label = el.getAttribute("data-tip") || el.getAttribute("data-label");
    if (!label) return;

    tooltipEl.textContent = label;
    tooltipEl.classList.add("is-visible");
    tooltipEl.setAttribute("aria-hidden", "false");

    var rect = el.getBoundingClientRect();
    var tipRect = tooltipEl.getBoundingClientRect();
    var left = rect.left + (rect.width - tipRect.width) / 2;
    left = Math.max(6, Math.min(left, window.innerWidth - tipRect.width - 6));

    var top = rect.top - tipRect.height - 5;
    if (top < 4) top = rect.bottom + 5;
    tooltipEl.style.left = Math.round(left) + "px";
    tooltipEl.style.top = Math.round(top) + "px";
  }

  function hideTooltip() {
    if (!tooltipEl) return;
    tooltipEl.classList.remove("is-visible");
    tooltipEl.setAttribute("aria-hidden", "true");
  }

  document.addEventListener("mouseover", function (e) {
    var target = e.target.closest("[data-tip], [data-label]");
    if (target) showTooltipFor(target);
  });
  document.addEventListener("mouseout", function (e) {
    var target = e.target.closest("[data-tip], [data-label]");
    if (target && (!e.relatedTarget || !target.contains(e.relatedTarget))) hideTooltip();
  });
  document.addEventListener("mousedown", hideTooltip);

  /* ========================================================================
   * 3. THEME, TABS & DOCUMENT UNITS
   * ====================================================================== */
  function getHostLuminanceTheme() {
    var env = cs.getHostEnvironment();
    if (!env || !env.appSkinInfo || !env.appSkinInfo.panelBackgroundColor) return null;
    var c = env.appSkinInfo.panelBackgroundColor.color;
    if (!c) return null;
    var luminance = (0.299 * c.red + 0.587 * c.green + 0.114 * c.blue) / 255;
    return luminance > 0.5 ? "light" : "dark";
  }

  function applyTheme() {
    var mode = "auto";
    try { mode = localStorage.getItem("artis_theme_mode") || "auto"; } catch (e) {}
    var resolved = mode;
    if (mode === "auto") {
      resolved = getHostLuminanceTheme() ||
        (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
    }
    document.documentElement.setAttribute("data-theme", resolved);
    try { localStorage.setItem("artis_theme_resolved", resolved); } catch (e) {}
    var labelMap = { auto: "Auto", dark: "Dark", light: "Light" };
    if (themeBtn) themeBtn.textContent = labelMap[mode] || "Auto";
  }

  if (themeBtn) {
    themeBtn.addEventListener("click", function () {
      var order = ["auto", "dark", "light"];
      var current = "auto";
      try { current = localStorage.getItem("artis_theme_mode") || "auto"; } catch (e) {}
      var next = order[(order.indexOf(current) + 1) % order.length];
      try { localStorage.setItem("artis_theme_mode", next); } catch (e) {}
      applyTheme();
    });
  }

  function activateTab(tab) {
    closeActiveDropdown();
    tabs.forEach(function (t) {
      t.setAttribute("aria-selected", t === tab ? "true" : "false");
    });
    panels.forEach(function (p) {
      p.hidden = p.id !== tab.getAttribute("aria-controls");
    });
    if (tab.id === "tab-quick") refreshDocumentUnits();
    if (tab.id === "tab-color") scanColors();
  }

  tabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      activateTab(tab);
    });
  });

  function refreshDocumentUnits() {
    if (!cs.isInCEP() || !spacingGapInput) return;
    evalHost("getDocumentUnits", [], null, function (res) {
      if (res.data && res.data.unit) {
        var unit = res.data.unit;
        spacingGapInput.setAttribute("data-tip", "Gap (" + unit + ")");
        if (!gapUserEdited) {
          var defaultByUnit = { "in": "0.25", "cm": "0.5", "mm": "5", "pc": "1", "pt": "16", "px": "16", "Q": "20" };
          if (defaultByUnit[unit]) spacingGapInput.value = defaultByUnit[unit];
        }
      }
    }, true);
  }

  function syncLockButton() {
    if (!lockPropBtn) return;
    lockPropBtn.setAttribute("aria-pressed", lockProportions ? "true" : "false");
    lockPropBtn.setAttribute("data-tip", lockProportions ? "Constrain proportions (On)" : "Constrain proportions (Off)");
  }

  if (lockPropBtn) {
    syncLockButton();
    lockPropBtn.addEventListener("click", function () {
      lockProportions = !lockProportions;
      try { localStorage.setItem("artis_lock_proportions", lockProportions ? "true" : "false"); } catch (e) {}
      syncLockButton();
      showToast(lockProportions ? "Proportions locked" : "Proportions unlocked", "idle");
    });
  }

  if (spacingGapInput) {
    spacingGapInput.addEventListener("input", function () { gapUserEdited = true; });
    spacingGapInput.addEventListener("focus", refreshDocumentUnits);
  }

  /* ========================================================================
   * 4. COLOR LIMITER & CMYK CHANNELS
   * ====================================================================== */
  function scanColors() {
    if (!cs.isInCEP()) {
      if (colorScanScope) colorScanScope.textContent = "preview";
      return;
    }
    colorChipsList.innerHTML = '<span class="swatch-tag">Scanning...</span>';
    evalHost("scanDocumentColors", [], btnScanColors, function (res) {
      var d = res.data || {};
      var colors = d.colors || [];
      var extraSpots = d.extraSpots || [];
      var rasterCount = d.rasterCount || 0;

      if (colorScanScope) colorScanScope.textContent = colors.length + "c";
      if (labelTraceImages) {
        labelTraceImages.textContent = rasterCount > 0 ? "Trace (" + rasterCount + ")" : "Trace";
      }

      colorChipsList.innerHTML = "";
      colors.sort(function (a, b) { return b.count - a.count; });
      var targetN = Math.max(1, parseInt(colorLimitCount ? colorLimitCount.value : "3", 10) || 3);
      var allChips = colors.concat(extraSpots);

      if (allChips.length === 0) {
        colorChipsList.innerHTML = '<span class="swatch-tag">No colors found</span>';
        return;
      }

      var picked = 0;
      allChips.forEach(function (c) {
        var lbl = document.createElement("label");
        lbl.className = "swatch-chip";
        lbl.setAttribute("data-tip", c.key + " (" + c.count + ")");

        var cb = document.createElement("input");
        cb.type = "checkbox";
        cb.value = c.key;
        if (c.count > 0 && !c.isBlack && picked < targetN) {
          cb.checked = true;
          picked++;
        } else {
          cb.checked = false;
        }

        var dot = document.createElement("span");
        dot.className = "swatch-dot";
        dot.style.background = "rgb(" + c.r + "," + c.g + "," + c.b + ")";

        var name = document.createElement("span");
        name.textContent = c.isSpot ? c.key.replace(/^SPOT:/, "") : c.key.replace(/^(RGB|CMYK|Gray)/, "");

        var tag = document.createElement("span");
        tag.className = "swatch-tag";
        tag.textContent = (c.isSpot ? "Spot" : String(c.count)) + (c.isBlack ? " K" : "");

        lbl.appendChild(cb);
        lbl.appendChild(dot);
        lbl.appendChild(name);
        lbl.appendChild(tag);
        colorChipsList.appendChild(lbl);
      });
    }, true);
  }

  if (btnScanColors) btnScanColors.addEventListener("click", scanColors);

  if (btnAutopickColors) {
    btnAutopickColors.addEventListener("click", function () {
      var n = Math.max(1, parseInt(colorLimitCount ? colorLimitCount.value : "3", 10) || 3);
      var cbs = Array.prototype.slice.call(colorChipsList.querySelectorAll('input[type="checkbox"]'));
      cbs.forEach(function (cb, idx) { cb.checked = idx < n; });
      showToast("Selected top " + Math.min(n, cbs.length) + " color(s)", "idle");
    });
  }

  if (btnApplyColorLimit) {
    btnApplyColorLimit.addEventListener("click", function () {
      var checked = Array.prototype.slice.call(colorChipsList.querySelectorAll('input[type="checkbox"]:checked'));
      var keptKeys = checked.map(function (cb) { return cb.value; }).join("|");
      var doBlack = optBlackCmy100 ? optBlackCmy100.checked : true;
      var doExpand = optExpandEffects ? optExpandEffects.checked : true;
      var doTrace = optTraceImages ? optTraceImages.checked : false;

      if (!keptKeys && !doBlack) {
        showToast("Check at least one color to keep (or Black→CMY100).", "error");
        return;
      }
      evalHost("applyColorLimit", [keptKeys, doBlack, doExpand, doTrace], btnApplyColorLimit);
    });
  }

  function syncCmykMixState() {
    if (!cmykMix || !cmykMode || !chK) return;
    var active = (cmykMode.value === "composite") && !chK.checked;
    cmykMix.disabled = !active;
  }

  if (cmykMode) cmykMode.addEventListener("change", syncCmykMixState);
  if (chK) chK.addEventListener("change", syncCmykMixState);
  syncCmykMixState();

  if (btnPresetCmy) {
    btnPresetCmy.addEventListener("click", function () {
      if (chC) chC.checked = true;
      if (chM) chM.checked = true;
      if (chY) chY.checked = true;
      if (chK) chK.checked = false;
      if (cmykMode) {
        cmykMode.value = "composite";
        if (cmykMode._syncCustomTrigger) cmykMode._syncCustomTrigger();
      }
      syncCmykMixState();
      showToast("Preset: 3-Color CMY (K→CMY, K=0%)", "idle");
    });
  }

  if (btnApplyCmyk) {
    btnApplyCmyk.addEventListener("click", function () {
      var kC = chC ? chC.checked : true;
      var kM = chM ? chM.checked : true;
      var kY = chY ? chY.checked : true;
      var kK = chK ? chK.checked : true;
      var targets = {
        vectors: cmykTgtVectors ? cmykTgtVectors.checked : true,
        text: cmykTgtText ? cmykTgtText.checked : true,
        gradients: cmykTgtGradients ? cmykTgtGradients.checked : true,
        linked: cmykTgtLinked ? cmykTgtLinked.checked : true,
        embedded: cmykTgtEmbedded ? cmykTgtEmbedded.checked : true
      };
      if (!targets.vectors && !targets.text && !targets.gradients && !targets.linked && !targets.embedded) {
        showToast("Enable at least one target type (Vec, Text, Grad, Link, Emb).", "error");
        return;
      }
      var mixParsed = cmykMix ? parseFloat(cmykMix.value) : 100;
      var optionsObj = {
        mode: cmykMode ? cmykMode.value : "composite",
        cmyMix: isNaN(mixParsed) ? 100 : Math.max(0, Math.min(100, mixParsed)),
        scope: cmykScope ? cmykScope.value : "auto",
        targets: targets
      };
      if (targets.linked || targets.embedded) {
        showToast("Processing CMYK (including images via Photoshop)...", "idle");
      }
      evalHost("removeCmykChannels", [kC, kM, kY, kK, optionsObj], btnApplyCmyk);
    });
  }

  if (btnPsColors) {
    btnPsColors.addEventListener("click", function () {
      var checked = Array.prototype.slice.call(colorChipsList.querySelectorAll('input[type="checkbox"]:checked'));
      var keptKeys = checked.map(function (cb) { return cb.value; }).join("|");
      var doBlack = optBlackCmy100 ? optBlackCmy100.checked : true;
      var doDither = optPsDither ? optPsDither.checked : false;
      var targetN = Math.max(2, parseInt(colorLimitCount ? colorLimitCount.value : "3", 10) || 3);
      evalHost("sendRastersToPhotoshop", [keptKeys, doBlack, doDither, targetN], btnPsColors);
    });
  }

  /* ========================================================================
   * 5. FOCUS RELEASE & ACTION DISPATCHER (NO TAB/SHORTCUT INTERCEPTION)
   * ====================================================================== */
  document.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-action]");
    if (!btn) return;
    var fnName = btn.getAttribute("data-action");
    var argStatic = btn.getAttribute("data-arg");
    var argSelector = btn.getAttribute("data-arg-from");
    var argMulti = btn.getAttribute("data-args");
    var args = [];
    if (argStatic !== null) {
      args.push(argStatic);
    } else if (argMulti) {
      argMulti.split(",").forEach(function (sel) {
        var el = document.querySelector(sel.trim());
        if (el) args.push(el.value);
      });
    } else if (argSelector) {
      var input = document.querySelector(argSelector);
      if (input) args.push(input.value);
    } else if (fnName === "matchWidthToFirst" || fnName === "matchHeightToFirst") {
      args.push(lockProportions);
    }
    evalHost(fnName, args, btn);
  });

  var exportBtn = document.getElementById("btn-run-export");
  if (exportBtn) {
    exportBtn.addEventListener("click", function () {
      var format = document.getElementById("export-format").value;
      var prefix = document.getElementById("export-prefix").value || "";
      var scale = parseFloat(document.getElementById("export-scale").value) || 100;
      var activeOnly = document.getElementById("export-active-only").checked;
      evalHost("batchExportArtboards", [format, prefix, scale, activeOnly], exportBtn);
    });
  }

  /* Keep non-text controls from holding keyboard focus (never block text/number inputs!) */
  document.addEventListener("mousedown", function (e) {
    if (e.target.closest("input:not([type='checkbox']):not([type='radio']), textarea, select, [contenteditable]")) {
      return;
    }
    if (e.target.closest("button, label, input[type='checkbox']")) {
      e.preventDefault();
    }
  });

  document.addEventListener("change", function (e) {
    if (e.target && (e.target.tagName === "SELECT" || e.target.type === "checkbox")) {
      e.target.blur();
    }
  });

  document.addEventListener("mouseleave", function () {
    var active = document.activeElement;
    if (active && active.tagName !== "INPUT" && active.tagName !== "SELECT" && active.tagName !== "TEXTAREA") {
      active.blur();
    }
  });

  document.addEventListener("keydown", function (e) {
    if ((e.key === "Enter" || e.key === "Escape") && document.activeElement && (document.activeElement.tagName === "INPUT" || document.activeElement.tagName === "TEXTAREA")) {
      document.activeElement.blur();
    }
  });

  /* ========================================================================
   * 6. VIEWPORT-AWARE CUSTOM DROPDOWNS (ESCAPES PANEL CLIPPING)
   * ====================================================================== */
  var dropdownLayer = document.getElementById("artis-dropdown-layer");
  var stripBody = document.querySelector(".strip-body");
  var openDropdownState = null;

  function closeActiveDropdown() {
    if (!openDropdownState) return;
    if (openDropdownState.menu && openDropdownState.menu.parentNode) {
      openDropdownState.menu.parentNode.removeChild(openDropdownState.menu);
    }
    if (openDropdownState.trigger) {
      openDropdownState.trigger.setAttribute("aria-expanded", "false");
      openDropdownState.trigger.blur();
    }
    openDropdownState = null;
  }

  function positionDropdownMenu(menu, trigger) {
    var rect = trigger.getBoundingClientRect();
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var pad = 4;
    var gap = 2;

    menu.classList.remove("is-grid");
    menu.style.maxHeight = "";
    menu.style.width = "";
    menu.style.minWidth = "";
    menu.style.maxWidth = Math.max(80, vw - pad * 2) + "px";

    var spaceBelow = Math.max(0, vh - rect.bottom - pad - gap);
    var spaceAbove = Math.max(0, rect.top - pad - gap);
    var naturalH = menu.scrollHeight;
    var naturalW = Math.max(rect.width, menu.scrollWidth + 2);
    var maxW = Math.max(80, vw - pad * 2);

    var openUp = (spaceBelow < naturalH) && (spaceAbove > spaceBelow);
    var availH = openUp ? spaceAbove : spaceBelow;

    if (naturalH > availH) {
      // Switch to compact multi-column grid so all items are visible inside short panels
      menu.classList.add("is-grid");
      var gridAvailH = Math.max(28, vh - pad * 2);
      menu.style.maxHeight = gridAvailH + "px";

      var gridW = Math.min(maxW, Math.max(rect.width, Math.min(460, vw - pad * 2)));
      menu.style.width = "max-content";
      menu.style.maxWidth = gridW + "px";

      var renderedGridH = Math.min(menu.scrollHeight, gridAvailH);
      var renderedGridW = Math.min(menu.scrollWidth, gridW);
      var gridTop = Math.max(pad, Math.min(rect.bottom + gap, vh - pad - renderedGridH));
      var gridLeft = Math.max(pad, Math.min(rect.left, vw - renderedGridW - pad));

      menu.style.top = Math.round(gridTop) + "px";
      menu.style.left = Math.round(gridLeft) + "px";
      return;
    }

    var maxH = Math.max(28, availH);
    menu.style.maxHeight = maxH + "px";

    var renderedH = Math.min(naturalH, maxH);
    var top = openUp
      ? Math.max(pad, rect.top - gap - renderedH)
      : Math.min(vh - pad - renderedH, rect.bottom + gap);

    menu.style.minWidth = Math.min(rect.width, maxW) + "px";
    var renderedW = Math.min(naturalW, maxW);
    var left = Math.max(pad, Math.min(rect.left, vw - renderedW - pad));

    menu.style.top = Math.round(top) + "px";
    menu.style.left = Math.round(left) + "px";
  }

  function initCustomDropdowns() {
    if (!dropdownLayer) return;
    var selects = Array.prototype.slice.call(document.querySelectorAll("select.select"));
    selects.forEach(function (sel) {
      if (sel.classList.contains("is-enhanced")) return;
      sel.classList.add("is-enhanced");

      var trigger = document.createElement("button");
      trigger.type = "button";
      trigger.className = "artis-select-trigger";
      trigger.setAttribute("aria-haspopup", "listbox");
      trigger.setAttribute("aria-expanded", "false");
      if (sel.getAttribute("aria-label")) trigger.setAttribute("aria-label", sel.getAttribute("aria-label"));
      if (sel.getAttribute("data-tip")) trigger.setAttribute("data-tip", sel.getAttribute("data-tip"));

      var labelSpan = document.createElement("span");
      labelSpan.className = "artis-select-label";
      var chevron = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      chevron.setAttribute("class", "artis-select-chevron");
      chevron.setAttribute("viewBox", "0 0 24 24");
      chevron.setAttribute("fill", "none");
      chevron.setAttribute("stroke", "currentColor");
      chevron.setAttribute("stroke-width", "2");
      chevron.setAttribute("stroke-linecap", "round");
      chevron.setAttribute("stroke-linejoin", "round");
      chevron.setAttribute("aria-hidden", "true");
      var chevPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
      chevPath.setAttribute("d", "m6 9 6 6 6-6");
      chevron.appendChild(chevPath);

      trigger.appendChild(labelSpan);
      trigger.appendChild(chevron);
      sel.parentNode.insertBefore(trigger, sel.nextSibling);

      function syncTrigger() {
        var opt = sel.options[sel.selectedIndex];
        labelSpan.textContent = opt ? opt.textContent : "";
        trigger.disabled = sel.disabled;
      }
      syncTrigger();
      sel._syncCustomTrigger = syncTrigger;
      sel.addEventListener("change", syncTrigger);

      trigger.addEventListener("click", function (e) {
        e.stopPropagation();
        if (openDropdownState && openDropdownState.select === sel) {
          closeActiveDropdown();
          return;
        }
        closeActiveDropdown();
        hideTooltip();

        var menu = document.createElement("div");
        menu.className = "artis-dropdown-menu";
        menu.setAttribute("role", "listbox");

        var selectedEl = null;
        for (var i = 0; i < sel.options.length; i++) {
          (function (idx) {
            var o = sel.options[idx];
            var optBtn = document.createElement("button");
            optBtn.type = "button";
            optBtn.className = "artis-dropdown-option";
            optBtn.setAttribute("role", "option");
            var isSel = (idx === sel.selectedIndex);
            optBtn.setAttribute("aria-selected", isSel ? "true" : "false");
            optBtn.textContent = o.textContent;
            if (isSel) selectedEl = optBtn;

            optBtn.addEventListener("mousedown", function (ev) {
              ev.preventDefault();
            });
            optBtn.addEventListener("click", function (ev) {
              ev.stopPropagation();
              if (sel.selectedIndex !== idx) {
                sel.selectedIndex = idx;
                sel.dispatchEvent(new Event("change", { bubbles: true }));
              }
              syncTrigger();
              closeActiveDropdown();
            });
            menu.appendChild(optBtn);
          })(i);
        }

        dropdownLayer.appendChild(menu);
        trigger.setAttribute("aria-expanded", "true");
        openDropdownState = { select: sel, trigger: trigger, menu: menu };
        positionDropdownMenu(menu, trigger);
        if (selectedEl && selectedEl.scrollIntoView) {
          selectedEl.scrollIntoView({ block: "nearest" });
        }
      });
    });

    document.addEventListener("mousedown", function (e) {
      if (!openDropdownState) return;
      if (e.target.closest(".artis-dropdown-menu") || e.target === openDropdownState.trigger || openDropdownState.trigger.contains(e.target)) {
        return;
      }
      closeActiveDropdown();
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && openDropdownState) {
        e.stopPropagation();
        closeActiveDropdown();
      }
    });

    if (stripBody) {
      stripBody.addEventListener("scroll", closeActiveDropdown, { passive: true });
    }
    window.addEventListener("resize", function () {
      if (openDropdownState) {
        positionDropdownMenu(openDropdownState.menu, openDropdownState.trigger);
      }
    });
  }

  /* ========================================================================
   * 7. DIRECT CANVAS NUMPAD 1-9 ALIGNMENT (MACOS & WINDOWS)
   * ====================================================================== */
  var btnNumpadToggle = document.getElementById("btn-numpad-toggle");
  var numpadStatusDot = document.getElementById("numpad-status-dot");
  var numpadEnabled = true;

  function setNumpadDot(status) {
    if (numpadStatusDot) numpadStatusDot.setAttribute("data-status", status || "off");
  }
  var numpadChild = null;
  var numpadWarned = false;
  var NUMPAD_ANCHORS = {
    "1": "bl", "2": "bc", "3": "br",
    "4": "ml", "5": "mc", "6": "mr",
    "7": "tl", "8": "tc", "9": "tr"
  };

  try {
    if (localStorage.getItem("artis_numpad_align") === "false") {
      numpadEnabled = false;
    }
  } catch (e) {}

  function getCepRequire() {
    if (typeof cep_node !== "undefined" && typeof cep_node.require === "function") return cep_node.require;
    if (typeof require === "function") return require;
    return null;
  }

  function triggerNumpadAlign(digit) {
    if (!numpadEnabled || isBusy) return;
    var active = document.activeElement;
    if (active && (
      active.tagName === "INPUT" ||
      active.tagName === "TEXTAREA" ||
      active.tagName === "SELECT" ||
      active.isContentEditable
    )) {
      return;
    }
    var anchor = NUMPAD_ANCHORS[digit];
    if (!anchor) return;
    evalHost("alignToArtboardAnchor", [anchor], null, null, true);
  }

  function stopNumpadListener() {
    setNumpadDot("off");
    if (!numpadChild) return;
    try { numpadChild.kill(); } catch (e) {}
    numpadChild = null;
  }

  function startNumpadListener() {
    stopNumpadListener();
    if (!numpadEnabled || !cs.isInCEP()) return;
    var nodeRequire = getCepRequire();
    if (!nodeRequire) {
      if (!numpadWarned) {
        numpadWarned = true;
        showToast("Numpad Align requires CEP Node.js enabled.", "warning");
      }
      return;
    }

    try {
      var cp = nodeRequire("child_process");
      var fs = nodeRequire("fs");
      var path = nodeRequire("path");
      var os = nodeRequire("os");
      var extRoot = (typeof cs.getSystemPath === "function") ? cs.getSystemPath("extension") : "";
      if (!extRoot && window.location && window.location.pathname) {
        extRoot = path.dirname(path.dirname(decodeURIComponent(window.location.pathname)));
      }
      var platform = os.platform();

      function attachOutput(proc) {
        numpadChild = proc;
        var buf = "";
        proc.stdout.on("data", function (chunk) {
          buf += chunk.toString();
          var lines = buf.split(/\r?\n/);
          buf = lines.pop();
          for (var i = 0; i < lines.length; i++) {
            var line = lines[i].trim();
            if (line.indexOf("NUMPAD:") === 0) {
              triggerNumpadAlign(line.substring(7));
            } else if (line === "READY") {
              numpadWarned = false;
              setNumpadDot("ready");
              if (btnNumpadToggle) btnNumpadToggle.setAttribute("data-tip", "Numpad 1–9 Align on Canvas (Ready)");
            } else if ((line === "ERR:PERMISSIONS_BOTH" || line === "ERR:ACCESSIBILITY" || line === "ERR:INPUT_MONITORING") && !numpadWarned) {
              numpadWarned = true;
              setNumpadDot("warn");
              var permMsg = line === "ERR:PERMISSIONS_BOTH"
                ? "Enable Accessibility & Input Monitoring for Adobe Illustrator in System Settings > Privacy & Security."
                : (line === "ERR:ACCESSIBILITY"
                  ? "Enable Accessibility for Adobe Illustrator in System Settings > Privacy & Security."
                  : "Enable Input Monitoring for Adobe Illustrator in System Settings > Privacy & Security.");
              if (btnNumpadToggle) btnNumpadToggle.setAttribute("data-tip", permMsg);
              showToast(permMsg, "warning");
            } else if ((line === "ERR:TAP_FAILED" || line === "ERR:HOOK_FAILED") && !numpadWarned) {
              numpadWarned = true;
              setNumpadDot("warn");
              showToast("Numpad listener could not start.", "warning");
            }
          }
        });
        proc.on("exit", function () {
          if (numpadChild === proc) numpadChild = null;
        });
      }

      if (platform === "darwin") {
        var prebuiltBin = path.join(extRoot, "client", "numpad", "artis-numpad-mac");
        if (fs.existsSync(prebuiltBin)) {
          attachOutput(cp.spawn(prebuiltBin, [], { stdio: ["ignore", "pipe", "ignore"] }));
          return;
        }
        var swiftSrc = path.join(extRoot, "client", "numpad", "numpad-mac.swift");
        if (!fs.existsSync(swiftSrc)) return;
        var binPath = path.join(os.tmpdir(), "artis-numpad-mac");
        var needsBuild = !fs.existsSync(binPath);
        if (!needsBuild) {
          try {
            needsBuild = fs.statSync(swiftSrc).mtimeMs > fs.statSync(binPath).mtimeMs;
          } catch (eStat) {
            needsBuild = true;
          }
        }
        if (needsBuild) {
          cp.execFile("swiftc", ["-O", swiftSrc, "-o", binPath], function (err) {
            if (!numpadEnabled) return;
            if (!err && fs.existsSync(binPath)) {
              attachOutput(cp.spawn(binPath, [], { stdio: ["ignore", "pipe", "ignore"] }));
            } else {
              attachOutput(cp.spawn("swift", [swiftSrc], { stdio: ["ignore", "pipe", "ignore"] }));
            }
          });
        } else {
          attachOutput(cp.spawn(binPath, [], { stdio: ["ignore", "pipe", "ignore"] }));
        }
      } else if (platform === "win32") {
        var psPath = path.join(extRoot, "client", "numpad", "numpad-win.ps1");
        if (!fs.existsSync(psPath)) return;
        attachOutput(cp.spawn("powershell", [
          "-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", psPath
        ], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true }));
      }
    } catch (e) {
      if (!numpadWarned) {
        numpadWarned = true;
        showToast("Numpad error: " + e.message, "warning");
      }
    }
  }

  function syncNumpadToggleUI() {
    if (!btnNumpadToggle) return;
    btnNumpadToggle.setAttribute("aria-pressed", numpadEnabled ? "true" : "false");
    btnNumpadToggle.setAttribute("data-tip", numpadEnabled
      ? "Numpad 1–9 Align on Canvas (On)"
      : "Numpad 1–9 Align on Canvas (Off)");
  }

  if (btnNumpadToggle) {
    syncNumpadToggleUI();
    btnNumpadToggle.addEventListener("click", function () {
      numpadEnabled = !numpadEnabled;
      try { localStorage.setItem("artis_numpad_align", String(numpadEnabled)); } catch (e) {}
      syncNumpadToggleUI();
      if (numpadEnabled) {
        numpadWarned = false;
        startNumpadListener();
        showToast("Numpad 1–9 Align enabled", "idle");
      } else {
        stopNumpadListener();
        showToast("Numpad 1–9 Align paused", "idle");
      }
    });
  }

  window.addEventListener("beforeunload", stopNumpadListener);

  /* ========================================================================
   * 8. DRAG-AND-DROP GROUP REORDERING (ALL TABS) & SETTINGS PERSISTENCE
   * ====================================================================== */
  function initPanelDragReorder(panelId, storageKey) {
    var panel = document.getElementById(panelId);
    if (!panel) return;

    var groups = Array.prototype.slice.call(panel.querySelectorAll(".tool-group"));
    var defaultOrder = [];
    groups.forEach(function (g, idx) {
      var gid = g.getAttribute("data-group-id") || (panelId + "-g-" + idx);
      g.setAttribute("data-group-id", gid);
      if (!g.querySelector(".group-drag-handle")) {
        var handle = document.createElement("span");
        handle.className = "group-drag-handle";
        handle.setAttribute("draggable", "true");
        handle.setAttribute("title", "Drag to reorder group");
        handle.setAttribute("aria-hidden", "true");
        handle.textContent = "⋮⋮";
        g.insertBefore(handle, g.firstChild);
      }
      defaultOrder.push(gid);
    });

    try {
      var saved = JSON.parse(localStorage.getItem(storageKey) || "null");
      if (saved && saved.length) {
        var byId = {};
        groups.forEach(function (g) { byId[g.getAttribute("data-group-id")] = g; });
        saved.forEach(function (id) {
          if (byId[id]) panel.appendChild(byId[id]);
        });
      }
    } catch (e) {}

    var draggedGroup = null;

    function clearDropMarkers() {
      var all = panel.querySelectorAll(".tool-group");
      for (var i = 0; i < all.length; i++) {
        all[i].classList.remove("is-drop-before", "is-drop-after");
      }
    }

    function saveOrder() {
      var order = [];
      var current = panel.querySelectorAll(".tool-group");
      for (var i = 0; i < current.length; i++) {
        order.push(current[i].getAttribute("data-group-id"));
      }
      try { localStorage.setItem(storageKey, JSON.stringify(order)); } catch (e) {}
    }

    panel.addEventListener("dragstart", function (e) {
      var handle = e.target.closest ? e.target.closest(".group-drag-handle") : null;
      if (!handle) {
        e.preventDefault();
        return;
      }
      var grp = handle.closest(".tool-group");
      if (!grp || grp.parentNode !== panel) return;
      draggedGroup = grp;
      grp.classList.add("is-dragging");
      hideTooltip();
      closeActiveDropdown();
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", grp.getAttribute("data-group-id") || "");
      }
    });

    panel.addEventListener("dragover", function (e) {
      if (!draggedGroup) return;
      var target = e.target.closest ? e.target.closest(".tool-group") : null;
      if (!target || target === draggedGroup || target.parentNode !== panel) return;
      e.preventDefault();
      clearDropMarkers();
      var rect = target.getBoundingClientRect();
      var before = e.clientX < (rect.left + rect.width / 2);
      target.classList.add(before ? "is-drop-before" : "is-drop-after");
    });

    panel.addEventListener("drop", function (e) {
      if (!draggedGroup) return;
      var target = e.target.closest ? e.target.closest(".tool-group") : null;
      if (!target || target === draggedGroup || target.parentNode !== panel) return;
      e.preventDefault();
      var rect = target.getBoundingClientRect();
      var before = e.clientX < (rect.left + rect.width / 2);
      panel.insertBefore(draggedGroup, before ? target : target.nextSibling);
      clearDropMarkers();
      saveOrder();
    });

    panel.addEventListener("dragend", function () {
      if (draggedGroup) draggedGroup.classList.remove("is-dragging");
      draggedGroup = null;
      clearDropMarkers();
    });

    return function resetOrder() {
      var byId = {};
      var current = panel.querySelectorAll(".tool-group");
      for (var i = 0; i < current.length; i++) {
        byId[current[i].getAttribute("data-group-id")] = current[i];
      }
      defaultOrder.forEach(function (id) {
        if (byId[id]) panel.appendChild(byId[id]);
      });
      try { localStorage.removeItem(storageKey); } catch (e) {}
    };
  }

  function initPersistedControls(ids) {
    ids.forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      var key = "artis_pref_" + id;
      try {
        var saved = localStorage.getItem(key);
        if (saved !== null) {
          if (el.type === "checkbox") el.checked = (saved === "true");
          else el.value = saved;
          if (el._syncCustomTrigger) el._syncCustomTrigger();
        }
      } catch (e) {}
      el.addEventListener("change", function () {
        try {
          localStorage.setItem(key, el.type === "checkbox" ? String(el.checked) : String(el.value));
        } catch (e) {}
      });
    });
  }

  /* ========================================================================
   * 9. REUSABLE CLICK-AND-HOLD NUMERIC STEPPER (▲ / ▼)
   * ====================================================================== */
  function initNumericSteppers() {
    var activeDelayTimer = null;
    var activeRepeatTimer = null;
    var activeAccelTimer = null;
    var activeBtn = null;

    function stopHold() {
      if (activeDelayTimer) { clearTimeout(activeDelayTimer); activeDelayTimer = null; }
      if (activeRepeatTimer) { clearInterval(activeRepeatTimer); activeRepeatTimer = null; }
      if (activeAccelTimer) { clearTimeout(activeAccelTimer); activeAccelTimer = null; }
      if (activeBtn) { activeBtn.blur(); activeBtn = null; }
    }

    window.addEventListener("mouseup", stopHold);
    window.addEventListener("pointerup", stopHold);
    window.addEventListener("pointercancel", stopHold);
    window.addEventListener("blur", stopHold);

    var numInputs = Array.prototype.slice.call(document.querySelectorAll('input[type="number"]'));
    numInputs.forEach(function (inp) {
      if (inp.closest(".num-stepper-wrap")) return;

      var wrap = document.createElement("div");
      wrap.className = "num-stepper-wrap";
      inp.parentNode.insertBefore(wrap, inp);
      wrap.appendChild(inp);

      var btns = document.createElement("div");
      btns.className = "num-stepper-btns";

      var upBtn = document.createElement("button");
      upBtn.type = "button";
      upBtn.className = "num-step-btn num-step-up";
      upBtn.tabIndex = -1;
      upBtn.setAttribute("aria-label", "Increase");
      upBtn.textContent = "▲";

      var downBtn = document.createElement("button");
      downBtn.type = "button";
      downBtn.className = "num-step-btn num-step-down";
      downBtn.tabIndex = -1;
      downBtn.setAttribute("aria-label", "Decrease");
      downBtn.textContent = "▼";

      btns.appendChild(upBtn);
      btns.appendChild(downBtn);
      wrap.appendChild(btns);

      function stepValue(dir, mult) {
        if (inp.disabled || inp.readOnly) return;
        var rawStep = inp.getAttribute("step");
        var baseStep = (rawStep && rawStep !== "any") ? parseFloat(rawStep) : 1;
        if (isNaN(baseStep) || baseStep <= 0) baseStep = 1;

        var step = baseStep * (mult || 1);
        var cur = parseFloat(inp.value);
        if (isNaN(cur)) cur = 0;

        var next = cur + dir * step;
        var minAttr = inp.getAttribute("min");
        var maxAttr = inp.getAttribute("max");
        if (minAttr !== null && minAttr !== "" && !isNaN(parseFloat(minAttr))) {
          next = Math.max(parseFloat(minAttr), next);
        }
        if (maxAttr !== null && maxAttr !== "" && !isNaN(parseFloat(maxAttr))) {
          next = Math.min(parseFloat(maxAttr), next);
        }

        var stepStr = String(baseStep);
        var stepDec = (stepStr.indexOf(".") !== -1) ? stepStr.split(".")[1].length : 0;
        var curStr = String(cur);
        var curDec = (curStr.indexOf(".") !== -1) ? curStr.split(".")[1].length : 0;
        var factor = Math.pow(10, Math.min(4, Math.max(stepDec, curDec, 2)));
        next = Math.round(next * factor) / factor;

        inp.value = String(next);
        inp.dispatchEvent(new Event("input", { bubbles: true }));
        inp.dispatchEvent(new Event("change", { bubbles: true }));
      }

      function attachStepperHold(btn, dir) {
        btn.addEventListener("pointerdown", function (e) {
          if (e.button !== 0) return;
          e.preventDefault();
          stopHold();
          activeBtn = btn;
          var mult = e.shiftKey ? 10 : 1;
          stepValue(dir, mult);

          activeDelayTimer = setTimeout(function () {
            activeRepeatTimer = setInterval(function () {
              stepValue(dir, mult);
            }, 75);
            activeAccelTimer = setTimeout(function () {
              if (activeRepeatTimer) {
                clearInterval(activeRepeatTimer);
                activeRepeatTimer = setInterval(function () {
                  stepValue(dir, mult * 2);
                }, 40);
              }
            }, 1500);
          }, 350);
        });
        btn.addEventListener("pointerup", stopHold);
        btn.addEventListener("pointerleave", stopHold);
        btn.addEventListener("pointercancel", stopHold);
      }

      attachStepperHold(upBtn, 1);
      attachStepperHold(downBtn, -1);
    });
  }

  /* Apply feature-toggle visibility & expose modular bridge */
  var featureEls = document.querySelectorAll("[data-feature]");
  for (var fi = 0; fi < featureEls.length; fi++) {
    var fKey = featureEls[fi].getAttribute("data-feature");
    if (ARTIS_FEATURES[fKey] === false) {
      featureEls[fi].hidden = true;
    }
  }
  window.ArtisBridge = {
    features: ARTIS_FEATURES,
    evalHost: evalHost,
    showToast: showToast,
    initPersistedControls: initPersistedControls
  };

  /* Init */
  var resetQuickOrder = initPanelDragReorder("panel-quick", "artis_quick_group_order");
  initPanelDragReorder("panel-prep", "artis_prep_group_order");
  initPanelDragReorder("panel-print", "artis_print_group_order");
  initPanelDragReorder("panel-forma", "artis_forma_group_order");
  initPanelDragReorder("panel-color", "artis_color_group_order");
  var btnResetQuick = document.getElementById("btn-reset-quick-order");
  if (btnResetQuick && resetQuickOrder) {
    btnResetQuick.addEventListener("click", function () {
      resetQuickOrder();
      showToast("Quick tab order reset", "idle");
    });
  }
  initCustomDropdowns();
  initNumericSteppers();
  initPersistedControls([
    "export-format", "export-prefix", "export-scale", "export-active-only",
    "ch-c", "ch-m", "ch-y", "ch-k", "cmyk-mode", "cmyk-mix", "cmyk-scope",
    "cmyk-tgt-vectors", "cmyk-tgt-text", "cmyk-tgt-gradients", "cmyk-tgt-linked", "cmyk-tgt-embedded"
  ]);
  syncCmykMixState();
  if (cs.isInCEP()) {
    cs.addEventListener(CSInterface.THEME_COLOR_CHANGED_EVENT, function () {
      cs.hostEnvironment = null;
      applyTheme();
    });
    refreshDocumentUnits();
    startNumpadListener();
  } else {
    showToast("Preview mode (install in Illustrator to run)", "idle");
  }
  applyTheme();
})();
