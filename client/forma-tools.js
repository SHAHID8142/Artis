/* ============================================================================
 * ARTIS FORMA SETTING — BOOK CTP MAKER CONTROLLER
 * Clean 2-Step (+ 1-Click All-in-One) Offset Book CTP Workflow:
 *   Step 1: Create individual page artboards (2x2 8p / 2x4 16p / 1x2 4p) +
 *           Page Numbers guide layer + Printing & Color Marks ([Registration])
 *   Step 2: Place PDF or Active .ai pages onto the Setup template, auto-remove
 *           Page Numbers, optional Embed & 1-Color Grayscale, update Forma X-A/B
 *           labels + Press Info, and save per-Forma .ai / .pdf files.
 * ========================================================================== */
(function () {
  var bridge = window.ArtisBridge;
  var MathEngine = window.ArtisFormaMath;
  var FileInspector = window.ArtisFormaFileInspector;
  var Preview = window.ArtisFormaPreview;
  if (!bridge || !MathEngine || !Preview) return;

  var features = bridge.features || {};
  if (features.formaImposition === false) return;

  var evalHost = bridge.evalHost;
  var showToast = bridge.showToast;

  var panel = document.getElementById("panel-forma");
  if (!panel) return;

  /* ========================================================================
   * 1. STATE & DOM REFERENCES
   * ====================================================================== */
  var currentLayout = "2x4";     // "2x2" | "2x4" | "1x2"
  var currentDirection = "ltr";  // "ltr" | "rtl"
  var currentSourceType = "pdf"; // "pdf" | "ai"
  var currentColorMode = "cmyk"; // "auto" | "cmyk" | "k1" | "custom"
  var currentUnit = "in";
  var userPickedUnit = false;
  var currentPlan = null;
  var previewFormaNum = 1;
  var cancelRequested = false;
  var debounceTimer = null;
  var activeTemplateDocName = "";

  var sourceInfo = {
    docName: "",
    pdfPath: "",
    pageCount: 16,
    detectedPlates: null,
    isSetupDoc: false
  };

  var layoutBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-ctp-layout]"));
  var dirBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-ctp-dir]"));
  var srcBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-ctp-src]"));
  var colorBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-ctp-color]"));

  var elPdfFile = document.getElementById("forma-pdf-file");
  var elBtnInspect = document.getElementById("btn-forma-inspect");
  var elSrcBadge = document.getElementById("forma-src-badge");

  var elTrimW = document.getElementById("forma-trim-w");
  var elTrimH = document.getElementById("forma-trim-h");
  var elUnit = document.getElementById("forma-unit");
  var elPageCount = document.getElementById("forma-page-count");
  var elStartPage = document.getElementById("forma-start-page");
  var elEndPage = document.getElementById("forma-end-page");
  var elJobName = document.getElementById("forma-job-name");

  var elGapSpine = document.getElementById("forma-gap-spine");
  var elGapMid = document.getElementById("forma-gap-mid");
  var elGapRow = document.getElementById("forma-gap-row");
  var elGapSheet = document.getElementById("forma-gap-sheet");

  var elColorPos = document.getElementById("forma-color-pos");
  var elMarksInk = document.getElementById("forma-marks-ink");
  var elCustomInks = document.getElementById("forma-custom-inks");
  var elInkC = document.getElementById("forma-ink-c");
  var elInkM = document.getElementById("forma-ink-m");
  var elInkY = document.getElementById("forma-ink-y");
  var elInkK = document.getElementById("forma-ink-k");

  var elMkCenter = document.getElementById("forma-mk-center");
  var elMkBotMid = document.getElementById("forma-mk-botmid");
  var elMkLabel = document.getElementById("forma-mk-label");
  var elMkColor = document.getElementById("forma-mk-color");
  var elMkTopSide = document.getElementById("forma-mk-topside");
  var elMkOuter = document.getElementById("forma-mk-outer");
  var elPressNotes = document.getElementById("forma-press-notes");

  var elPreviewIndex = document.getElementById("forma-preview-index");
  var elSummary = document.getElementById("forma-summary");
  var elPreviewBox = document.getElementById("forma-preview-box");

  var elSaveFolder = document.getElementById("forma-save-folder");
  var elBtnBrowse = document.getElementById("btn-forma-browse");
  var elSaveFormat = document.getElementById("forma-save-format");
  var elEmbedPdf = document.getElementById("forma-embed-pdf");
  var elRemoveGuides = document.getElementById("forma-remove-guides");

  var elBtnStep1 = document.getElementById("btn-forma-step1");
  var elBtnStep2 = document.getElementById("btn-forma-step2");
  var elBtnAll = document.getElementById("btn-forma-all");
  var elBtnCancel = document.getElementById("btn-forma-cancel");
  var elProgress = document.getElementById("forma-progress");

  var DIM_INPUTS = [elTrimW, elTrimH, elGapSpine, elGapMid, elGapRow, elGapSheet];

  /* ========================================================================
   * 2. HELPERS (NODE, UNITS, FOLDER OPEN)
   * ====================================================================== */
  function getNodeRequire() {
    if (typeof cep_node !== "undefined" && typeof cep_node.require === "function") return cep_node.require;
    if (typeof require === "function") return require;
    return null;
  }

  function openFolderInOS(folderPath) {
    if (!folderPath) return;
    var nr = getNodeRequire();
    if (!nr) return;
    try {
      var cp = nr("child_process");
      var isMac = /mac/i.test(navigator.platform || "");
      if (isMac) cp.execFile("open", [folderPath]);
      else cp.execFile("explorer", [folderPath]);
    } catch (e) {}
  }

  function toMm(val, unit) {
    var n = parseFloat(val);
    if (isNaN(n)) return 0;
    return (unit === "in") ? (n * 25.4) : n;
  }

  function fromMm(mm, unit) {
    var v = (unit === "in") ? (mm / 25.4) : mm;
    return Math.round(v * 1000) / 1000;
  }

  function switchUnit(newUnit) {
    if (!newUnit || newUnit === currentUnit) return;
    DIM_INPUTS.forEach(function (inp) {
      if (!inp || inp.value === "") return;
      var mm = toMm(inp.value, currentUnit);
      inp.value = String(fromMm(mm, newUnit));
    });
    currentUnit = newUnit;
    updatePreview();
  }

  function fitHeight() {
    if (typeof bridge.fitPopupHeight === "function") {
      setTimeout(function () { bridge.fitPopupHeight("forma"); }, 40);
    }
  }

  /* ========================================================================
   * 3. SEGMENTED MODE SETTERS
   * ====================================================================== */
  function setLayout(key) {
    currentLayout = (key === "2x2" || key === "1x2") ? key : "2x4";
    layoutBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-ctp-layout") === currentLayout ? "true" : "false");
    });
    updatePreview();
  }

  function setDirection(dir) {
    currentDirection = (dir === "rtl") ? "rtl" : "ltr";
    dirBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-ctp-dir") === currentDirection ? "true" : "false");
    });
    updatePreview();
  }

  function setSourceType(type, triggerPick) {
    currentSourceType = (type === "ai") ? "ai" : "pdf";
    srcBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-ctp-src") === currentSourceType ? "true" : "false");
    });
    if (elBtnInspect) elBtnInspect.textContent = (currentSourceType === "pdf") ? "Pick PDF" : "Read Doc";
    if (triggerPick && currentSourceType === "pdf" && !sourceInfo.pdfPath && elPdfFile) {
      elPdfFile.click();
    } else if (triggerPick && currentSourceType === "ai") {
      inspectActiveAi(false);
    }
  }

  function setColorMode(mode, skipFit) {
    if (["auto", "cmyk", "k1", "custom"].indexOf(mode) < 0) mode = "cmyk";
    currentColorMode = mode;
    colorBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-ctp-color") === mode ? "true" : "false");
    });
    if (elCustomInks) elCustomInks.hidden = (mode !== "custom");
    if (mode === "k1" && elEmbedPdf) elEmbedPdf.checked = true;
    updatePreview();
    if (!skipFit) fitHeight();
  }

  /* ========================================================================
   * 4. CONFIG & LIVE PREVIEW
   * ====================================================================== */
  function getColorOpts() {
    return {
      mode: currentColorMode,
      channels: {
        c: !!(elInkC && elInkC.checked),
        m: !!(elInkM && elInkM.checked),
        y: !!(elInkY && elInkY.checked),
        k: !!(elInkK && elInkK.checked)
      }
    };
  }

  function getMarkOpts() {
    return {
      enabled: true,
      centerPlus: elMkCenter ? elMkCenter.checked : true,
      bottomMid: elMkBotMid ? elMkBotMid.checked : true,
      formaLabel: elMkLabel ? elMkLabel.checked : true,
      colorBoxes: elMkColor ? elMkColor.checked : true,
      topSideMid: elMkTopSide ? elMkTopSide.checked : false,
      outerCuts: elMkOuter ? elMkOuter.checked : false,
      colorPos: elColorPos ? elColorPos.value : "bottom_left",
      marksInk: elMarksInk ? elMarksInk.value : "auto",
      pressInfo: elPressNotes ? elPressNotes.value : "",
      jobName: (elJobName && elJobName.value.trim()) ? elJobName.value.trim() : ""
    };
  }

  function buildPlan() {
    var totalPgs = Math.max(1, parseInt(elPageCount ? elPageCount.value : "16", 10) || 16);
    var sp = Math.max(1, parseInt(elStartPage ? elStartPage.value : "1", 10) || 1);
    var ep = Math.max(sp, parseInt(elEndPage ? elEndPage.value : String(totalPgs), 10) || totalPgs);
    if (ep > totalPgs) ep = totalPgs;

    return MathEngine.buildBookCtpPlan({
      layout: currentLayout,
      direction: currentDirection,
      trimWMm: Math.max(10, toMm(elTrimW ? elTrimW.value : "5.5", currentUnit)),
      trimHMm: Math.max(10, toMm(elTrimH ? elTrimH.value : "8.5", currentUnit)),
      spineGapMm: Math.max(0, toMm(elGapSpine ? elGapSpine.value : "0", currentUnit)),
      midGapHMm: Math.max(0, toMm(elGapMid ? elGapMid.value : "0", currentUnit)),
      rowGapVMm: Math.max(0, toMm(elGapRow ? elGapRow.value : "0", currentUnit)),
      sheetGapMm: Math.max(5, toMm(elGapSheet ? elGapSheet.value : "1.32", currentUnit)),
      totalSourcePages: totalPgs,
      startPage: sp,
      endPage: ep
    });
  }

  function scheduleUpdate() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(updatePreview, 80);
  }

  function updatePreview() {
    currentPlan = buildPlan();

    if (elPreviewIndex) {
      var prev = parseInt(elPreviewIndex.value, 10) || 1;
      elPreviewIndex.innerHTML = "";
      for (var f = 1; f <= currentPlan.totalFormas; f++) {
        var fStart = currentPlan.startPage + (f - 1) * currentPlan.pagesPerForma;
        var fEnd = Math.min(currentPlan.endPage, fStart + currentPlan.pagesPerForma - 1);
        var opt = document.createElement("option");
        opt.value = String(f);
        opt.textContent = "Forma " + f + "/" + currentPlan.totalFormas + " (Pgs " + fStart + "-" + fEnd + ")";
        elPreviewIndex.appendChild(opt);
      }
      previewFormaNum = (prev >= 1 && prev <= currentPlan.totalFormas) ? prev : 1;
      elPreviewIndex.value = String(previewFormaNum);
      if (elPreviewIndex._syncCustomTrigger) elPreviewIndex._syncCustomTrigger();
    }

    if (elSummary) {
      var colTag = (currentColorMode === "k1") ? "1C Gray" : (currentColorMode === "auto" ? "Auto" : (currentColorMode === "custom" ? "Custom" : "CMYK"));
      var blk = currentPlan.blanksOnLastForma > 0 ? (" · +" + currentPlan.blanksOnLastForma + " blk") : "";
      elSummary.textContent = currentPlan.totalFormas + " Forma" + (currentPlan.totalFormas === 1 ? "" : "s") +
        " · " + currentPlan.activePageCount + "p · " + currentPlan.layout + " · " + colTag + blk;
    }

    if (elPreviewBox) {
      Preview.renderBookCtpSvg(elPreviewBox, currentPlan, {
        formaNum: previewFormaNum,
        marks: getMarkOpts(),
        colorOpts: getColorOpts(),
        detectedPlates: sourceInfo.detectedPlates
      });
    }
  }

  /* ========================================================================
   * 5. SOURCE INSPECTION (FAST STREAMING PDF / EPS + ACTIVE .AI)
   * ====================================================================== */
  function suggestOutputFolder(filePath, jobName) {
    if (!filePath || (elSaveFolder && elSaveFolder.value.trim())) return;
    var nr = getNodeRequire();
    if (!nr) return;
    try {
      var pathMod = nr("path");
      var dir = pathMod.dirname(filePath);
      var clean = String(jobName || "Book").replace(/[^a-zA-Z0-9_\-]/g, "_") || "Book";
      if (elSaveFolder) elSaveFolder.value = pathMod.join(dir, clean + "_Formas");
    } catch (e) {}
  }

  function inspectActiveAi(silent) {
    evalHost("Artis_Forma_inspectSource", [], silent ? null : elBtnInspect, function (res) {
      if (!res || !res.data) return;
      var d = res.data;
      sourceInfo.isSetupDoc = !!d.isSetupDoc;
      if (d.isSetupDoc) {
        activeTemplateDocName = d.docName;
        if (!silent && elSrcBadge) {
          elSrcBadge.textContent = "Template ready: " + d.docName + " (" + d.pageCount + " artboards)";
        }
        return;
      }

      sourceInfo.docName = d.docName || "ActiveDoc";
      sourceInfo.pageCount = d.pageCount || 16;
      sourceInfo.detectedPlates = d.detectedPlates || null;

      if (d.docUnit && !userPickedUnit) {
        var mapped = (d.docUnit === "in") ? "in" : "mm";
        if (mapped !== currentUnit) {
          switchUnit(mapped);
          if (elUnit) {
            elUnit.value = mapped;
            if (elUnit._syncCustomTrigger) elUnit._syncCustomTrigger();
          }
        }
      }
      if (elTrimW) elTrimW.value = String(fromMm(d.trimWMm, currentUnit));
      if (elTrimH) elTrimH.value = String(fromMm(d.trimHMm, currentUnit));
      if (elPageCount) elPageCount.value = String(d.pageCount);
      if (elStartPage) elStartPage.value = "1";
      if (elEndPage) elEndPage.value = String(d.pageCount);
      var cleanJob = d.docName.replace(/\.[^.]+$/, "");
      if (elJobName && !elJobName.value.trim()) elJobName.value = cleanJob;

      if (elSrcBadge) {
        elSrcBadge.textContent = d.docName + " · " + d.pageCount + "p · " +
          fromMm(d.trimWMm, currentUnit) + "×" + fromMm(d.trimHMm, currentUnit) + " " + currentUnit;
      }
      updatePreview();
    }, !!silent);
  }

  function handlePickedFile(file) {
    if (!file) return;
    var fPath = file.path || file.name;
    var nr = getNodeRequire();
    var info = null;
    if (nr && FileInspector) {
      try {
        info = FileInspector.inspectExternalFile(nr("fs"), nr("zlib"), fPath);
      } catch (e) {}
    }

    if (info && info.format === "eps") {
      showToast("EPS files are single-canvas — open it in Illustrator (Active .ai) or pick the multi-page PDF.", "warn");
      if (elSrcBadge) elSrcBadge.textContent = file.name + " (EPS · 1 canvas — use PDF)";
      return;
    }

    sourceInfo.pdfPath = fPath;
    sourceInfo.docName = file.name;
    var cleanJob = file.name.replace(/\.[^.]+$/, "");
    if (elJobName) elJobName.value = cleanJob;

    if (info && info.pageCount > 0) {
      sourceInfo.pageCount = info.pageCount || 16;
      if (elPageCount) elPageCount.value = String(info.pageCount);
      if (elStartPage) elStartPage.value = "1";
      if (elEndPage) elEndPage.value = String(info.pageCount);
      if (elTrimW) elTrimW.value = String(fromMm(info.trimWMm, currentUnit));
      if (elTrimH) elTrimH.value = String(fromMm(info.trimHMm, currentUnit));

      var wDisp = fromMm(info.trimWMm, currentUnit);
      var hDisp = fromMm(info.trimHMm, currentUnit);
      if (elSrcBadge) {
        elSrcBadge.textContent = file.name + " · " + info.pageCount + "p · " + wDisp + "×" + hDisp + " " + currentUnit;
      }
      showToast("Loaded " + file.name + " (" + info.pageCount + " pages · " + wDisp + "×" + hDisp + " " + currentUnit + ")", "ok");
    } else {
      if (elSrcBadge) elSrcBadge.textContent = file.name + " (set W, H & Pages manually)";
      showToast("Selected " + file.name, "ok");
    }

    suggestOutputFolder(fPath, cleanJob);
    updatePreview();
  }

  /* ========================================================================
   * 6. STEP 1 (SETUP), STEP 2 (PLACE & SAVE) & ALL-IN-ONE RUNNERS
   * ====================================================================== */
  function runStep1(callback) {
    currentPlan = buildPlan();
    var payload = {
      plan: currentPlan,
      marks: getMarkOpts(),
      colorOpts: getColorOpts()
    };
    if (elProgress) elProgress.textContent = "Creating " + currentPlan.pagesPerForma + " artboards + marks…";
    evalHost("Artis_Forma_setupBookCtp", [payload], elBtnStep1, function (res) {
      if (!res || !res.ok) {
        if (elProgress) elProgress.textContent = "";
        if (callback) callback(false, res);
        return;
      }
      activeTemplateDocName = (res.data && res.data.docName) ? res.data.docName : "";
      if (elProgress) elProgress.textContent = "Step 1 ready (" + activeTemplateDocName + ")";
      if (callback) callback(true, res);
    }, !!callback);
  }

  function ensureSaveFolderThen(cb) {
    var fmt = elSaveFormat ? elSaveFormat.value : "ai";
    if (fmt === "open") { cb(""); return; }
    var existing = elSaveFolder ? elSaveFolder.value.trim() : "";
    if (existing) { cb(existing); return; }
    evalHost("Artis_Forma_pickFolder", [], elBtnBrowse, function (res) {
      if (!res || !res.ok || !res.data || res.data.cancelled || !res.data.path) {
        showToast("Select a save folder to export Forma files.", "warn");
        return;
      }
      if (elSaveFolder) elSaveFolder.value = res.data.path;
      cb(res.data.path);
    }, true);
  }

  function runStep2(explicitTemplateName) {
    currentPlan = buildPlan();
    if (currentSourceType === "pdf" && !sourceInfo.pdfPath) {
      showToast("Pick a PDF file first.", "error");
      if (elPdfFile) elPdfFile.click();
      return;
    }
    if (currentSourceType === "ai" && !sourceInfo.docName) {
      showToast("Click 'Read Doc' on your source .ai file before creating Step 1.", "error");
      return;
    }

    ensureSaveFolderThen(function (saveFolder) {
      var saveFormat = elSaveFormat ? elSaveFormat.value : "ai";
      var jobName = (elJobName && elJobName.value.trim()) ? elJobName.value.trim() : "Forma";
      var prepOpts = {
        templateDocName: explicitTemplateName || activeTemplateDocName || "",
        sourceType: currentSourceType,
        sourceDocName: sourceInfo.docName,
        pdfPath: sourceInfo.pdfPath,
        saveFolder: saveFolder,
        saveFormat: saveFormat,
        jobName: jobName,
        embedPdf: elEmbedPdf ? elEmbedPdf.checked : true,
        removePageNumbers: elRemoveGuides ? elRemoveGuides.checked : true,
        colorOpts: getColorOpts(),
        marks: getMarkOpts(),
        plan: { sheetA: currentPlan.sheetA, sheetB: currentPlan.sheetB }
      };

      cancelRequested = false;
      if (elBtnCancel) elBtnCancel.disabled = false;
      if (elProgress) elProgress.textContent = "Preparing template…";

      evalHost("Artis_Forma_preparePlacement", [prepOpts], elBtnStep2, function (prepRes) {
        if (!prepRes || !prepRes.ok || !prepRes.data) {
          if (elBtnCancel) elBtnCancel.disabled = true;
          if (elProgress) elProgress.textContent = "";
          return;
        }
        var token = prepRes.data.token;
        var templateSlots = prepRes.data.pagesPerForma || currentPlan.pagesPerForma;
        var totalFormas = Math.ceil(currentPlan.activePageCount / templateSlots);

        // If "Keep Open (Preview)", place only the selected preview forma so user inspects it live
        var queue = [];
        if (saveFormat === "open") {
          queue.push(Math.min(previewFormaNum, totalFormas));
        } else {
          for (var f = 1; f <= totalFormas; f++) queue.push(f);
        }

        var qIdx = 0;
        function nextForma() {
          if (cancelRequested || qIdx >= queue.length) {
            evalHost("Artis_Forma_finishPlacement", [token, cancelRequested], null, function (finRes) {
              if (elBtnCancel) elBtnCancel.disabled = true;
              if (elProgress) elProgress.textContent = "";
              if (finRes && finRes.ok) {
                var outDir = (finRes.data && finRes.data.folder) ? finRes.data.folder : "";
                if (outDir && saveFormat !== "open" && !cancelRequested) {
                  showToast(finRes.message, "ok", {
                    action: { label: "Open Folder", onClick: function () { openFolderInOS(outDir); } }
                  });
                } else {
                  showToast(finRes.message, cancelRequested ? "warn" : "ok");
                }
              }
            }, true);
            return;
          }

          var fNum = queue[qIdx++];
          var isLast = (qIdx >= queue.length);
          if (elProgress) {
            elProgress.textContent = "Forma " + fNum + " / " + totalFormas + (currentColorMode === "k1" ? " (Gray)…" : "…");
          }

          evalHost("Artis_Forma_runSingleForma", [{
            token: token,
            formaNum: fNum,
            totalFormas: totalFormas,
            startPage: currentPlan.startPage,
            endPage: currentPlan.endPage,
            clearAfterSave: !isLast
          }], null, function (stepRes) {
            if (!stepRes || !stepRes.ok) {
              cancelRequested = true;
            }
            setTimeout(nextForma, 20);
          }, true);
        }
        nextForma();
      }, false);
    });
  }

  function runAllInOne() {
    if (currentSourceType === "pdf" && !sourceInfo.pdfPath) {
      showToast("Pick a PDF file first.", "error");
      if (elPdfFile) elPdfFile.click();
      return;
    }
    if (currentSourceType === "ai" && !sourceInfo.docName) {
      inspectActiveAi(false);
      showToast("Read your source .ai document first, then click All-in-One.", "warn");
      return;
    }
    ensureSaveFolderThen(function (saveFolder) {
      if (saveFolder && elSaveFolder) elSaveFolder.value = saveFolder;
      runStep1(function (ok, res) {
        if (!ok) {
          showToast((res && res.message) ? res.message : "Step 1 failed.", "error");
          return;
        }
        var docName = (res && res.data && res.data.docName) ? res.data.docName : activeTemplateDocName;
        runStep2(docName);
      });
    });
  }

  /* ========================================================================
   * 7. EVENT BINDING
   * ====================================================================== */
  layoutBtns.forEach(function (b) {
    b.addEventListener("click", function () { setLayout(b.getAttribute("data-ctp-layout")); });
  });
  dirBtns.forEach(function (b) {
    b.addEventListener("click", function () { setDirection(b.getAttribute("data-ctp-dir")); });
  });
  srcBtns.forEach(function (b) {
    b.addEventListener("click", function () { setSourceType(b.getAttribute("data-ctp-src"), true); });
  });
  colorBtns.forEach(function (b) {
    b.addEventListener("click", function () { setColorMode(b.getAttribute("data-ctp-color"), false); });
  });

  if (elBtnInspect) {
    elBtnInspect.addEventListener("click", function () {
      if (currentSourceType === "pdf") {
        if (elPdfFile) elPdfFile.click();
      } else {
        inspectActiveAi(false);
      }
    });
  }

  if (elPdfFile) {
    elPdfFile.addEventListener("change", function () {
      var file = elPdfFile.files && elPdfFile.files[0];
      handlePickedFile(file);
      elPdfFile.value = "";
    });
  }

  if (elUnit) {
    elUnit.addEventListener("change", function () {
      userPickedUnit = true;
      switchUnit(elUnit.value);
    });
  }

  if (elPageCount) {
    elPageCount.addEventListener("input", function () {
      var n = parseInt(elPageCount.value, 10);
      if (n > 0 && elEndPage) elEndPage.value = String(n);
      scheduleUpdate();
    });
  }

  var liveInputs = [
    elTrimW, elTrimH, elStartPage, elEndPage, elJobName,
    elGapSpine, elGapMid, elGapRow, elGapSheet, elPressNotes
  ];
  liveInputs.forEach(function (el) {
    if (!el) return;
    el.addEventListener("input", scheduleUpdate);
    el.addEventListener("change", updatePreview);
  });

  var liveChecks = [
    elColorPos, elMarksInk, elInkC, elInkM, elInkY, elInkK,
    elMkCenter, elMkBotMid, elMkLabel, elMkColor, elMkTopSide, elMkOuter
  ];
  liveChecks.forEach(function (el) {
    if (!el) return;
    el.addEventListener("change", updatePreview);
  });

  if (elPreviewIndex) {
    elPreviewIndex.addEventListener("change", function () {
      previewFormaNum = parseInt(elPreviewIndex.value, 10) || 1;
      updatePreview();
    });
  }

  if (elBtnBrowse) {
    elBtnBrowse.addEventListener("click", function () {
      evalHost("Artis_Forma_pickFolder", [], elBtnBrowse, function (res) {
        if (res && res.ok && res.data && !res.data.cancelled && res.data.path && elSaveFolder) {
          elSaveFolder.value = res.data.path;
        }
      }, true);
    });
  }

  if (elBtnStep1) elBtnStep1.addEventListener("click", function () { runStep1(null); });
  if (elBtnStep2) elBtnStep2.addEventListener("click", function () { runStep2(""); });
  if (elBtnAll) elBtnAll.addEventListener("click", runAllInOne);
  if (elBtnCancel) {
    elBtnCancel.addEventListener("click", function () {
      cancelRequested = true;
      if (elProgress) elProgress.textContent = "Cancelling after current Forma…";
    });
  }

  /* ========================================================================
   * 8. INIT & POPUP REFRESH HOOK
   * ====================================================================== */
  window.ArtisFormaRefresh = function () {
    if (currentSourceType === "ai") inspectActiveAi(true);
    updatePreview();
  };

  setLayout("2x4");
  setDirection("ltr");
  setSourceType("pdf", false);
  setColorMode("cmyk", true);
  updatePreview();
})();
