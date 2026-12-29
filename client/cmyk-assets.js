(function () {
  var bridge = window.ArtisBridge;
  if (!bridge) return;

  var features = bridge.features || {};
  if (features.cmykAssets === false) return;

  var evalHost = bridge.evalHost;
  var showToast = bridge.showToast;

  var btnConvert = document.getElementById("btn-cmyk-assets");
  var progressWrap = document.getElementById("cmyk-assets-progress-wrap");
  var progressText = document.getElementById("cmyk-assets-progress");
  var btnCancel = document.getElementById("btn-cmyk-assets-cancel");

  if (!btnConvert) return;

  var isRunning = false;
  var cancelRequested = false;

  function setProgressUI(active, text) {
    if (progressWrap) progressWrap.hidden = !active;
    if (progressText) progressText.textContent = text || "";
    if (btnCancel) btnCancel.disabled = !active;
  }

  function resetRun() {
    isRunning = false;
    cancelRequested = false;
    setProgressUI(false, "");
  }

  function finishRun(wasCancelled) {
    resetRun();
    evalHost("Artis_CmykAssets_finalize", [wasCancelled], btnConvert, function () {}, false, resetRun);
  }

  function runConversion() {
    if (isRunning) return;
    isRunning = true;
    cancelRequested = false;
    setProgressUI(true, "Scanning...");

    function launchPrepare(preScanned) {
      evalHost("Artis_CmykAssets_prepare", [preScanned || {}], btnConvert, function (res) {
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
          var label = labels[idx] || ("Image " + (idx + 1));
          setProgressUI(true, (idx + 1) + "/" + total + " " + label);

          var current = idx;
          idx++;
          evalHost("Artis_CmykAssets_processOne", [current], btnConvert, function () {
            setTimeout(step, 10);
          }, true, function () {
            finishRun(true);
          });
        }

        step();
      }, false, resetRun);
    }

    var inspector = window.ArtisImageInspector;
    if (inspector && typeof inspector.inspectBatch === "function") {
      evalHost("Artis_CmykAssets_listPaths", [], btnConvert, function (listRes) {
        var paths = (listRes && listRes.data && listRes.data.paths) ? listRes.data.paths : [];
        var preScanned = inspector.inspectBatch(paths);
        launchPrepare(preScanned);
      }, true, resetRun);
    } else {
      launchPrepare({});
    }
  }

  btnConvert.addEventListener("click", runConversion);

  if (btnCancel) {
    btnCancel.addEventListener("click", function () {
      if (!isRunning) return;
      cancelRequested = true;
      btnCancel.disabled = true;
      if (progressText) progressText.textContent = "Stopping...";
      showToast("Stopping after current image...", "idle");
    });
  }
})();
