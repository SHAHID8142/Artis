(function () {
  var cs = new CSInterface();
  var statusBar = document.getElementById("status-bar");
  var statusText = document.getElementById("status-text");
  var hostBadge = document.getElementById("host-badge");
  var tabs = Array.prototype.slice.call(document.querySelectorAll('[role="tab"]'));
  var panels = Array.prototype.slice.call(document.querySelectorAll('[role="tabpanel"]'));
  var isBusy = false;

  function setStatus(message, state) {
    statusBar.setAttribute("data-state", state || "idle");
    statusText.textContent = message;
  }

  function applyHostTheme() {
    var env = cs.getHostEnvironment();
    if (!env || !env.appSkinInfo || !env.appSkinInfo.panelBackgroundColor) {
      return;
    }
    var c = env.appSkinInfo.panelBackgroundColor.color;
    if (!c) return;
    var luminance = (0.299 * c.red + 0.587 * c.green + 0.114 * c.blue) / 255;
    var theme = luminance > 0.5 ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem("wb_theme", theme);
    } catch (e) {}
  }

  function initEnvironment() {
    if (cs.isInCEP()) {
      var env = cs.getHostEnvironment();
      var ver = env && env.appVersion ? "AI " + env.appVersion.split(".")[0] : "Illustrator";
      hostBadge.textContent = ver;
      applyHostTheme();
      cs.addEventListener(CSInterface.THEME_COLOR_CHANGED_EVENT, function () {
        cs.hostEnvironment = null;
        applyHostTheme();
      });
    } else {
      hostBadge.textContent = "Preview";
      setStatus("Browser preview mode (install in Illustrator to run)", "idle");
    }
  }

  /* APG Tab switching */
  function activateTab(tab, focusTab) {
    tabs.forEach(function (t) {
      var selected = t === tab;
      t.setAttribute("aria-selected", selected ? "true" : "false");
      t.setAttribute("tabindex", selected ? "0" : "-1");
    });
    panels.forEach(function (p) {
      p.hidden = p.id !== tab.getAttribute("aria-controls");
    });
    if (focusTab) {
      tab.focus();
    }
  }

  tabs.forEach(function (tab, index) {
    tab.addEventListener("click", function () {
      activateTab(tab, false);
    });

    tab.addEventListener("keydown", function (e) {
      var nextIndex = null;
      if (e.key === "ArrowRight") {
        nextIndex = (index + 1) % tabs.length;
      } else if (e.key === "ArrowLeft") {
        nextIndex = (index - 1 + tabs.length) % tabs.length;
      } else if (e.key === "Home") {
        nextIndex = 0;
      } else if (e.key === "End") {
        nextIndex = tabs.length - 1;
      }
      if (nextIndex !== null) {
        e.preventDefault();
        activateTab(tabs[nextIndex], true);
      }
    });
  });

  /* Safe ExtendScript runner */
  function runHostAction(button, fnName, args) {
    if (isBusy) return;
    isBusy = true;
    button.setAttribute("aria-busy", "true");
    button.disabled = true;

    var serializedArgs = (args || []).map(function (a) {
      return JSON.stringify(a);
    }).join(", ");

    var call = "WB_" + fnName + "(" + serializedArgs + ")";
    cs.evalScript(call, function (rawResult) {
      isBusy = false;
      button.removeAttribute("aria-busy");
      button.disabled = false;

      if (!rawResult || rawResult === "EvalScript error.") {
        setStatus("Illustrator could not run that command. Check if a modal dialog is open.", "error");
        return;
      }

      try {
        var res = JSON.parse(rawResult);
        setStatus(res.message || (res.ok ? "Done" : "Action failed"), res.ok ? "success" : "error");
      } catch (e) {
        setStatus(String(rawResult), "idle");
      }
    });
  }

  /* Bind all [data-action] buttons */
  document.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-action]");
    if (!btn) return;

    var fnName = btn.getAttribute("data-action");
    var argSelector = btn.getAttribute("data-arg-from");
    var args = [];
    if (argSelector) {
      var input = document.querySelector(argSelector);
      if (input) {
        args.push(input.value);
      }
    }
    runHostAction(btn, fnName, args);
  });

  /* Batch export button */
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

  initEnvironment();
})();
