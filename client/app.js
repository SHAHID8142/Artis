(function () {
  /* Feature Toggles: set any tool to false to disable & hide it cleanly */
  var ARTIS_FEATURES = {
    tabsManager: true,
    printProfileSwitcher: true,
    clientProofGenerator: true,
    prepressPreflight: true,
    safePrintCopyExport: true,
    tacInkAudit: true,
    registrationsTab: true,
    formaImposition: true,
    cornersTab: true,
    marginsStudio: true,
    pasteToArtboards: true,
    cmykAssets: true,
    collectLinks: true
  };

  var windowRole = (document.body && document.body.getAttribute("data-window")) || "main";
  var isPopupWindow = (windowRole === "popup");

  var POPUP_EXT_ID = "com.shahid.artis.popup";
  var EVT_OPEN_TOOL = "com.shahid.artis.openTool";
  var EVT_CLOSE_POPUP = "com.shahid.artis.closePopup";
  var EVT_POPUP_STATE = "com.shahid.artis.popupState";
  var EVT_POPUP_READY = "com.shahid.artis.popupReady";
  var EVT_THEME_SYNC = "com.shahid.artis.themeChanged";

  var POPUP_META = {
    tabs:          { title: "Artis — Tab Stops",     w: 560, h: 210 },
    corners:       { title: "Artis — Corners",       w: 568, h: 195 },
    margins:       { title: "Artis — Margins",       w: 630, h: 355 },
    paste:         { title: "Artis — Smart Paste",   w: 660, h: 270 },
    prep:          { title: "Artis — Prep & Layers", w: 465, h: 105 },
    print:         { title: "Artis — Print",         w: 645, h: 255 },
    registrations: { title: "Artis — Registrations", w: 695, h: 615 },
    forma:         { title: "Artis — Forma Setting", w: 820, h: 635 },
    color:         { title: "Artis — Color & CMYK",  w: 660, h: 300 }
  };

  var activePopupTool = null;
  var previewPopupRef = null;
  var toggleCloseFallbackTimer = null;
  var popupHeartbeatTimer = null;
  var popupWatchTimer = null;

  function startPopupWatch() {
    if (isPopupWindow || popupWatchTimer) return;
    popupWatchTimer = setInterval(function () {
      if (!activePopupTool) {
        clearInterval(popupWatchTimer);
        popupWatchTimer = null;
        return;
      }
      try {
        var openFlag = localStorage.getItem("artis_popup_open");
        var hb = parseInt(localStorage.getItem("artis_popup_hb") || "0", 10);
        if (openFlag === "0" || (hb > 0 && Date.now() - hb > 2600)) {
          syncLauncherHighlight(null);
          clearInterval(popupWatchTimer);
          popupWatchTimer = null;
        }
      } catch (e) {}
    }, 800);
  }

  var cs = new CSInterface();
  var isWindows = /win/i.test((cs.getOSInformation && cs.getOSInformation()) || navigator.platform || navigator.userAgent || "");
  var returnFocusTimer = null;
  var keyInterestInputMode = false;

  var WIN_TEXT_KEY_INTEREST = JSON.stringify([
    { keyCode: 8 },                      // Backspace
    { keyCode: 13 },                     // Enter
    { keyCode: 27 },                     // Escape
    { keyCode: 35 },                     // End
    { keyCode: 36 },                     // Home
    { keyCode: 37 },                     // ArrowLeft
    { keyCode: 38 },                     // ArrowUp
    { keyCode: 39 },                     // ArrowRight
    { keyCode: 40 },                     // ArrowDown
    { keyCode: 46 },                     // Delete
    { keyCode: 65, ctrlKey: true },      // Ctrl+A
    { keyCode: 67, ctrlKey: true },      // Ctrl+C
    { keyCode: 86, ctrlKey: true },      // Ctrl+V
    { keyCode: 88, ctrlKey: true },      // Ctrl+X
    { keyCode: 89, ctrlKey: true },      // Ctrl+Y
    { keyCode: 90, ctrlKey: true }       // Ctrl+Z
  ]);

  function isTextEditable(el) {
    if (!el || el.nodeType !== 1) return false;
    var tag = el.tagName;
    if (tag === "TEXTAREA") return true;
    if (tag === "INPUT") {
      var t = (el.type || "text").toLowerCase();
      return t !== "checkbox" && t !== "radio" && t !== "button" && t !== "submit" && t !== "reset" && t !== "file";
    }
    return !!el.isContentEditable;
  }

  function setWinKeyInterest(forInput) {
    if (!isWindows || !cs.isInCEP()) return;
    if (keyInterestInputMode === !!forInput) return;
    keyInterestInputMode = !!forInput;
    try {
      cs.registerKeyEventsInterest(keyInterestInputMode ? WIN_TEXT_KEY_INTEREST : "[]");
    } catch (e) {}
  }

  function cancelReturnHostFocus() {
    if (returnFocusTimer) {
      clearTimeout(returnFocusTimer);
      returnFocusTimer = null;
    }
  }

  function returnHostFocusNow() {
    cancelReturnHostFocus();
    if (!isWindows || !cs.isInCEP()) return;
    if (isBusy || openDropdownState || isTextEditable(document.activeElement)) return;
    if (document.activeElement && document.activeElement !== document.body && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }
    try {
      cs.evalScript("Artis_returnFocus()");
    } catch (e) {}
  }

  function scheduleReturnHostFocus(delayMs) {
    if (!isWindows || !cs.isInCEP()) return;
    cancelReturnHostFocus();
    returnFocusTimer = setTimeout(function () {
      returnFocusTimer = null;
      if (!document.hasFocus()) return;
      returnHostFocusNow();
    }, typeof delayMs === "number" ? delayMs : 60);
  }

  function disableNonTextTabStops() {
    var nodes = document.querySelectorAll("button, summary, input[type='checkbox'], input[type='radio'], select.is-enhanced");
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].tabIndex = -1;
    }
  }

  var shell = document.querySelector(".native-shell");
  var toastStack = document.getElementById("artis-toast-stack");
  var tooltipEl = document.getElementById("artis-tooltip");
  var themeBtn = document.getElementById("btn-theme-mode");
  var spacingGapInput = document.getElementById("spacing-gap");
  var lockPropBtn = document.getElementById("btn-lock-proportions");
  var tabs = Array.prototype.slice.call(document.querySelectorAll('[role="tab"]'));
  var panels = Array.prototype.slice.call(document.querySelectorAll('[role="tabpanel"]'));
  var launcherBtns = Array.prototype.slice.call(document.querySelectorAll("[data-open-popup]"));
  var popupCloseBtn = document.getElementById("btn-popup-close");
  var popupResetBtn = document.getElementById("btn-popup-reset");
  var tabResetRegistry = {};

  function updatePopupResetTip(toolKey) {
    if (!popupResetBtn) return;
    var labelMap = {
      tabs: "Tabs", corners: "Corners", margins: "Margins", paste: "Paste", prep: "Prep",
      print: "Print", registrations: "Marks", forma: "Forma", color: "Color"
    };
    var nm = labelMap[toolKey] || "this tab";
    popupResetBtn.setAttribute("data-tip", "Restore " + nm + " defaults");
  }

  function registerTabReset(tabKey, fn) {
    if (tabKey && typeof fn === "function") {
      tabResetRegistry[tabKey] = fn;
    }
  }

  function dispatchCepEvent(type, payloadObj) {
    if (!cs.isInCEP() || typeof CSEvent === "undefined") return;
    try {
      var env = cs.getHostEnvironment();
      var appId = (env && env.appId) ? env.appId : "ILST";
      var extId = cs.getExtensionID() || "";
      var evt = new CSEvent(type, "APPLICATION", appId, extId);
      evt.data = JSON.stringify(payloadObj || {});
      cs.dispatchEvent(evt);
    } catch (e) {}
  }

  function parseEventData(evt) {
    if (!evt) return {};
    if (typeof evt.data === "object" && evt.data !== null) return evt.data;
    try { return JSON.parse(String(evt.data || "{}")); } catch (e) { return {}; }
  }

  function syncLauncherHighlight(toolKey) {
    activePopupTool = toolKey || null;
    launcherBtns.forEach(function (b) {
      var k = b.getAttribute("data-open-popup");
      var on = !!(activePopupTool && k === activePopupTool);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.classList.toggle("is-popup-open", on);
    });
    if (!isPopupWindow && activePopupTool) {
      startPopupWatch();
    } else if (!activePopupTool && popupWatchTimer) {
      clearInterval(popupWatchTimer);
      popupWatchTimer = null;
    }
  }

  function openPopupTool(toolKey) {
    var key = POPUP_META[toolKey] ? toolKey : "tabs";
    if (toggleCloseFallbackTimer) {
      clearTimeout(toggleCloseFallbackTimer);
      toggleCloseFallbackTimer = null;
    }

    if (!isPopupWindow && activePopupTool === key) {
      // Ask live popup to close; if it was already closed via OS X button, reopen after 90ms
      if (cs.isInCEP()) {
        dispatchCepEvent(EVT_CLOSE_POPUP, { tool: key });
        toggleCloseFallbackTimer = setTimeout(function () {
          toggleCloseFallbackTimer = null;
          try { localStorage.setItem("artis_popup_tool", key); } catch (e) {}
          syncLauncherHighlight(key);
          dispatchCepEvent(EVT_OPEN_TOOL, { tool: key });
          cs.requestOpenExtension(POPUP_EXT_ID, "");
        }, 90);
      } else if (previewPopupRef && !previewPopupRef.closed) {
        syncLauncherHighlight(null);
        previewPopupRef.close();
      } else {
        syncLauncherHighlight(null);
        openPopupTool(key);
      }
      return;
    }

    try {
      localStorage.setItem("artis_popup_tool", key);
      localStorage.setItem("artis_popup_open", "1");
      localStorage.setItem("artis_popup_hb", String(Date.now()));
    } catch (e) {}
    if (isPopupWindow) {
      switchPopupTool(key);
      return;
    }

    syncLauncherHighlight(key);
    if (cs.isInCEP()) {
      dispatchCepEvent(EVT_OPEN_TOOL, { tool: key });
      cs.requestOpenExtension(POPUP_EXT_ID, "");
      setTimeout(function () {
        if (activePopupTool === key) dispatchCepEvent(EVT_OPEN_TOOL, { tool: key });
      }, 220);
    } else {
      var meta = POPUP_META[key];
      var feats = "width=" + meta.w + ",height=" + meta.h + ",resizable=yes,scrollbars=yes";
      previewPopupRef = window.open("popup.html?tool=" + encodeURIComponent(key), "artis_studio_popup", feats);
      if (previewPopupRef) {
        try { previewPopupRef.focus(); } catch (ef) {}
      }
    }
  }

  function fitPopupHeight(toolKey) {
    if (!isPopupWindow || !cs.isInCEP()) return;
    var key = toolKey || activePopupTool || "tabs";
    var meta = POPUP_META[key] || { w: 600, h: 420 };
    var header = document.querySelector(".popup-header-strip");
    var activePanel = document.querySelector('.tab-panel:not([hidden])');
    if (!activePanel) {
      cs.resizeContent(meta.w, meta.h);
      return;
    }
    var headerH = header ? Math.ceil(header.getBoundingClientRect().height) : 24;
    var panelH = Math.ceil(activePanel.scrollHeight) + 18;
    var targetH = Math.max(100, Math.min(760, headerH + panelH));
    cs.resizeContent(meta.w, targetH);
  }

  function switchPopupTool(toolKey) {
    if (!isPopupWindow) return;
    var key = POPUP_META[toolKey] ? toolKey : "tabs";
    var targetTab = document.getElementById("tab-" + key);
    if (!targetTab || targetTab.hidden) {
      targetTab = tabs.filter(function (t) { return !t.hidden; })[0] || null;
      if (targetTab) key = targetTab.getAttribute("data-popup-key") || key;
    }
    activePopupTool = key;
    if (targetTab) {
      activateTab(targetTab, true);
    }
    var meta = POPUP_META[key] || { title: "Artis Studio", w: 600, h: 420 };
    cs.setWindowTitle(meta.title);
    if (cs.isInCEP()) {
      cs.resizeContent(meta.w, meta.h);
      setTimeout(function () { fitPopupHeight(key); }, 35);
    }
    try {
      localStorage.setItem("artis_popup_tool", key);
      localStorage.setItem("artis_popup_open", "1");
      localStorage.setItem("artis_popup_hb", String(Date.now()));
    } catch (e) {}
    dispatchCepEvent(EVT_POPUP_STATE, { open: true, tool: key });
  }

  function markPopupClosed() {
    if (popupHeartbeatTimer) {
      clearInterval(popupHeartbeatTimer);
      popupHeartbeatTimer = null;
    }
    try {
      localStorage.setItem("artis_popup_open", "0");
      localStorage.setItem("artis_popup_hb", "0");
    } catch (e) {}
    dispatchCepEvent(EVT_POPUP_STATE, { open: false, tool: null });
  }

  function closePopupWindow() {
    if (!isPopupWindow) return;
    markPopupClosed();
    scheduleReturnHostFocus(20);
    setTimeout(function () { cs.closeExtension(); }, 25);
  }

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
  var bgInFlight = {};
  var focusRefreshTimer = null;
  var gapUserEdited = false;
  var lockProportions = true;

  function cancelBgFocusRefresh() {
    if (focusRefreshTimer) {
      clearTimeout(focusRefreshTimer);
      focusRefreshTimer = null;
    }
  }

  function scheduleBgUnitRefresh(delayMs) {
    cancelBgFocusRefresh();
    focusRefreshTimer = setTimeout(function () {
      focusRefreshTimer = null;
      refreshDocumentUnits(false);
    }, typeof delayMs === "number" ? delayMs : 180);
  }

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
    if (busy) cancelBgFocusRefresh();
    if (busy && typeof closeActiveDropdown === "function") closeActiveDropdown();
    if (shell) shell.classList.toggle("is-busy", busy);
    var allBtns = document.querySelectorAll(".btn");
    for (var i = 0; i < allBtns.length; i++) {
      if (allBtns[i].getAttribute("data-allow-busy") === "true" ||
          allBtns[i].hasAttribute("data-open-popup")) continue;
      allBtns[i].disabled = busy;
    }
    if (triggerBtn) {
      if (busy) triggerBtn.setAttribute("aria-busy", "true");
      else triggerBtn.removeAttribute("aria-busy");
    }
  }

  /* Non-blocking background host query — NEVER disables buttons, closes dropdowns, or steals focus */
  function evalHostBg(fnName, args, onSuccess, onError) {
    if (!cs.isInCEP() || isBusy) return;
    if (bgInFlight[fnName]) return;
    bgInFlight[fnName] = true;

    var serializedArgs = (args || []).map(function (a) {
      return JSON.stringify(a);
    }).join(", ");

    var targetCall = (fnName.indexOf("Artis_") === 0) ? fnName : ("WB_" + fnName);
    cs.evalScript(targetCall + "(" + serializedArgs + ")", function (rawResult) {
      delete bgInFlight[fnName];
      if (!rawResult || rawResult === "EvalScript error.") {
        if (typeof onError === "function") onError(null);
        return;
      }
      try {
        var res = JSON.parse(rawResult);
        if (res.ok && typeof onSuccess === "function") onSuccess(res);
        else if (!res.ok && typeof onError === "function") onError(res);
      } catch (e) {
        if (typeof onError === "function") onError(null);
      }
    });
  }

  function evalHost(fnName, args, triggerBtn, onSuccess, quiet, onError) {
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
        if (typeof onError === "function") onError(null);
        scheduleReturnHostFocus(40);
        return;
      }

      try {
        var res = JSON.parse(rawResult);
        var actionFolder = (res.data && res.data.folder) ? res.data.folder : "";
        var warnList = (res.warnings && res.warnings.length > 0) ? res.warnings : null;
        if (!quiet && res.message) {
          showToast(
            res.message,
            res.ok ? "success" : "error",
            actionFolder ? "Open" : null,
            actionFolder ? function () { revealFolder(actionFolder); } : null,
            warnList
          );
        } else if (warnList) {
          showToast(warnList.join(" "), "warning");
        }
        if (res.ok && typeof onSuccess === "function") {
          onSuccess(res);
        } else if (!res.ok && typeof onError === "function") {
          onError(res);
        }
      } catch (e) {
        if (!quiet) showToast(String(rawResult), "idle");
        if (typeof onError === "function") onError(null);
      }
      scheduleReturnHostFocus(40);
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

  var activeNativeToastProc = null;

  function normalizeToastState(raw) {
    var s = String(raw || "idle").toLowerCase();
    if (s === "ok" || s === "success") return "success";
    if (s === "err" || s === "error") return "error";
    if (s === "warn" || s === "warning") return "warning";
    return "idle";
  }

  function showNativeIllustratorToast(message, kind, actionLabel, onAction, warnings) {
    if (!cs.isInCEP()) return false;
    var nr = (typeof cep_node !== "undefined" && typeof cep_node.require === "function")
      ? cep_node.require
      : ((typeof require === "function") ? require : null);
    if (!nr) return false;

    try {
      var fs = nr("fs");
      var path = nr("path");
      var cp = nr("child_process");
      var extRoot = "";
      try { extRoot = cs.getSystemPath("extension") || ""; } catch (eP) {}
      if (!extRoot) {
        extRoot = path.dirname(path.dirname(decodeURIComponent(window.location.pathname).replace(/^\/([A-Za-z]:)/, "$1")));
      }

      var theme = (document.documentElement && document.documentElement.getAttribute("data-theme") === "light") ? "light" : "dark";
      var keepLonger = !!(actionLabel || (warnings && warnings.length));
      var words = String(message).split(/\s+/).length;
      var durationMs = (keepLonger ? 5500 : 3000) + Math.min(3000, Math.ceil(words / 10) * 600);
      var warnCount = (warnings && warnings.length) ? warnings.length : 0;
      // Only pass avoidRect when real non-zero screen coordinates exist (CEP macOS often reports 0,0,
      // while macOS CoreGraphics already discovers all live Illustrator & CEP panels directly!)
      var avoidStr = "";
      if (isWindows && typeof window.screenX === "number" && typeof window.screenY === "number" &&
          (window.screenX > 0 || window.screenY > 0) && window.outerWidth > 0 && window.outerHeight > 0) {
        avoidStr = Math.round(window.screenX) + "," + Math.round(window.screenY) + "," + Math.round(window.outerWidth) + "," + Math.round(window.outerHeight);
      }

      var cmd = "";
      var args = [];
      var macOutFile = "";
      var macReplyTimer = null;
      var os = nr("os");

      if (activeNativeToastProc) {
        try { activeNativeToastProc.kill(); } catch (eK) {}
        activeNativeToastProc = null;
      }

      if (isWindows) {
        var psPath = path.join(extRoot, "client", "toast", "artis-toast-win.ps1");
        if (!fs.existsSync(psPath)) return false;
        cmd = "powershell.exe";
        args = [
          "-NoProfile", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass",
          "-File", psPath,
          "-Msg", String(message),
          "-State", kind,
          "-Theme", theme,
          "-Ms", String(durationMs)
        ];
        if (actionLabel) { args.push("-Action"); args.push(String(actionLabel)); }
        if (warnCount > 0) { args.push("-Warns"); args.push(String(warnCount)); }
        if (avoidStr) { args.push("-Avoid"); args.push(avoidStr); }
      } else {
        var appBundlePath = path.join(extRoot, "client", "toast", "ArtisToastHUD.app");
        var appBinPath = path.join(appBundlePath, "Contents", "MacOS", "artis-toast-mac");
        if (!fs.existsSync(appBinPath)) return false;
        // Launch via macOS LaunchServices (`open -g -n -a`) so ArtisToastHUD runs outside
        // CEPHtmlEngine's Illustrator XPC coalition and NEVER steals frontmost activation
        // or triggers Illustrator's hidesOnDeactivate floating-panel hiding!
        cmd = "/usr/bin/open";
        args = ["-g", "-n", "-a", appBundlePath, "--args",
          "--msg", String(message),
          "--state", kind,
          "--theme", theme,
          "--ms", String(durationMs)
        ];
        if (actionLabel) { args.push("--action"); args.push(String(actionLabel)); }
        if (warnCount > 0) { args.push("--warns"); args.push(String(warnCount)); }
        if (avoidStr) { args.push("--avoid"); args.push(avoidStr); }
        if (actionLabel || warnCount > 0) {
          macOutFile = path.join(os.tmpdir(), "artis_toast_reply_" + Date.now() + "_" + Math.floor(Math.random() * 9999) + ".txt");
          args.push("--out");
          args.push(macOutFile);
        }
      }

      var spawnAt = Date.now();
      var fellBack = false;
      var fallbackOnce = function () {
        if (fellBack) return;
        fellBack = true;
        if (macReplyTimer) { clearInterval(macReplyTimer); macReplyTimer = null; }
        renderDomToast(message, kind, actionLabel, onAction, warnings);
      };

      var handleToastSignal = function (sig) {
        if (sig.indexOf("ACTION") !== -1 && typeof onAction === "function") {
          try { onAction(); } catch (eAct) {}
        }
        if (sig.indexOf("WARNINGS") !== -1 && warnings && warnings.length) {
          showToast(warnings.join(" • "), "warning");
        }
      };

      if (macOutFile) {
        var pollDeadline = Date.now() + durationMs + 2500;
        macReplyTimer = setInterval(function () {
          try {
            if (fs.existsSync(macOutFile)) {
              var sig = String(fs.readFileSync(macOutFile, "utf8") || "");
              try { fs.unlinkSync(macOutFile); } catch (eU) {}
              clearInterval(macReplyTimer);
              macReplyTimer = null;
              handleToastSignal(sig);
              return;
            }
          } catch (ePoll) {}
          if (Date.now() > pollDeadline) {
            clearInterval(macReplyTimer);
            macReplyTimer = null;
            try { if (fs.existsSync(macOutFile)) fs.unlinkSync(macOutFile); } catch (eU2) {}
          }
        }, 120);
      }

      var child = cp.spawn(cmd, args, { stdio: isWindows ? ["ignore", "pipe", "ignore"] : "ignore", windowsHide: true });
      if (isWindows) activeNativeToastProc = child;

      if (child.stdout) {
        var outBuf = "";
        child.stdout.on("data", function (chunk) {
          outBuf += String(chunk);
          if (outBuf.indexOf("ACTION") !== -1) {
            outBuf = outBuf.replace("ACTION", "");
            handleToastSignal("ACTION");
          }
          if (outBuf.indexOf("WARNINGS") !== -1) {
            outBuf = outBuf.replace("WARNINGS", "");
            handleToastSignal("WARNINGS");
          }
        });
      }
      child.on("exit", function (code) {
        if (activeNativeToastProc === child) activeNativeToastProc = null;
        if (code && code !== 0 && (Date.now() - spawnAt) < 500) fallbackOnce();
      });
      child.on("error", function () {
        if (activeNativeToastProc === child) activeNativeToastProc = null;
        fallbackOnce();
      });
      return true;
    } catch (e) {
      return false;
    }
  }

  function showToast(message, state, actionLabel, onAction, warnings) {
    if (!message) return;
    // Support both (msg, state, actionLabel, onAction, warnings) and (msg, state, { action: { label, onClick }, warnings })
    if (actionLabel && typeof actionLabel === "object") {
      var opts = actionLabel;
      actionLabel = (opts.action && opts.action.label) ? opts.action.label : "";
      onAction = (opts.action && typeof opts.action.onClick === "function") ? opts.action.onClick : null;
      warnings = opts.warnings || warnings;
    }
    var kind = normalizeToastState(state);

    // Prefer native non-activating Illustrator Canvas Top-Center HUD (never overlaps Artis or Illustrator top bars)
    if (showNativeIllustratorToast(message, kind, actionLabel, onAction, warnings)) {
      return;
    }
    renderDomToast(message, kind, actionLabel, onAction, warnings);
  }

  function renderDomToast(message, kind, actionLabel, onAction, warnings) {
    if (!toastStack) return;

    for (var i = 0; i < toastStack.children.length; i++) {
      var existing = toastStack.children[i];
      if (existing.getAttribute("data-msg") === message && !actionLabel && !(warnings && warnings.length)) {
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

    if (warnings && warnings.length > 0) {
      var warnJoined = warnings.join(" • ");
      var warnBtn = document.createElement("button");
      warnBtn.type = "button";
      warnBtn.className = "toast-warn-badge";
      warnBtn.tabIndex = -1;
      warnBtn.textContent = "⚠ " + warnings.length;
      warnBtn.setAttribute("data-tip", warnJoined);
      warnBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        showToast(warnJoined, "warning");
      });
      toast.appendChild(warnBtn);
    }

    if (actionLabel && typeof onAction === "function") {
      var actBtn = document.createElement("button");
      actBtn.type = "button";
      actBtn.className = "toast-action-btn";
      actBtn.tabIndex = -1;
      actBtn.textContent = actionLabel;
      actBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        onAction();
      });
      toast.appendChild(actBtn);
    }

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "toast-close-btn";
    closeBtn.tabIndex = -1;
    closeBtn.setAttribute("aria-label", "Dismiss notification");
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      dismissToastNow(toast);
    });
    toast.appendChild(closeBtn);

    toast.addEventListener("click", function () {
      dismissToastNow(toast);
    });
    toast.addEventListener("mouseenter", function () {
      if (toast._timer) clearTimeout(toast._timer);
    });
    toast.addEventListener("mouseleave", function () {
      scheduleToastDismiss(toast, message, !!(actionLabel || (warnings && warnings.length)));
    });

    toastStack.appendChild(toast);
    scheduleToastDismiss(toast, message, !!(actionLabel || (warnings && warnings.length)));
  }

  function dismissToastNow(toast) {
    if (!toast || toast._leaving) return;
    toast._leaving = true;
    if (toast._timer) clearTimeout(toast._timer);
    toast.classList.add("is-leaving");
    setTimeout(function () {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 160);
  }

  function scheduleToastDismiss(toast, message, keepLonger) {
    var words = String(message).split(/\s+/).length;
    var ms = (keepLonger ? 5500 : 2800) + Math.min(3000, Math.ceil(words / 10) * 600);
    toast._timer = setTimeout(function () {
      if (document.hidden) {
        scheduleToastDismiss(toast, message, keepLonger);
        return;
      }
      dismissToastNow(toast);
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
      dispatchCepEvent(EVT_THEME_SYNC, { mode: next });
    });
  }

  function activateTab(tab, skipPersist) {
    closeActiveDropdown();
    tabs.forEach(function (t) {
      t.setAttribute("aria-selected", t === tab ? "true" : "false");
    });
    panels.forEach(function (p) {
      p.hidden = p.id !== tab.getAttribute("aria-controls");
    });
    if (!skipPersist) {
      try { localStorage.setItem("artis_active_tab", tab.id); } catch (e) {}
    }
    if (tab.id === "tab-quick") refreshDocumentUnits();
    if (tab.id === "tab-color") scanColors();
    if (tab.id === "tab-tabs" && typeof window.ArtisTabsRefresh === "function") {
      window.ArtisTabsRefresh();
    } else if (tab.id === "tab-margins" && typeof window.ArtisMarginsRefresh === "function") {
      window.ArtisMarginsRefresh();
    } else if (tab.id === "tab-paste" && typeof window.ArtisPasteRefresh === "function") {
      window.ArtisPasteRefresh();
    } else if (tab.id === "tab-forma" && typeof window.ArtisFormaRefresh === "function") {
      window.ArtisFormaRefresh();
    } else if (isPopupWindow) {
      refreshDocumentUnits(false);
    }
    if (isPopupWindow) {
      var pKey = tab.getAttribute("data-popup-key");
      if (pKey && POPUP_META[pKey]) {
        activePopupTool = pKey;
        updatePopupResetTip(pKey);
        cs.setWindowTitle(POPUP_META[pKey].title);
        if (cs.isInCEP()) {
          cs.resizeContent(POPUP_META[pKey].w, POPUP_META[pKey].h);
          setTimeout(function () { fitPopupHeight(pKey); }, 35);
        }
        try { localStorage.setItem("artis_popup_tool", pKey); } catch (ep) {}
        dispatchCepEvent(EVT_POPUP_STATE, { open: true, tool: pKey });
      }
    }
  }

  tabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      activateTab(tab);
    });
  });

  launcherBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      var toolKey = btn.getAttribute("data-open-popup");
      if (toolKey) openPopupTool(toolKey);
    });
  });

  if (popupResetBtn) {
    popupResetBtn.addEventListener("click", function () {
      var key = activePopupTool || "tabs";
      if (typeof tabResetRegistry[key] === "function") {
        tabResetRegistry[key]();
      }
    });
  }

  if (popupCloseBtn) {
    popupCloseBtn.addEventListener("click", closePopupWindow);
  }

  var lastDocRulerUnit = null;
  var lastUnitRefreshAt = 0;

  function normalizeRulerUnit(u) {
    if (!u) return null;
    var s = String(u);
    if (s === "mm" || s === "in" || s === "cm" || s === "pt" || s === "px") return s;
    if (s === "pc" || s === "Q") return "pt";
    return null;
  }

  function refreshDocumentUnits(force) {
    if (!cs.isInCEP() || isBusy) return;
    var now = Date.now();
    if (!force && now - lastUnitRefreshAt < 650) return;
    lastUnitRefreshAt = now;
    evalHostBg("getDocumentUnits", [], function (res) {
      if (res.data && res.data.unit) {
        var rawUnit = res.data.unit;
        if (spacingGapInput) {
          spacingGapInput.setAttribute("data-tip", "Gap (" + rawUnit + ")");
          if (!gapUserEdited) {
            var defaultByUnit = { "in": "0.25", "cm": "0.5", "mm": "5", "pc": "1", "pt": "16", "px": "16", "Q": "20" };
            if (defaultByUnit[rawUnit]) spacingGapInput.value = defaultByUnit[rawUnit];
          }
        }
        var norm = normalizeRulerUnit(rawUnit);
        if (norm) {
          var changed = (lastDocRulerUnit !== null && lastDocRulerUnit !== norm);
          lastDocRulerUnit = norm;
          try {
            window.dispatchEvent(new CustomEvent("artis:docUnit", {
              detail: { unit: norm, rawUnit: rawUnit, changed: changed }
            }));
          } catch (eEvt) {}
        }
      }
    });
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
    if (!colorChipsList) return;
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
    var wrap = cmykMix.closest ? cmykMix.closest(".num-stepper-wrap") : null;
    if (wrap) wrap.classList.toggle("is-disabled", !active);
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

  /* Simple Quick Corners Bar (main toolbar) */
  var qCrnRadius = document.getElementById("quick-crn-radius");
  var qCrnMode = document.getElementById("quick-crn-mode");
  var qCrnApply = document.getElementById("btn-quick-crn-apply");
  var qCrnReset = document.getElementById("btn-quick-crn-reset");
  var qCrnDocUnit = "mm";
  var qCrnUserEdited = false;
  var QCRN_DEFAULT_BY_UNIT = { mm: "5", cm: "0.5", "in": "0.2", pt: "12", px: "12" };

  function syncQuickCornerUnitLabels(unit) {
    if (!unit) return;
    qCrnDocUnit = unit;
    if (qCrnMode && qCrnMode.options) {
      for (var oi = 0; oi < qCrnMode.options.length; oi++) {
        var opt = qCrnMode.options[oi];
        if (opt.value === "fixed") opt.textContent = "Fixed (" + unit + ")";
        else if (opt.value === "concentric_in") opt.textContent = "Auto + (" + unit + ")";
        else if (opt.value === "concentric_out") opt.textContent = "Auto \u2212 (" + unit + ")";
      }
      if (qCrnMode._syncCustomTrigger) qCrnMode._syncCustomTrigger();
    }
    if (qCrnRadius && !qCrnUserEdited && (!qCrnMode || qCrnMode.value !== "percent")) {
      if (QCRN_DEFAULT_BY_UNIT[unit]) qCrnRadius.value = QCRN_DEFAULT_BY_UNIT[unit];
    }
  }

  function runQuickCornersApply() {
    if (!qCrnRadius) return;
    var val = parseFloat(qCrnRadius.value);
    if (isNaN(val) || val <= 0) {
      showToast("Enter a positive corner radius (> 0).", "error");
      return;
    }
    var mode = qCrnMode ? qCrnMode.value : "concentric_in";
    var isPct = (mode === "percent");
    var payload = {
      style: "round",
      scaleMode: mode,
      unit: isPct ? "%" : qCrnDocUnit,
      useDocUnit: !isPct,
      method: "absolute",
      linked: true,
      radius: val,
      tl: val, tr: val, br: val, bl: val,
      smoothness: 60,
      target: "all",
      applyMode: "edit",
      minAngle: 1,
      maxAngle: 178
    };
    evalHost("Artis_Corners_apply", [payload], qCrnApply, function (res) {
      if (res && res.data && res.data.unit && res.data.unit !== "%") {
        syncQuickCornerUnitLabels(res.data.unit);
      }
    });
  }

  if (qCrnRadius) {
    qCrnRadius.addEventListener("input", function () { qCrnUserEdited = true; });
    qCrnRadius.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        qCrnRadius.blur();
        runQuickCornersApply();
      }
    });
  }
  if (qCrnMode) {
    qCrnMode.addEventListener("change", function () {
      if (!qCrnRadius) return;
      if (qCrnMode.value === "percent") {
        var cur = parseFloat(qCrnRadius.value);
        if (isNaN(cur) || cur <= 0 || cur > 100 || !qCrnUserEdited) qCrnRadius.value = "25";
      } else if (!qCrnUserEdited && QCRN_DEFAULT_BY_UNIT[qCrnDocUnit]) {
        qCrnRadius.value = QCRN_DEFAULT_BY_UNIT[qCrnDocUnit];
      }
    });
  }
  if (qCrnApply) qCrnApply.addEventListener("click", runQuickCornersApply);
  if (qCrnReset) qCrnReset.addEventListener("click", function () {
    evalHost("Artis_Corners_reset", [], qCrnReset);
  });
  window.addEventListener("artis:docUnit", function (e) {
    if (e && e.detail && e.detail.unit) syncQuickCornerUnitLabels(e.detail.unit);
  });

  /* Keep non-text controls from holding keyboard focus (never block text/number inputs or drag handles!) */
  document.addEventListener("mousedown", function (e) {
    cancelReturnHostFocus();
    cancelBgFocusRefresh();
    if (e.target.closest("input:not([type='checkbox']):not([type='radio']), textarea, select, [contenteditable], .group-drag-handle")) {
      return;
    }
    e.preventDefault();
  });

  document.addEventListener("mouseup", function (e) {
    if (e.target.closest("input:not([type='checkbox']):not([type='radio']), textarea, select, [contenteditable], .group-drag-handle, .artis-select-trigger, .artis-dropdown-menu")) {
      return;
    }
    scheduleReturnHostFocus(60);
  });

  document.addEventListener("focusin", function (e) {
    if (isTextEditable(e.target)) {
      cancelReturnHostFocus();
      setWinKeyInterest(true);
    }
  });

  document.addEventListener("focusout", function () {
    setTimeout(function () {
      if (!isTextEditable(document.activeElement)) {
        setWinKeyInterest(false);
        scheduleReturnHostFocus(40);
      }
    }, 0);
  });

  window.addEventListener("blur", function () {
    cancelReturnHostFocus();
  });

  document.addEventListener("change", function (e) {
    if (e.target && (e.target.tagName === "SELECT" || e.target.type === "checkbox")) {
      e.target.blur();
      scheduleReturnHostFocus(60);
    }
  });

  document.addEventListener("mouseleave", function () {
    var active = document.activeElement;
    if (active && !isTextEditable(active) && active.tagName !== "SELECT") {
      active.blur();
      scheduleReturnHostFocus(20);
    }
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Tab" && !isTextEditable(document.activeElement)) {
      e.preventDefault();
      if (document.activeElement && document.activeElement !== document.body && typeof document.activeElement.blur === "function") {
        document.activeElement.blur();
      }
      returnHostFocusNow();
      return;
    }
    if ((e.key === "Enter" || e.key === "Escape") && isTextEditable(document.activeElement)) {
      document.activeElement.blur();
      scheduleReturnHostFocus(20);
      return;
    }
    if (e.key === "Escape" && isPopupWindow && !openDropdownState && !isTextEditable(document.activeElement)) {
      closePopupWindow();
    }
  }, true);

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
    scheduleReturnHostFocus(40);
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

  function getCepRequire() {
    if (typeof cep_node !== "undefined" && typeof cep_node.require === "function") return cep_node.require;
    if (typeof require === "function") return require;
    return null;
  }

  /* ========================================================================
   * 7. DRAG-AND-DROP GROUP REORDERING (ALL TABS) & SETTINGS PERSISTENCE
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

  function savePersistedControl(el) {
    if (!el || !el.id) return;
    try {
      localStorage.setItem("artis_pref_" + el.id, el.type === "checkbox" ? String(el.checked) : String(el.value));
    } catch (e) {}
  }

  function initPersistedControls(ids) {
    ids.forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      if (!el._artisDefault) {
        el._artisDefault = {
          isCheck: (el.type === "checkbox"),
          checked: !!el.checked,
          value: el.value
        };
      }
      var key = "artis_pref_" + id;
      try {
        var saved = localStorage.getItem(key);
        if (saved !== null) {
          if (el.type === "checkbox") el.checked = (saved === "true");
          else el.value = saved;
          if (el._syncCustomTrigger) el._syncCustomTrigger();
        }
      } catch (e) {}
      if (!el._artisPersistBound) {
        el._artisPersistBound = true;
        var persistFn = function () { savePersistedControl(el); };
        el.addEventListener("change", persistFn);
        if (el.tagName === "INPUT" && el.type !== "checkbox" && el.type !== "radio") {
          el.addEventListener("input", persistFn);
        }
      }
    });
  }

  function resetPersistedControls(ids) {
    ids.forEach(function (id) {
      var el = document.getElementById(id);
      try { localStorage.removeItem("artis_pref_" + id); } catch (e) {}
      if (!el || !el._artisDefault) return;
      if (el._artisDefault.isCheck) el.checked = !!el._artisDefault.checked;
      else el.value = el._artisDefault.value;
      if (el._syncCustomTrigger) el._syncCustomTrigger();
    });
  }

  /* ========================================================================
   * 9. REUSABLE CLICK-AND-HOLD NUMERIC STEPPER (▲ / ▼)
   * ====================================================================== */
  var stepperDelayTimer = null;
  var stepperRepeatTimer = null;
  var stepperAccelTimer = null;
  var stepperActiveBtn = null;
  var stepperGlobalsBound = false;

  function stopStepperHold() {
    if (stepperDelayTimer) { clearTimeout(stepperDelayTimer); stepperDelayTimer = null; }
    if (stepperRepeatTimer) { clearInterval(stepperRepeatTimer); stepperRepeatTimer = null; }
    if (stepperAccelTimer) { clearTimeout(stepperAccelTimer); stepperAccelTimer = null; }
    if (stepperActiveBtn) { stepperActiveBtn.blur(); stepperActiveBtn = null; }
  }

  function enhanceNumericSteppers(rootEl) {
    if (!stepperGlobalsBound) {
      stepperGlobalsBound = true;
      window.addEventListener("mouseup", stopStepperHold);
      document.addEventListener("mouseup", stopStepperHold);
      window.addEventListener("blur", stopStepperHold);
    }

    var scope = rootEl || document;
    var numInputs = Array.prototype.slice.call(scope.querySelectorAll('input[type="number"]'));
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
        btn.addEventListener("mousedown", function (e) {
          if (e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          stopStepperHold();
          stepperActiveBtn = btn;
          var mult = e.shiftKey ? 10 : 1;
          stepValue(dir, mult);

          stepperDelayTimer = setTimeout(function () {
            stepperRepeatTimer = setInterval(function () {
              stepValue(dir, mult);
            }, 75);
            stepperAccelTimer = setTimeout(function () {
              if (stepperRepeatTimer) {
                clearInterval(stepperRepeatTimer);
                stepperRepeatTimer = setInterval(function () {
                  stepValue(dir, mult * 2);
                }, 40);
              }
            }, 1500);
          }, 350);
        });
        btn.addEventListener("click", function (e) {
          e.preventDefault();
          e.stopPropagation();
        });
        btn.addEventListener("mouseup", stopStepperHold);
        btn.addEventListener("mouseleave", stopStepperHold);
      }

      inp.addEventListener("keydown", function (e) {
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          stepValue(e.key === "ArrowUp" ? 1 : -1, e.shiftKey ? 10 : 1);
        }
      });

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
    evalHostBg: evalHostBg,
    showToast: showToast,
    initPersistedControls: initPersistedControls,
    savePersistedControl: savePersistedControl,
    resetPersistedControls: resetPersistedControls,
    registerTabReset: registerTabReset,
    enhanceNumericSteppers: enhanceNumericSteppers,
    openPopupTool: openPopupTool,
    fitPopupHeight: fitPopupHeight,
    isPopupWindow: isPopupWindow
  };

  /* Init */
  var resetQuickOrder = isPopupWindow ? null : initPanelDragReorder("panel-quick", "artis_quick_group_order");
  if (isPopupWindow) {
    // Re-fit popup height cleanly when expandable drawers/toggles open or close
    document.addEventListener("click", function (e) {
      if (e.target.closest("#btn-crn-link, #btn-crn-opts, [data-crn-style], .forma-advanced summary, #forma-autocenter")) {
        setTimeout(function () { fitPopupHeight(activePopupTool); }, 40);
      }
    });
  }
  var btnResetQuick = document.getElementById("btn-reset-quick-order");
  if (btnResetQuick && resetQuickOrder) {
    btnResetQuick.addEventListener("click", function () {
      resetQuickOrder();
      showToast("Toolbar order reset", "idle");
    });
  }
  initCustomDropdowns();
  enhanceNumericSteppers(document);
  disableNonTextTabStops();
  if (isWindows && cs.isInCEP()) {
    keyInterestInputMode = true; // force initial sync to []
    setWinKeyInterest(false);
  }
  try {
    if (localStorage.getItem("artis_crn_mode_v2") !== "1") {
      localStorage.setItem("artis_crn_mode_v2", "1");
      localStorage.setItem("artis_ctrl_quick-crn-mode", "concentric_in");
      localStorage.setItem("artis_crn_scale", "concentric_in");
    }
  } catch (eMig) {}
  var PREP_PERSIST_IDS = ["ab-prefix"];
  var COLOR_PERSIST_IDS = [
    "ch-c", "ch-m", "ch-y", "ch-k", "cmyk-mode", "cmyk-mix", "cmyk-scope",
    "cmyk-tgt-vectors", "cmyk-tgt-text", "cmyk-tgt-gradients", "cmyk-tgt-linked", "cmyk-tgt-embedded",
    "color-limit-count", "opt-black-cmy100", "opt-expand-effects", "opt-trace-images", "opt-ps-dither"
  ];
  initPersistedControls([
    "export-format", "export-prefix", "export-scale", "export-active-only",
    "quick-crn-mode"
  ].concat(PREP_PERSIST_IDS).concat(COLOR_PERSIST_IDS));

  registerTabReset("prep", function () {
    resetPersistedControls(PREP_PERSIST_IDS);
    showToast("Restored Prep defaults", "idle");
  });
  registerTabReset("color", function () {
    resetPersistedControls(COLOR_PERSIST_IDS);
    syncCmykMixState();
    showToast("Restored Color defaults", "idle");
  });
  if (qCrnMode && !qCrnMode.value) {
    qCrnMode.value = "concentric_in";
    if (qCrnMode._syncCustomTrigger) qCrnMode._syncCustomTrigger();
  }
  syncCmykMixState();
  if (cs.isInCEP()) {
    cs.addEventListener(CSInterface.THEME_COLOR_CHANGED_EVENT, function () {
      cs.hostEnvironment = null;
      applyTheme();
    });
    cs.addEventListener(EVT_THEME_SYNC, function () {
      applyTheme();
    });
    if (isPopupWindow) {
      cs.addEventListener(EVT_OPEN_TOOL, function (evt) {
        var data = parseEventData(evt);
        if (data.tool) switchPopupTool(data.tool);
      });
      cs.addEventListener(EVT_CLOSE_POPUP, function () {
        closePopupWindow();
      });
      popupHeartbeatTimer = setInterval(function () {
        try {
          localStorage.setItem("artis_popup_open", "1");
          localStorage.setItem("artis_popup_hb", String(Date.now()));
        } catch (e) {}
      }, 900);
      window.addEventListener("beforeunload", markPopupClosed);
      window.addEventListener("pagehide", markPopupClosed);
      window.addEventListener("focus", function () {
        if (activePopupTool !== "tabs") {
          scheduleBgUnitRefresh(180);
        }
      });
    } else {
      cs.addEventListener(EVT_POPUP_STATE, function (evt) {
        var data = parseEventData(evt);
        if (toggleCloseFallbackTimer) {
          clearTimeout(toggleCloseFallbackTimer);
          toggleCloseFallbackTimer = null;
        }
        syncLauncherHighlight(data.open ? data.tool : null);
      });
      cs.addEventListener(EVT_POPUP_READY, function () {
        if (activePopupTool) {
          dispatchCepEvent(EVT_OPEN_TOOL, { tool: activePopupTool });
        }
      });
      window.addEventListener("focus", function () { scheduleBgUnitRefresh(180); });
      cs.addEventListener("com.adobe.csxs.events.documentAfterActivate", function () { refreshDocumentUnits(true); });
      refreshDocumentUnits(true);
    }
  } else {
    if (!isPopupWindow) showToast("Preview mode (install in Illustrator to run)", "idle");
  }
  window.addEventListener("storage", function (e) {
    if (e.key === "artis_theme_mode" || e.key === "artis_theme_resolved") {
      applyTheme();
    }
    if (!isPopupWindow && e.key === "artis_popup_open" && e.newValue === "0") {
      syncLauncherHighlight(null);
    }
    if (isPopupWindow && e.key === "artis_popup_tool" && e.newValue) {
      switchPopupTool(e.newValue);
    }
  });
  applyTheme();

  if (isPopupWindow) {
    // Wait until deferred tool controllers (tabs-tools.js, etc.) have bound window hooks
    setTimeout(function () {
      var initialTool = "tabs";
      try {
        var m = String(window.location.search || "").match(/[?&]tool=([a-z0-9_-]+)/i);
        if (m && POPUP_META[m[1]]) initialTool = m[1];
        else {
          var stored = localStorage.getItem("artis_popup_tool");
          if (stored && POPUP_META[stored]) initialTool = stored;
        }
      } catch (eInit) {}
      switchPopupTool(initialTool);
      dispatchCepEvent(EVT_POPUP_READY, { ready: true });
    }, 0);
  }
})();
