(function () {
  var cs = new CSInterface();
  var toastStack = document.getElementById("artis-toast-stack");
  var themeBtn = document.getElementById("btn-theme-mode");
  var spacingGapInput = document.getElementById("spacing-gap");
  var lockPropBtn = document.getElementById("btn-lock-proportions");
  var tooltipEl = document.getElementById("artis-tooltip");
  var shortcutListEl = document.getElementById("shortcut-list");
  var resetShortcutsBtn = document.getElementById("btn-reset-shortcuts");

  /* Overlays */
  var openMoreBtn = document.getElementById("btn-open-more");
  var openColorLimitBtn = document.getElementById("btn-open-color-limit");
  var openShortcutsBtn = document.getElementById("btn-open-shortcuts");
  var overlayMore = document.getElementById("overlay-more");
  var overlayColorLimit = document.getElementById("overlay-color-limit");
  var overlayShortcuts = document.getElementById("overlay-shortcuts");

  /* Color Limiter elements */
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

  var isMac = /Mac|iPod|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
  var isBusy = false;
  var recordingActionId = null;
  var gapUserEdited = false;
  var lockProportions = true;

  try {
    var savedLock = localStorage.getItem("artis_lock_proportions");
    if (savedLock === "false") lockProportions = false;
  } catch (e) {}

  var DEFAULT_SHORTCUTS = {
    openFindAndReplace: "F9",
    fitArtboardToArtwork: "F10",
    expandAppearance: "F11",
    selectSameFill: "Shift+F1",
    selectSameStroke: "Shift+F2",
    selectSameFillAndStroke: "Shift+F3",
    centerOnArtboard: "Shift+F9",
    alignToArtboardH: "Shift+F10",
    alignToArtboardV: "Shift+F11",
    matchWidthToFirst: "Alt+F1",
    matchHeightToFirst: "Alt+F2",
    batchExportArtboards: "Alt+F9",
    alignAnchor1: "Numpad1",
    alignAnchor2: "Numpad2",
    alignAnchor3: "Numpad3",
    alignAnchor4: "Numpad4",
    alignAnchor5: "Numpad5",
    alignAnchor6: "Numpad6",
    alignAnchor7: "Numpad7",
    alignAnchor8: "Numpad8",
    alignAnchor9: "Numpad9"
  };
  var SHORTCUT_SCHEMA_VER = "3";
  var shortcuts = loadShortcuts();

  /* ========================================================================
   * TOAST FEEDBACK
   * ====================================================================== */
  function setStatus(message, state) {
    if (!toastStack || !message) return;
    var kind = state || "idle";

    var existing = null;
    for (var i = 0; i < toastStack.children.length; i++) {
      if (toastStack.children[i].getAttribute("data-msg") === message) {
        existing = toastStack.children[i];
        break;
      }
    }
    if (existing) {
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

    while (toastStack.children.length >= 3) {
      toastStack.removeChild(toastStack.firstChild);
    }

    var toast = document.createElement("div");
    toast.className = "toast";
    toast.setAttribute("data-state", kind);
    toast.setAttribute("data-msg", message);
    toast.setAttribute("data-count", "1");

    var dot = document.createElement("span");
    dot.className = "toast-dot";
    dot.setAttribute("aria-hidden", "true");

    var text = document.createElement("span");
    text.textContent = message;

    toast.appendChild(dot);
    toast.appendChild(text);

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

  /* ========================================================================
   * PROPORTION LOCK & DOCUMENT UNITS
   * ====================================================================== */
  function syncLockButton() {
    if (!lockPropBtn) return;
    lockPropBtn.setAttribute("aria-pressed", lockProportions ? "true" : "false");
    lockPropBtn.setAttribute("data-tip", lockProportions ? "Constrain proportions (On)" : "Constrain proportions (Off)");
  }

  if (lockPropBtn) {
    syncLockButton();
    lockPropBtn.addEventListener("click", function () {
      lockProportions = !lockProportions;
      try {
        localStorage.setItem("artis_lock_proportions", lockProportions ? "true" : "false");
      } catch (e) {}
      syncLockButton();
      setStatus(lockProportions ? "Proportions locked for Match W / H" : "Proportions unlocked for Match W / H", "idle");
    });
  }

  if (spacingGapInput) {
    spacingGapInput.addEventListener("input", function () {
      gapUserEdited = true;
    });
    spacingGapInput.addEventListener("focus", function () {
      refreshDocumentUnits();
    });
  }

  function refreshDocumentUnits() {
    if (!cs.isInCEP() || !spacingGapInput) return;
    cs.evalScript("WB_getDocumentUnits()", function (raw) {
      try {
        var res = JSON.parse(raw);
        if (res && res.unit) {
          spacingGapInput.setAttribute("data-tip", "Gap (" + res.unit + ")");
          if (!gapUserEdited) {
            var defaultByUnit = { "in": "0.25", "cm": "0.5", "mm": "5", "pc": "1", "pt": "16", "px": "16", "Q": "20" };
            if (defaultByUnit[res.unit]) {
              spacingGapInput.value = defaultByUnit[res.unit];
            }
          }
        }
      } catch (e) {}
    });
  }

  /* ========================================================================
   * THEME (Auto / Dark / Light)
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
      resolved = getHostLuminanceTheme() || (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
    }
    document.documentElement.setAttribute("data-theme", resolved);
    try { localStorage.setItem("artis_theme_resolved", resolved); } catch (e) {}
    var labelMap = { auto: "Auto", dark: "Dark", light: "Light" };
    themeBtn.textContent = labelMap[mode] || "Auto";
  }

  themeBtn.addEventListener("click", function () {
    var order = ["auto", "dark", "light"];
    var current = "auto";
    try { current = localStorage.getItem("artis_theme_mode") || "auto"; } catch (e) {}
    var next = order[(order.indexOf(current) + 1) % order.length];
    try { localStorage.setItem("artis_theme_mode", next); } catch (e) {}
    applyTheme();
  });

  /* ========================================================================
   * OVERLAYS (More / Color Limiter / Shortcuts)
   * ====================================================================== */
  function closeAllOverlays() {
    recordingActionId = null;
    [overlayMore, overlayColorLimit, overlayShortcuts].forEach(function (el) {
      if (el) el.hidden = true;
    });
    if (openMoreBtn) openMoreBtn.setAttribute("aria-expanded", "false");
    if (openColorLimitBtn) openColorLimitBtn.setAttribute("aria-expanded", "false");
  }

  function openOverlay(overlay, triggerBtn) {
    var wasHidden = overlay.hidden;
    closeAllOverlays();
    if (wasHidden) {
      overlay.hidden = false;
      if (triggerBtn) triggerBtn.setAttribute("aria-expanded", "true");
    }
  }

  if (openMoreBtn) {
    openMoreBtn.addEventListener("click", function () {
      openOverlay(overlayMore, openMoreBtn);
    });
  }

  if (openColorLimitBtn) {
    openColorLimitBtn.addEventListener("click", function () {
      openOverlay(overlayColorLimit, openColorLimitBtn);
      if (!overlayColorLimit.hidden) {
        scanColors();
      }
    });
  }

  if (openShortcutsBtn) {
    openShortcutsBtn.addEventListener("click", function () {
      openOverlay(overlayShortcuts, openMoreBtn);
      renderShortcutManager();
    });
  }

  document.addEventListener("click", function (e) {
    var closeTarget = e.target.closest("[data-close-overlay]");
    if (closeTarget) {
      closeAllOverlays();
    }
  });

  /* ========================================================================
   * PRINT COLOR LIMITER
   * ====================================================================== */
  function scanColors() {
    if (!cs.isInCEP()) {
      colorScanScope.textContent = "(preview)";
      return;
    }
    colorChipsList.innerHTML = '<span class="swatch-tag">Scanning...</span>';
    cs.evalScript("WB_scanDocumentColors()", function (raw) {
      try {
        var res = JSON.parse(raw);
        if (!res.ok) {
          colorChipsList.innerHTML = '<span class="swatch-tag">' + (res.message || "Scan failed") + '</span>';
          setStatus(res.message || "Scan failed", "error");
          return;
        }
        colorScanScope.textContent = "(" + res.scope + ": " + res.colors.length + " colors)";
        if (labelTraceImages) {
          labelTraceImages.textContent = res.rasterCount > 0 ? "Trace images (" + res.rasterCount + ")" : "Trace images";
        }
        colorChipsList.innerHTML = "";
        res.colors.sort(function (a, b) { return b.count - a.count; });
        var targetN = Math.max(1, parseInt(colorLimitCount ? colorLimitCount.value : "3", 10) || 3);
        var allChips = res.colors.concat(res.extraSpots || []);

        if (allChips.length === 0) {
          colorChipsList.innerHTML = '<span class="swatch-tag">No vector/text colors or Spot swatches found.</span>';
          return;
        }
        var picked = 0;
        allChips.forEach(function (c) {
          var lbl = document.createElement("label");
          lbl.className = "swatch-chip";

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
          name.textContent = c.isSpot ? c.key.replace(/^SPOT:/, "") : c.key;

          var tag = document.createElement("span");
          tag.className = "swatch-tag";
          var parts = [];
          if (c.count > 0) parts.push("(" + c.count + ")");
          else parts.push("(swatch)");
          if (c.isSpot) parts.push("Spot");
          if (c.isBlack) parts.push("Black");
          tag.textContent = parts.join(" ");

          lbl.appendChild(cb);
          lbl.appendChild(dot);
          lbl.appendChild(name);
          lbl.appendChild(tag);
          colorChipsList.appendChild(lbl);
        });
      } catch (e) {
        colorChipsList.innerHTML = '<span class="swatch-tag">Could not read colors.</span>';
      }
    });
  }

  if (btnScanColors) {
    btnScanColors.addEventListener("click", scanColors);
  }

  if (btnAutopickColors) {
    btnAutopickColors.addEventListener("click", function () {
      var n = Math.max(1, parseInt(colorLimitCount ? colorLimitCount.value : "3", 10) || 3);
      var cbs = Array.prototype.slice.call(colorChipsList.querySelectorAll('input[type="checkbox"]'));
      cbs.forEach(function (cb, idx) {
        cb.checked = idx < n;
      });
      setStatus("Selected top " + Math.min(n, cbs.length) + " color(s) to keep", "idle");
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
        setStatus("Check at least one color to keep (or enable Black → CMY 100).", "error");
        return;
      }

      runHostAction(btnApplyColorLimit, "applyColorLimit", [keptKeys, doBlack, doExpand, doTrace]);
    });
  }

  if (btnPsColors) {
    btnPsColors.addEventListener("click", function () {
      var checked = Array.prototype.slice.call(colorChipsList.querySelectorAll('input[type="checkbox"]:checked'));
      var keptKeys = checked.map(function (cb) { return cb.value; }).join("|");
      var doBlack = optBlackCmy100 ? optBlackCmy100.checked : true;
      var doDither = optPsDither ? optPsDither.checked : false;
      runHostAction(btnPsColors, "sendRastersToPhotoshop", [keptKeys, doBlack, doDither]);
    });
  }

  /* ========================================================================
   * IN-PANEL CUSTOM SHORTCUTS
   * ====================================================================== */
  function loadShortcuts() {
    try {
      var ver = localStorage.getItem("artis_shortcuts_ver");
      var raw = localStorage.getItem("artis_shortcuts");
      if (ver === SHORTCUT_SCHEMA_VER && raw) return JSON.parse(raw);
      localStorage.setItem("artis_shortcuts_ver", SHORTCUT_SCHEMA_VER);
      localStorage.setItem("artis_shortcuts", JSON.stringify(DEFAULT_SHORTCUTS));
    } catch (e) {}
    return Object.assign({}, DEFAULT_SHORTCUTS);
  }

  function saveShortcuts() {
    try {
      localStorage.setItem("artis_shortcuts", JSON.stringify(shortcuts));
    } catch (e) {}
    syncShortcutBadges();
  }

  function formatComboForDisplay(combo) {
    if (!combo) return "";
    return combo.replace(/\bMod\b/g, isMac ? "Cmd" : "Ctrl");
  }

  function eventToCombo(e) {
    var key = e.key;
    if (!key) return null;
    if (key === "Control" || key === "Shift" || key === "Alt" || key === "Meta") return null;
    var parts = [];
    if (isMac ? e.metaKey : e.ctrlKey) parts.push("Mod");
    if (isMac && e.ctrlKey) parts.push("Ctrl");
    if (e.altKey) parts.push("Alt");
    if (e.shiftKey) parts.push("Shift");

    var normalizedKey = key.length === 1 ? key.toUpperCase() : key;
    if (e.code && /^Numpad[0-9]$/.test(e.code)) {
      normalizedKey = e.code;
    } else if (normalizedKey === " ") {
      normalizedKey = "Space";
    }
    parts.push(normalizedKey);
    return parts.join("+");
  }

  function getAllActionMeta() {
    var btns = Array.prototype.slice.call(document.querySelectorAll("[data-action], [data-shortcut-id]"));
    return btns.map(function (btn) {
      var id = btn.getAttribute("data-shortcut-id") || btn.getAttribute("data-action");
      var label = btn.getAttribute("data-label") || id;
      return { id: id, label: label, button: btn };
    });
  }

  function syncShortcutBadges() {
    var actions = getAllActionMeta();
    actions.forEach(function (act) {
      var combo = shortcuts[act.id] || "";
      var display = formatComboForDisplay(combo);
      act.button.setAttribute("data-tip", act.label);
      act.button.setAttribute("data-tip-kbd", display);
      act.button.removeAttribute("title");
    });
  }

  /* Instant hover / focus tooltip */
  function showTooltipFor(btn) {
    if (!tooltipEl || !btn) return;
    var label = btn.getAttribute("data-tip") || btn.getAttribute("data-label");
    if (!label) return;
    var kbd = btn.getAttribute("data-tip-kbd") || "";

    tooltipEl.textContent = label;
    if (kbd) {
      var k = document.createElement("kbd");
      k.textContent = kbd;
      tooltipEl.appendChild(k);
    }

    tooltipEl.classList.add("is-visible");
    tooltipEl.setAttribute("aria-hidden", "false");

    var rect = btn.getBoundingClientRect();
    var tipRect = tooltipEl.getBoundingClientRect();
    var left = rect.left + (rect.width - tipRect.width) / 2;
    left = Math.max(6, Math.min(left, window.innerWidth - tipRect.width - 6));

    var top = rect.top - tipRect.height - 6;
    if (top < 4) top = rect.bottom + 6;
    tooltipEl.style.left = Math.round(left) + "px";
    tooltipEl.style.top = Math.round(top) + "px";
  }

  function hideTooltip() {
    if (!tooltipEl) return;
    tooltipEl.classList.remove("is-visible");
    tooltipEl.setAttribute("aria-hidden", "true");
  }

  document.addEventListener("mouseover", function (e) {
    var btn = e.target.closest("[data-tip]");
    if (btn) showTooltipFor(btn);
  });
  document.addEventListener("mouseout", function (e) {
    var btn = e.target.closest("[data-tip]");
    if (btn && (!e.relatedTarget || !btn.contains(e.relatedTarget))) hideTooltip();
  });
  document.addEventListener("focusin", function (e) {
    var btn = e.target.closest("[data-tip]");
    if (btn) showTooltipFor(btn);
  });
  document.addEventListener("focusout", function (e) {
    if (e.target.closest("[data-tip]")) hideTooltip();
  });
  document.addEventListener("mousedown", hideTooltip);

  function renderShortcutManager() {
    if (!shortcutListEl) return;
    shortcutListEl.innerHTML = "";
    var actions = getAllActionMeta();

    actions.forEach(function (act) {
      var item = document.createElement("div");
      item.className = "shortcut-item";

      var nameSpan = document.createElement("span");
      nameSpan.className = "shortcut-name";
      nameSpan.textContent = act.label;

      var recBtn = document.createElement("button");
      recBtn.type = "button";
      recBtn.className = "shortcut-record" + (recordingActionId === act.id ? " is-recording" : "");
      recBtn.textContent = recordingActionId === act.id
        ? "Press keys..."
        : (formatComboForDisplay(shortcuts[act.id]) || "Set key");
      recBtn.addEventListener("click", function () {
        recordingActionId = recordingActionId === act.id ? null : act.id;
        renderShortcutManager();
        if (recordingActionId) {
          setStatus("Press a key combo for " + act.label + " (Esc to cancel)", "idle");
        }
      });

      var clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "shortcut-clear";
      clearBtn.textContent = "×";
      clearBtn.setAttribute("aria-label", "Clear shortcut for " + act.label);
      clearBtn.addEventListener("click", function () {
        delete shortcuts[act.id];
        if (recordingActionId === act.id) recordingActionId = null;
        saveShortcuts();
        renderShortcutManager();
        setStatus("Cleared shortcut for " + act.label, "idle");
      });

      item.appendChild(nameSpan);
      item.appendChild(recBtn);
      item.appendChild(clearBtn);
      shortcutListEl.appendChild(item);
    });
  }

  if (resetShortcutsBtn) {
    resetShortcutsBtn.addEventListener("click", function () {
      shortcuts = Object.assign({}, DEFAULT_SHORTCUTS);
      recordingActionId = null;
      saveShortcuts();
      renderShortcutManager();
      setStatus("Restored default shortcuts", "success");
    });
  }

  /* Global in-panel key listener */
  document.addEventListener("keydown", function (e) {
    if (recordingActionId) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        recordingActionId = null;
        renderShortcutManager();
        setStatus("Shortcut recording cancelled", "idle");
        return;
      }
      var combo = eventToCombo(e);
      if (!combo) return;

      for (var existingId in shortcuts) {
        if (shortcuts.hasOwnProperty(existingId) && existingId !== recordingActionId && shortcuts[existingId] === combo) {
          setStatus(formatComboForDisplay(combo) + " is already assigned.", "error");
          return;
        }
      }

      shortcuts[recordingActionId] = combo;
      recordingActionId = null;
      saveShortcuts();
      renderShortcutManager();
      setStatus("Assigned " + formatComboForDisplay(combo), "success");
      return;
    }

    if (e.key === "Escape") {
      closeAllOverlays();
      return;
    }

    var tag = document.activeElement && document.activeElement.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;

    var pressed = eventToCombo(e);
    if (!pressed) return;

    for (var actionId in shortcuts) {
      if (shortcuts.hasOwnProperty(actionId) && shortcuts[actionId] === pressed) {
        e.preventDefault();
        var targetBtn = document.querySelector('[data-shortcut-id="' + actionId + '"], [data-action="' + actionId + '"]');
        if (targetBtn) targetBtn.click();
        return;
      }
    }
  });

  /* ========================================================================
   * EXTENDSCRIPT EXECUTION
   * ====================================================================== */
  function runHostAction(button, fnName, args) {
    if (isBusy) return;
    isBusy = true;
    button.setAttribute("aria-busy", "true");
    button.disabled = true;
    button.blur();

    var serializedArgs = (args || []).map(function (a) {
      return JSON.stringify(a);
    }).join(", ");

    var call = "WB_" + fnName + "(" + serializedArgs + ")";
    cs.evalScript(call, function (rawResult) {
      isBusy = false;
      button.removeAttribute("aria-busy");
      button.disabled = false;
      if (document.activeElement === button) button.blur();

      if (!rawResult || rawResult === "EvalScript error.") {
        setStatus("Illustrator could not run that command.", "error");
        return;
      }

      try {
        var res = JSON.parse(rawResult);
        setStatus(res.message || (res.ok ? "Done" : "Action failed"), res.ok ? "success" : "error");
        if (res.ok && fnName !== "openFindAndReplace" && fnName !== "offsetPath" && cs.isInCEP()) {
          cs.evalScript("try{if(app.documents.length>0)app.activeDocument.activate();}catch(e){}");
        }
      } catch (e) {
        setStatus(String(rawResult), "idle");
      }
    });
  }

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
    runHostAction(btn, fnName, args);
  });

  var exportBtn = document.getElementById("btn-run-export");
  if (exportBtn) {
    exportBtn.addEventListener("click", function () {
      var format = document.getElementById("export-format").value;
      var prefix = document.getElementById("export-prefix").value || "";
      var scale = parseFloat(document.getElementById("export-scale").value) || 100;
      var activeOnly = document.getElementById("export-active-only").checked;
      runHostAction(exportBtn, "batchExportArtboards", [format, prefix, scale, activeOnly]);
    });
  }

  /* Prevent tool/pill buttons from holding focus on click */
  document.addEventListener("mousedown", function (e) {
    var btn = e.target.closest("button");
    if (btn && !btn.classList.contains("shortcut-record")) {
      e.preventDefault();
    }
  });

  document.addEventListener("mouseleave", function () {
    var active = document.activeElement;
    if (active && active.tagName !== "INPUT" && active.tagName !== "SELECT" && active.tagName !== "TEXTAREA") {
      active.blur();
    }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && document.activeElement && document.activeElement.tagName === "INPUT") {
      document.activeElement.blur();
    }
  });

  /* Init */
  if (cs.isInCEP()) {
    cs.addEventListener(CSInterface.THEME_COLOR_CHANGED_EVENT, function () {
      cs.hostEnvironment = null;
      applyTheme();
    });
  } else {
    setStatus("Preview mode (install in Illustrator to run)", "idle");
  }
  applyTheme();
  syncShortcutBadges();
})();
