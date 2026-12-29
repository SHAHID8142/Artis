(function () {
  var bridge = window.ArtisBridge;
  if (!bridge) return;

  var features = bridge.features || {};
  if (features.collectLinks === false) return;

  var evalHost = bridge.evalHost;
  var showToast = bridge.showToast;
  var PREFS_KEY = "artis_collect_links_prefs";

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
  var lastPreScanned = {};

  function loadPrefs() {
    try {
      var raw = localStorage.getItem(PREFS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  }

  function savePrefs(opts) {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        convertRgb: !!opts.convertRgb,
        includeEmbedded: !!opts.includeEmbedded,
        recoverMissing: !!opts.recoverMissing,
        includeLockedHidden: !!opts.includeLockedHidden,
        autoSave: !!opts.autoSave,
        writeReport: !!opts.writeReport
      }));
    } catch (e) {}
  }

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

      // Instant Node.js binary header inspection (< 0.5 ms/file) for exact RGB / CMYK / Multi-page PDF counts
      var inspector = window.ArtisImageInspector;
      lastPreScanned = (inspector && typeof inspector.inspectBatch === "function" && d.linkedPaths)
        ? inspector.inspectBatch(d.linkedPaths)
        : {};

      var exactRgbLinked = 0;
      var exactCmykLinked = 0;
      var exactGrayLinked = 0;
      var exactUnknownLinked = 0;
      var multiPagePdfs = 0;

      if (d.linkedPaths && d.linkedPaths.length && inspector) {
        for (var p = 0; p < d.linkedPaths.length; p++) {
          var info = lastPreScanned[inspector.normalizeKey(d.linkedPaths[p])];
          if (!info) continue;
          if (info.colorSpace === "rgb" || info.colorSpace === "indexed") exactRgbLinked++;
          else if (info.colorSpace === "cmyk") exactCmykLinked++;
          else if (info.colorSpace === "grayscale" || info.colorSpace === "lab" || info.colorSpace === "other") exactGrayLinked++;
          else if (info.colorSpace === "unknown") exactUnknownLinked++;
          if (info.pdfPages > 1) multiPagePdfs++;
        }
      } else {
        exactRgbLinked = d.likelyRgbLinkedCount || 0;
        exactUnknownLinked = d.rasterCheckCount || 0;
      }

      var totalRgb = exactRgbLinked + (d.embeddedRgbCount || 0);
      var totalCmyk = exactCmykLinked + (d.embeddedCmykCount || 0);

      if (elFolderLabel) {
        elFolderLabel.textContent = d.isSaved
          ? d.linksFolderName + "/"
          : d.linksFolderName + "/ (will ask folder)";
      }

      if (elSummaryChips) {
        elSummaryChips.innerHTML = "";
        elSummaryChips.appendChild(makeChip(d.totalLinks + " link" + (d.totalLinks === 1 ? "" : "s"), false));
        if (d.embeddedCount > 0) elSummaryChips.appendChild(makeChip(d.embeddedCount + " embedded", false));
        if (totalRgb > 0) elSummaryChips.appendChild(makeChip(totalRgb + " RGB", true));
        if (totalCmyk > 0) elSummaryChips.appendChild(makeChip(totalCmyk + " CMYK", false));
        if (exactGrayLinked > 0) elSummaryChips.appendChild(makeChip(exactGrayLinked + " Gray/Other", false));
        if (d.vectorCount > 0) {
          elSummaryChips.appendChild(makeChip(d.vectorCount + " vector" + (multiPagePdfs > 0 ? " (" + multiPagePdfs + " multi-pg PDF)" : ""), multiPagePdfs > 0));
        }
        if (d.missingCount > 0) {
          elSummaryChips.appendChild(makeChip(d.missingCount + " missing" + (d.recoverableCount > 0 ? " (" + d.recoverableCount + " found)" : ""), true));
        }
        if (d.lockedHiddenCount > 0) elSummaryChips.appendChild(makeChip(d.lockedHiddenCount + " locked/hidden", false));
        if (d.alreadyInLinks > 0) elSummaryChips.appendChild(makeChip(d.alreadyInLinks + " in _Links", false));
      }

      if (elSuggestions) {
        var tips = [];
        if (totalRgb > 0) {
          tips.push("Tip: " + totalRgb + " RGB image(s) found — enable Convert RGB → CMYK for print (raw originals stay safe in RGB Assets/, already-CMYK files skip Photoshop instantly).");
        } else if (exactUnknownLinked > 0) {
          tips.push("Tip: " + exactUnknownLinked + " raster link(s) will be verified in Photoshop if CMYK conversion is enabled.");
        } else if (totalCmyk > 0) {
          tips.push("All raster images are already CMYK — no Photoshop conversion needed.");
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
        if (multiPagePdfs > 0) {
          tips.push("Note: " + multiPagePdfs + " multi-page PDF(s) detected — verify placed page numbers after relink.");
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

      // Restore user's remembered preferences while guarding contextual states
      var prefs = loadPrefs();
      if (chkConvertRgb) chkConvertRgb.checked = (prefs.convertRgb === true);
      if (chkLocked) chkLocked.checked = (prefs.includeLockedHidden !== false);
      if (chkReport) chkReport.checked = (prefs.writeReport !== false);

      if (chkEmbedded) {
        chkEmbedded.disabled = (d.embeddedCount === 0);
        chkEmbedded.checked = (d.embeddedCount > 0) && (prefs.includeEmbedded === true);
      }
      if (chkRecover) {
        chkRecover.disabled = (d.missingCount === 0);
        chkRecover.checked = (d.missingCount > 0) && (prefs.recoverMissing !== false);
      }
      if (chkAutoSave) {
        chkAutoSave.disabled = !d.isSaved;
        chkAutoSave.checked = d.isSaved && (prefs.autoSave === true);
      }
      if (chkAutoSaveNote) {
        chkAutoSaveNote.textContent = d.isSaved
          ? "Saves the active .ai immediately after relinking."
          : "Disabled until this .ai file is saved once.";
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
      writeReport: chkReport ? chkReport.checked : true,
      preScanned: lastPreScanned
    };
    savePrefs(opts);
    closeModal();

    isRunning = true;
    cancelRequested = false;
    setProgressUI(true, opts.convertRgb ? "Preparing..." : "Collecting...");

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
    if (modal.hidden) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
    } else if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      startRun();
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
