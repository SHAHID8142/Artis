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

  if (!btnOpen) return;

  var isRunning = false;
  var cancelRequested = false;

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

  function finishRun(wasCancelled) {
    resetRun();
    evalHost("Artis_CollectLinks_finalize", [wasCancelled], btnOpen, function () {}, false, resetRun);
  }

  function startCollection(opts, preScanned) {
    var payload = {
      convertRgb: !!opts.convertRgb,
      includeEmbedded: !!opts.includeEmbedded,
      recoverMissing: opts.recoverMissing !== false,
      includeLockedHidden: opts.includeLockedHidden !== false,
      autoSave: !!opts.autoSave,
      writeReport: opts.writeReport !== false,
      preScanned: preScanned || {}
    };
    savePrefs(payload);

    isRunning = true;
    cancelRequested = false;
    setProgressUI(true, payload.convertRgb ? "Preparing..." : "Collecting...");

    evalHost("Artis_CollectLinks_prepare", [payload], btnOpen, function (res) {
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

  function openNativeCollectDialog() {
    if (isRunning) return;
    evalHost("Artis_CollectLinks_scan", [], btnOpen, function (res) {
      var d = res && res.data;
      if (!d) return;

      // Instant Node.js binary header inspection (< 0.5 ms/file) for exact RGB / CMYK / Multi-page PDF counts
      var inspector = window.ArtisImageInspector;
      var preScanned = (inspector && typeof inspector.inspectBatch === "function" && d.linkedPaths)
        ? inspector.inspectBatch(d.linkedPaths)
        : {};

      var exactRgbLinked = 0;
      var exactCmykLinked = 0;
      var exactGrayLinked = 0;
      var exactUnknownLinked = 0;
      var multiPagePdfs = 0;

      if (d.linkedPaths && d.linkedPaths.length && inspector) {
        for (var p = 0; p < d.linkedPaths.length; p++) {
          var info = preScanned[inspector.normalizeKey(d.linkedPaths[p])];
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

      var parts = [d.totalLinks + " link" + (d.totalLinks === 1 ? "" : "s")];
      if (d.embeddedCount > 0) parts.push(d.embeddedCount + " embedded");
      if (totalRgb > 0) parts.push(totalRgb + " RGB");
      if (totalCmyk > 0) parts.push(totalCmyk + " CMYK");
      if (exactGrayLinked > 0) parts.push(exactGrayLinked + " Gray/Other");
      if (d.vectorCount > 0) parts.push(d.vectorCount + " vector" + (multiPagePdfs > 0 ? " (" + multiPagePdfs + " multi-pg PDF)" : ""));
      if (d.missingCount > 0) parts.push(d.missingCount + " missing" + (d.recoverableCount > 0 ? " (" + d.recoverableCount + " found)" : ""));
      if (d.lockedHiddenCount > 0) parts.push(d.lockedHiddenCount + " locked/hidden");
      if (d.alreadyInLinks > 0) parts.push(d.alreadyInLinks + " in _Links");

      var tips = [];
      if (totalRgb > 0) {
        tips.push("Tip: " + totalRgb + " RGB image(s) detected — enable RGB → CMYK for print (raw RGB stays in RGB Assets/, already-CMYK skips Photoshop).");
      } else if (exactUnknownLinked > 0) {
        tips.push("Tip: " + exactUnknownLinked + " raster link(s) will be verified in Photoshop if RGB → CMYK is enabled.");
      } else if (totalCmyk > 0) {
        tips.push("All raster images are already CMYK — no Photoshop conversion needed.");
      }
      if (d.isDocRgb) tips.push("Document is RGB (CMYK conversion switches it to CMYK).");
      if (d.missingCount > 0 && d.recoverableCount === 0 && d.missingNames && d.missingNames.length) {
        tips.push("Missing (not found nearby): " + d.missingNames.join(", "));
      }
      if (multiPagePdfs > 0) tips.push("Note: Verify placed page numbers for " + multiPagePdfs + " multi-page PDF(s).");
      if (d.symbolCount > 0) tips.push("Note: " + d.symbolCount + " symbol(s) present (internal symbol links aren't auto-relinked).");

      var dialogSummary = {
        linksFolderName: d.linksFolderName,
        isSaved: d.isSaved,
        embeddedCount: d.embeddedCount,
        missingCount: d.missingCount,
        recoverableCount: d.recoverableCount,
        summaryText: parts.join("  •  "),
        tipsText: tips.join("\n")
      };

      evalHost("Artis_CollectLinks_showNativeDialog", [dialogSummary, loadPrefs()], btnOpen, function (dlgRes) {
        if (!dlgRes || !dlgRes.data || !dlgRes.data.confirmed) return;
        startCollection(dlgRes.data.opts || {}, preScanned);
      }, true);
    }, true);
  }

  btnOpen.addEventListener("click", openNativeCollectDialog);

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
