(function () {
  var bridge = window.ArtisBridge;
  if (!bridge) return;

  var features = bridge.features || {};
  if (features.collectLinks === false) return;

  var evalHost = bridge.evalHost;
  var showToast = bridge.showToast;

  var btnOpen = document.getElementById("btn-collect-links");
  var progressWrap = document.getElementById("collect-links-progress-wrap");
  var progressText = document.getElementById("collect-links-progress");
  var btnCancelRun = document.getElementById("btn-collect-links-cancel");

  var modal = document.getElementById("artis-collect-modal");
  var elFolderLabel = document.getElementById("cl-folder-label");
  var elSummaryChips = document.getElementById("cl-scan-chips");
  var elSuggestions = document.getElementById("cl-suggestions");

  var chkConvertRgb = document.getElementById("cl-opt-convert-rgb");
  var chkEmbedded = document.getElementById("cl-opt-embedded");
  var chkRecover = document.getElementById("cl-opt-recover");
  var chkLocked = document.getElementById("cl-opt-locked");
  var chkAutoSave = document.getElementById("cl-opt-autosave");
  var chkAutoSaveNote = document.getElementById("cl-opt-autosave-note");
  var chkReport = document.getElementById("cl-opt-report");

  var btnModalClose = document.getElementById("cl-btn-cancel");
  var btnModalRun = document.getElementById("cl-btn-run");

  if (!btnOpen || !modal) return;

  var isRunning = false;
  var cancelRequested = false;

  function setProgressUI(active, text) {
    if (progressWrap) progressWrap.hidden = !active;
    if (progressText) progressText.textContent = text || "";
    if (btnCancelRun) btnCancelRun.disabled = !active;
  }

  function resetRun() {
    isRunning = false;
    cancelRequested = false;
    setProgressUI(false, "");
  }

  function closeModal() {
    modal.hidden = true;
    if (btnModalRun) btnModalRun.blur();
    if (btnModalClose) btnModalClose.blur();
  }

  function makeChip(text, isWarn) {
    var span = document.createElement("span");
    span.className = "preflight-chip" + (isWarn ? " has-issues" : "");
    span.textContent = text;
    return span;
  }

  function openScanDialog() {
    if (isRunning) return;
    evalHost("Artis_CollectLinks_scan", [], btnOpen, function (res) {
      var d = res && res.data;
      if (!d) return;

      if (elFolderLabel) {
        elFolderLabel.textContent = d.isSaved
          ? d.linksFolderName + "/"
          : d.linksFolderName + "/ (will ask folder)";
      }

      if (elSummaryChips) {
        elSummaryChips.innerHTML = "";
        elSummaryChips.appendChild(makeChip(d.totalLinks + " link" + (d.totalLinks === 1 ? "" : "s"), false));
        if (d.embeddedCount > 0) elSummaryChips.appendChild(makeChip(d.embeddedCount + " embedded", false));
        if (d.likelyRgbLinkedCount + d.embeddedRgbCount > 0) {
          elSummaryChips.appendChild(makeChip((d.likelyRgbLinkedCount + d.embeddedRgbCount) + "+ RGB", true));
        }
        if (d.vectorCount > 0) elSummaryChips.appendChild(makeChip(d.vectorCount + " vector", false));
        if (d.missingCount > 0) {
          elSummaryChips.appendChild(makeChip(d.missingCount + " missing" + (d.recoverableCount > 0 ? " (" + d.recoverableCount + " found)" : ""), true));
        }
        if (d.lockedHiddenCount > 0) elSummaryChips.appendChild(makeChip(d.lockedHiddenCount + " locked/hidden", false));
        if (d.alreadyInLinks > 0) elSummaryChips.appendChild(makeChip(d.alreadyInLinks + " in _Links", false));
      }

      if (elSuggestions) {
        var tips = [];
        if (d.likelyRgbLinkedCount > 0 || d.embeddedRgbCount > 0) {
          tips.push("Tip: RGB images detected — turn on Convert RGB → CMYK for print (raw originals stay safe in RGB Assets/).");
        } else if (d.rasterCheckCount > 0) {
          tips.push("Tip: TIF/PSD links will be verified for RGB mode in Photoshop only if CMYK conversion is turned on.");
        }
        if (d.isDocRgb) {
          tips.push("Document is RGB — enabling CMYK conversion will switch it to CMYK.");
        }
        if (d.missingCount > 0) {
          tips.push(d.recoverableCount > 0
            ? (d.recoverableCount + " missing link(s) matched uniquely nearby and can auto-recover.")
            : ("Missing: " + d.missingNames.join(", ") + " (not found nearby)."));
        }
        if (d.embeddedCount > 0) {
          tips.push("Tip: Collect Embedded unembeds images into _Links/ so everything stays editable & linked.");
        }
        if (d.symbolCount > 0) {
          tips.push("Note: Document has " + d.symbolCount + " symbol(s); links inside symbols aren't auto-relinked.");
        }
        if (d.templateCount > 0) {
          tips.push(d.templateCount + " item(s) on Template layer(s) will be skipped.");
        }
        elSuggestions.textContent = tips.join(" ");
        elSuggestions.hidden = tips.length === 0;
      }

      // Auto-save option only enabled for already-saved files
      if (chkAutoSave) {
        chkAutoSave.disabled = !d.isSaved;
        if (!d.isSaved) chkAutoSave.checked = false;
      }
      if (chkAutoSaveNote) {
        chkAutoSaveNote.textContent = d.isSaved
          ? "Saves the active .ai immediately after relinking."
          : "Disabled until this .ai file is saved once.";
      }

      // Smart defaults: keep Convert RGB unchecked by default so user chooses intentionally,
      // and disable "Collect Embedded" only if none exist (keeps UI crisp).
      if (chkEmbedded) {
        chkEmbedded.disabled = (d.embeddedCount === 0);
        if (d.embeddedCount === 0) chkEmbedded.checked = false;
      }
      if (chkRecover) {
        chkRecover.disabled = (d.missingCount === 0);
        chkRecover.checked = (d.missingCount > 0);
      }

      modal.hidden = false;
    }, true);
  }

  function finishRun(wasCancelled) {
    resetRun();
    evalHost("Artis_CollectLinks_finalize", [wasCancelled], btnOpen, function () {}, false, resetRun);
  }

  function startRun() {
    var opts = {
      convertRgb: chkConvertRgb ? chkConvertRgb.checked : false,
      includeEmbedded: chkEmbedded ? (chkEmbedded.checked && !chkEmbedded.disabled) : false,
      recoverMissing: chkRecover ? chkRecover.checked : true,
      includeLockedHidden: chkLocked ? chkLocked.checked : true,
      autoSave: chkAutoSave ? (chkAutoSave.checked && !chkAutoSave.disabled) : false,
      writeReport: chkReport ? chkReport.checked : true
    };
    closeModal();

    isRunning = true;
    cancelRequested = false;
    setProgressUI(true, opts.convertRgb ? "Preparing (PS)..." : "Preparing...");

    evalHost("Artis_CollectLinks_prepare", [opts], btnOpen, function (res) {
      var data = res && res.data;
      if (!data || data.cancelled || !data.total || data.total <= 0) {
        resetRun();
        return;
      }

      var total = data.total;
      var labels = data.labels || [];
      var idx = 0;

      function step() {
        if (cancelRequested) {
          finishRun(true);
          return;
        }
        if (idx >= total) {
          finishRun(false);
          return;
        }
        var label = labels[idx] || ("File " + (idx + 1));
        setProgressUI(true, (idx + 1) + "/" + total + " " + label);

        var current = idx;
        idx++;
        evalHost("Artis_CollectLinks_processOne", [current], btnOpen, function () {
          setTimeout(step, 10);
        }, true, function () {
          finishRun(true);
        });
      }

      step();
    }, false, resetRun);
  }

  btnOpen.addEventListener("click", openScanDialog);
  if (btnModalClose) btnModalClose.addEventListener("click", closeModal);
  if (btnModalRun) btnModalRun.addEventListener("click", startRun);

  modal.addEventListener("mousedown", function (e) {
    if (e.target === modal) closeModal();
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !modal.hidden) {
      e.stopPropagation();
      closeModal();
    }
  });

  if (btnCancelRun) {
    btnCancelRun.addEventListener("click", function () {
      if (!isRunning) return;
      cancelRequested = true;
      btnCancelRun.disabled = true;
      if (progressText) progressText.textContent = "Stopping...";
      showToast("Stopping after current file...", "idle");
    });
  }
})();
