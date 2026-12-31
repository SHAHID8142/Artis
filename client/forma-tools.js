(function () {
  var bridge = window.ArtisBridge;
  var MathEngine = window.ArtisFormaMath;
  var Preview = window.ArtisFormaPreview;
  if (!bridge || !MathEngine || !Preview) return;

  var features = bridge.features || {};
  if (features.formaImposition === false) return;

  var evalHost = bridge.evalHost;
  var showToast = bridge.showToast;

  var presetsData = { sheets: [], ctpPlates: [], profiles: [] };
  var currentSource = {
    type: "ai",
    docName: "ActiveDocument",
    pdfPath: "",
    pageCount: 16,
    hasReaderSpreads: false,
    pdfPageMap: null
  };
  var currentPlan = null;
  var currentFormaIdx = 0;
  var currentViewMode = "front";
  var currentUnit = "mm";
  var slotOverrides = {};
  var selectedSlot = null;
  var cancelRequested = false;
  var debounceTimer = null;

  /* ========================================================================
   * 1. NODE.JS PDF INSPECTOR (TrimBox -> CropBox -> MediaBox, /Rotate, ObjStm)
   * ====================================================================== */
  function getNodeRequire() {
    if (typeof cep_node !== "undefined" && typeof cep_node.require === "function") return cep_node.require;
    if (typeof require === "function") return require;
    return null;
  }

  function parseBoxArray(str) {
    if (!str) return null;
    var nums = str.trim().split(/\s+/).map(Number);
    if (nums.length < 4 || nums.some(isNaN)) return null;
    return { wPt: Math.abs(nums[2] - nums[0]), hPt: Math.abs(nums[3] - nums[1]) };
  }

  function inspectExternalPdf(pdfPath) {
    var nr = getNodeRequire();
    if (!nr) return null;
    var fs = nr("fs");
    var zlib = nr("zlib");
    var rawBuf = fs.readFileSync(pdfPath);
    var text = rawBuf.toString("latin1");

    var extraChunks = [];
    var objStmRe = /<<([^>]*\/Type\s*\/ObjStm[^>]*)>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g;
    var m;
    while ((m = objStmRe.exec(text)) !== null) {
      if (m[1].indexOf("/FlateDecode") !== -1) {
        try {
          var startIdx = m.index + m[0].indexOf("stream") + 6;
          if (text.charAt(startIdx) === "\r") startIdx++;
          if (text.charAt(startIdx) === "\n") startIdx++;
          var endIdx = m.index + m[0].lastIndexOf("endstream");
          while (endIdx > startIdx && (text.charAt(endIdx - 1) === "\n" || text.charAt(endIdx - 1) === "\r")) endIdx--;
          extraChunks.push(zlib.inflateSync(rawBuf.slice(startIdx, endIdx)).toString("latin1"));
        } catch (eZ) {}
      }
    }
    var fullCorpus = extraChunks.length ? (text + "\n" + extraChunks.join("\n")) : text;

    var pageDictRe = /<<([^]*?\/Type\s*\/Page\b(?!s)[^]*?)>>/g;
    var pageBoxes = [];
    var pm;
    while ((pm = pageDictRe.exec(fullCorpus)) !== null) {
      var dict = pm[1];
      var trimM = dict.match(/\/TrimBox\s*\[\s*([^\]]+)\]/);
      var cropM = dict.match(/\/CropBox\s*\[\s*([^\]]+)\]/);
      var mediaM = dict.match(/\/MediaBox\s*\[\s*([^\]]+)\]/);
      var box = parseBoxArray(trimM && trimM[1]) || parseBoxArray(cropM && cropM[1]) || parseBoxArray(mediaM && mediaM[1]);
      var rotM = dict.match(/\/Rotate\s+(-?\d+)/);
      var rot = rotM ? ((parseInt(rotM[1], 10) % 360 + 360) % 360) : 0;
      if (box) {
        if (rot === 90 || rot === 270) box = { wPt: box.hPt, hPt: box.wPt };
        pageBoxes.push(box);
      }
    }

    var countMatch = fullCorpus.match(/\/Type\s*\/Pages\b[^>]*\/Count\s+(\d+)/);
    var pageCount = pageBoxes.length > 0 ? pageBoxes.length : (countMatch ? parseInt(countMatch[1], 10) : 0);
    var firstBox = pageBoxes[0] || { wPt: MathEngine.mmToPt(140), hPt: MathEngine.mmToPt(216) };
    var hasSpreads = false;
    if (pageBoxes.length >= 3) {
      var ratio = pageBoxes[1].wPt / Math.max(1, firstBox.wPt);
      if (ratio >= 1.85 && ratio <= 2.15) hasSpreads = true;
    }

    return {
      pageCount: pageCount,
      trimWMm: Math.round(MathEngine.ptToMm(firstBox.wPt) * 100) / 100,
      trimHMm: Math.round(MathEngine.ptToMm(firstBox.hPt) * 100) / 100,
      hasReaderSpreads: hasSpreads
    };
  }

  function buildPdfPageMap(totalPdfPages, splitSpreads) {
    if (!splitSpreads) return null;
    var map = {};
    var logical = 1;
    for (var p = 1; p <= totalPdfPages; p++) {
      if (p === 1 || p === totalPdfPages) {
        map[String(logical++)] = { pdfPage: p, spreadHalf: "full" };
      } else {
        map[String(logical++)] = { pdfPage: p, spreadHalf: "left" };
        map[String(logical++)] = { pdfPage: p, spreadHalf: "right" };
      }
    }
    return { map: map, totalLogicalPages: logical - 1 };
  }

  /* ========================================================================
   * 2. DOM ELEMENTS
   * ====================================================================== */
  var elSourceType = document.getElementById("forma-source-type");
  var elPdfInput = document.getElementById("forma-pdf-file");
  var elBtnInspect = document.getElementById("btn-forma-inspect");
  var elPageCount = document.getElementById("forma-page-count");
  var elPageRange = document.getElementById("forma-page-range");
  var elEmbedPdf = document.getElementById("forma-embed-pdf");

  var elUnit = document.getElementById("forma-unit");
  var elSheetPreset = document.getElementById("forma-sheet-preset");
  var elSheetW = document.getElementById("forma-sheet-w");
  var elSheetH = document.getElementById("forma-sheet-h");
  var elBtnSwapWH = document.getElementById("btn-forma-swap-wh");
  var elTrimW = document.getElementById("forma-trim-w");
  var elTrimH = document.getElementById("forma-trim-h");
  var elPageScale = document.getElementById("forma-page-scale");

  var elBleed = document.getElementById("forma-bleed");
  var elColGap = document.getElementById("forma-col-gap");
  var elRowGap = document.getElementById("forma-row-gap");
  var elSpineGutter = document.getElementById("forma-spine-gutter");
  var elGripper = document.getElementById("forma-gripper");
  var elAutoCenter = document.getElementById("forma-autocenter");
  var elManualMargins = document.getElementById("forma-manual-margins");
  var elMarginL = document.getElementById("forma-margin-l");
  var elMarginT = document.getElementById("forma-margin-t");
  var elMarginR = document.getElementById("forma-margin-r");
  var elMarginB = document.getElementById("forma-margin-b");

  var elSize = document.getElementById("forma-size");
  var elCustomRowsWrap = document.getElementById("forma-custom-rows-wrap");
  var elCustomColsWrap = document.getElementById("forma-custom-cols-wrap");
  var elCustomRows = document.getElementById("forma-custom-rows");
  var elCustomCols = document.getElementById("forma-custom-cols");
  var elBinding = document.getElementById("forma-binding");
  var elPressMode = document.getElementById("forma-press-mode");
  var elDirection = document.getElementById("forma-direction");

  var elFormaSelector = document.getElementById("forma-preview-index");
  var elViewButtons = Array.prototype.slice.call(document.querySelectorAll("[data-forma-view]"));
  var elPreviewBox = document.getElementById("forma-preview-box");
  var elSlotEditor = document.getElementById("forma-slot-editor");
  var elSlotLabel = document.getElementById("forma-slot-label");
  var elSlotPage = document.getElementById("forma-slot-page");
  var elSlotRot = document.getElementById("forma-slot-rot");
  var elBtnSlotApply = document.getElementById("btn-forma-slot-apply");
  var elBtnSlotReset = document.getElementById("btn-forma-slot-reset");

  var elChkCrop = document.getElementById("forma-mk-crop");
  var elChkFold = document.getElementById("forma-mk-fold");
  var elChkReg = document.getElementById("forma-mk-reg");
  var elChkCollation = document.getElementById("forma-mk-collation");
  var elChkBar = document.getElementById("forma-mk-bar");
  var elChkSlug = document.getElementById("forma-mk-slug");

  var elFitBadge = document.getElementById("forma-fit-badge");
  var elSummary = document.getElementById("forma-summary");
  var elBtnDummy = document.getElementById("btn-forma-dummy");
  var elBtnGenerate = document.getElementById("btn-forma-generate");
  var elBtnCancel = document.getElementById("btn-forma-cancel");
  var elProgress = document.getElementById("forma-progress");

  // Advanced drawer controls
  var elProfileSelect = document.getElementById("forma-team-profile");
  var elBtnSaveProfile = document.getElementById("btn-forma-save-profile");
  var elBtnDelProfile = document.getElementById("btn-forma-del-profile");
  var elPlatePreset = document.getElementById("forma-plate-preset");
  var elFoldVariant = document.getElementById("forma-fold-variant");
  var elRemainder = document.getElementById("forma-remainder");
  var elSplitSpreads = document.getElementById("forma-split-spreads");
  var elGrind = document.getElementById("forma-grind");
  var elGsm = document.getElementById("forma-gsm");
  var elBottling = document.getElementById("forma-bottling");

  /* ========================================================================
   * 3. UNIT CONVERSION & PRESETS
   * ====================================================================== */
  var DIM_INPUTS = [
    elSheetW, elSheetH, elTrimW, elTrimH, elBleed,
    elColGap, elRowGap, elSpineGutter, elGripper,
    elMarginL, elMarginT, elMarginR, elMarginB, elGrind
  ];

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
    if (newUnit === currentUnit) return;
    DIM_INPUTS.forEach(function (inp) {
      if (!inp || inp.value === "") return;
      var mm = toMm(inp.value, currentUnit);
      inp.value = String(fromMm(mm, newUnit));
    });
    currentUnit = newUnit;
    updatePlanAndPreview();
  }

  function loadPresets() {
    var nr = getNodeRequire();
    if (nr) {
      try {
        var fs = nr("fs");
        var path = nr("path");
        var pFile = path.join(path.dirname(decodeURIComponent(window.location.pathname)), "forma-presets.json");
        if (fs.existsSync(pFile)) presetsData = JSON.parse(fs.readFileSync(pFile, "utf8"));
      } catch (e) {}
    }
    if (!presetsData.sheets || !presetsData.sheets.length) {
      presetsData.sheets = [
        { id: "double_demy", name: "Double Demy (23\" × 36\")", w: 23, h: 36, unit: "in" },
        { id: "sra3", name: "SRA3 (320 × 450 mm)", w: 320, h: 450, unit: "mm" }
      ];
    }

    if (elSheetPreset) {
      elSheetPreset.innerHTML = "";
      presetsData.sheets.forEach(function (s) {
        var o = document.createElement("option");
        o.value = s.id;
        o.textContent = s.name;
        elSheetPreset.appendChild(o);
      });
      if (elSheetPreset._syncCustomTrigger) elSheetPreset._syncCustomTrigger();
    }

    if (elPlatePreset && presetsData.ctpPlates) {
      elPlatePreset.innerHTML = "";
      presetsData.ctpPlates.forEach(function (p) {
        var o = document.createElement("option");
        o.value = p.id;
        o.textContent = p.name;
        elPlatePreset.appendChild(o);
      });
      if (elPlatePreset._syncCustomTrigger) elPlatePreset._syncCustomTrigger();
    }
    refreshTeamProfiles();
  }

  function getSavedTeamProfiles() {
    try {
      var raw = localStorage.getItem("artis_forma_team_profiles");
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return presetsData.profiles || [];
  }

  function refreshTeamProfiles() {
    if (!elProfileSelect) return;
    var list = getSavedTeamProfiles();
    elProfileSelect.innerHTML = "<option value=\"\">Team Presets...</option>";
    list.forEach(function (pr) {
      var o = document.createElement("option");
      o.value = pr.id;
      o.textContent = pr.name;
      elProfileSelect.appendChild(o);
    });
    if (elProfileSelect._syncCustomTrigger) elProfileSelect._syncCustomTrigger();
  }

  function applySheetPreset(id) {
    var s = null;
    for (var i = 0; i < presetsData.sheets.length; i++) {
      if (presetsData.sheets[i].id === id) { s = presetsData.sheets[i]; break; }
    }
    if (!s || id === "custom") return;
    var wMm = (s.unit === "in") ? (s.w * 25.4) : s.w;
    var hMm = (s.unit === "in") ? (s.h * 25.4) : s.h;
    var dispW = Math.max(wMm, hMm);
    var dispH = Math.min(wMm, hMm);
    if (elSheetW) elSheetW.value = String(fromMm(dispW, currentUnit));
    if (elSheetH) elSheetH.value = String(fromMm(dispH, currentUnit));
  }

  function getConfig() {
    var isCustom = (elSize && elSize.value === "custom");
    return {
      totalSourcePages: parseInt(elPageCount ? elPageCount.value : "16", 10) || 16,
      pageRange: elPageRange ? elPageRange.value : "",
      formaType: isCustom ? "custom" : "standard",
      formaSize: isCustom ? 16 : (parseInt(elSize ? elSize.value : "16", 10) || 16),
      customRows: parseInt(elCustomRows ? elCustomRows.value : "2", 10) || 2,
      customCols: parseInt(elCustomCols ? elCustomCols.value : "2", 10) || 2,
      binding: elBinding ? elBinding.value : "perfect",
      pressMode: elPressMode ? elPressMode.value : "sheetwise",
      direction: elDirection ? elDirection.value : "ltr",
      foldVariant: elFoldVariant ? elFoldVariant.value : "head_to_head",
      remainderMode: elRemainder ? elRemainder.value : "pad",
      pageScaleMode: elPageScale ? elPageScale.value : "actual",
      trimWMm: Math.max(10, toMm(elTrimW ? elTrimW.value : "140", currentUnit)),
      trimHMm: Math.max(10, toMm(elTrimH ? elTrimH.value : "216", currentUnit)),
      sheetWMm: Math.max(20, toMm(elSheetW ? elSheetW.value : "914.4", currentUnit)),
      sheetHMm: Math.max(20, toMm(elSheetH ? elSheetH.value : "584.2", currentUnit)),
      bleedMm: toMm(elBleed ? elBleed.value : "3", currentUnit),
      colGapMm: (elColGap && elColGap.value !== "") ? toMm(elColGap.value, currentUnit) : undefined,
      rowGapMm: (elRowGap && elRowGap.value !== "") ? toMm(elRowGap.value, currentUnit) : undefined,
      spineGutterMm: toMm(elSpineGutter ? elSpineGutter.value : "0", currentUnit),
      gripperMm: toMm(elGripper ? elGripper.value : "12", currentUnit),
      autoCenter: elAutoCenter ? elAutoCenter.checked : true,
      marginLeftMm: toMm(elMarginL ? elMarginL.value : "10", currentUnit),
      marginTopMm: toMm(elMarginT ? elMarginT.value : "10", currentUnit),
      marginRightMm: toMm(elMarginR ? elMarginR.value : "10", currentUnit),
      marginBottomMm: toMm(elMarginB ? elMarginB.value : "12", currentUnit),
      grindMm: toMm(elGrind ? elGrind.value : "0", currentUnit),
      gsm: parseFloat(elGsm ? elGsm.value : "80") || 80,
      bottlingDeg: parseFloat(elBottling ? elBottling.value : "0") || 0,
      slotOverrides: slotOverrides
    };
  }

  /* ========================================================================
   * 4. DEBOUNCED LIVE PLAN & INTERACTIVE SLOT EDITOR
   * ====================================================================== */
  function scheduleUpdate() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(updatePlanAndPreview, 120);
  }

  function updatePlanAndPreview() {
    var cfg = getConfig();
    currentPlan = MathEngine.computeImpositionPlan(cfg);

    if (elFormaSelector) {
      var prev = elFormaSelector.value;
      elFormaSelector.innerHTML = "";
      for (var i = 0; i < currentPlan.formas.length; i++) {
        var o = document.createElement("option");
        o.value = String(i);
        o.textContent = "Forma " + (i + 1) + " (" + currentPlan.formas[i].signatureSize + "p)";
        elFormaSelector.appendChild(o);
      }
      if (parseInt(prev, 10) < currentPlan.formas.length) elFormaSelector.value = prev;
      currentFormaIdx = parseInt(elFormaSelector.value, 10) || 0;
      if (elFormaSelector._syncCustomTrigger) elFormaSelector._syncCustomTrigger();
    }

    var fm = currentPlan.formas[currentFormaIdx];
    if (elFitBadge && fm) {
      elFitBadge.textContent = fm.fits ? "FITS" : "OVERFLOW";
      elFitBadge.setAttribute("data-fit", fm.fits ? "ok" : "err");
    }
    if (elSummary && fm) {
      var uLbl = currentUnit;
      var fw = fromMm(MathEngine.ptToMm(fm.footprintWPt), uLbl);
      var fh = fromMm(MathEngine.ptToMm(fm.footprintHPt), uLbl);
      var sw = fromMm(MathEngine.ptToMm(fm.sheetWPt), uLbl);
      var sh = fromMm(MathEngine.ptToMm(fm.sheetHPt), uLbl);
      elSummary.textContent = fw + "×" + fh + " " + uLbl + " on " + sw + "×" + sh + " " + uLbl +
        " | " + currentPlan.totalFormas + " Formas (" + currentPlan.plateSets + " Plates)" +
        (currentPlan.maxCreepMm > 0 ? (" · Creep " + currentPlan.maxCreepMm + "mm") : "");
    }

    if (elPreviewBox && fm) {
      var selKey = selectedSlot ? (selectedSlot.formaNumber + ":" + selectedSlot.side + ":" + selectedSlot.row + ":" + selectedSlot.col) : "";
      Preview.renderFormaSvg(elPreviewBox, fm, {
        viewMode: currentViewMode,
        selectedSlotKey: selKey,
        onSlotClick: function (slot) {
          selectedSlot = slot;
          if (elSlotEditor) elSlotEditor.hidden = false;
          if (elSlotLabel) elSlotLabel.textContent = "F" + slot.formaNumber + " " + slot.side.toUpperCase() + " [" + (slot.row + 1) + "," + (slot.col + 1) + "]";
          if (elSlotPage) elSlotPage.value = (slot.page === null) ? "" : String(slot.page);
          if (elSlotRot) {
            elSlotRot.value = String(slot.rotation || 0);
            if (elSlotRot._syncCustomTrigger) elSlotRot._syncCustomTrigger();
          }
          updatePlanAndPreview();
        }
      });
    }
  }

  /* ========================================================================
   * 5. CHUNKED FORMA-BY-FORMA IMPOSITION & FOLDING DUMMY PDF
   * ====================================================================== */
  function runChunkedImposition() {
    if (!currentPlan || !currentPlan.batches || !currentPlan.batches.length) return;
    cancelRequested = false;
    if (elBtnCancel) elBtnCancel.disabled = false;

    var cfg = getConfig();
    var markOpts = {
      cropMarks: elChkCrop ? elChkCrop.checked : true,
      foldLines: elChkFold ? elChkFold.checked : true,
      regTargets: elChkReg ? elChkReg.checked : true,
      collation: elChkCollation ? elChkCollation.checked : true,
      sideLay: true,
      sideLaySide: "left",
      slug: elChkSlug ? elChkSlug.checked : true,
      colorBar: elChkBar ? elChkBar.checked : true,
      jobName: currentSource.docName || "ArtisForma",
      totalFormas: currentPlan.totalFormas,
      direction: cfg.direction
    };

    var tasks = [];
    for (var b = 0; b < currentPlan.batches.length; b++) {
      var batch = currentPlan.batches[b];
      tasks.push({ type: "begin", batch: batch, batchNum: b + 1 });
      for (var a = 0; a < batch.length; a++) {
        var ab = batch[a];
        tasks.push({ type: "place", artboardIndex: a, side: ab.side, forma: currentPlan.formas[ab.formaNumber - 1] });
      }
      tasks.push({ type: "finalize" });
    }

    var idx = 0;
    var activeToken = null;
    var embedPdf = elEmbedPdf ? elEmbedPdf.checked : false;

    function abortRun(isError) {
      if (elProgress) elProgress.textContent = isError ? "Error" : "Cancelled";
      if (elBtnCancel) elBtnCancel.disabled = true;
      var tok = activeToken;
      activeToken = null;
      if (tok) {
        evalHost("Artis_Forma_cancelBatch", [tok], elBtnGenerate, function () {}, isError);
      } else if (!isError) {
        showToast("Forma imposition cancelled.", "warning");
      }
    }

    function nextStep() {
      if (cancelRequested) {
        abortRun(false);
        return;
      }
      if (idx >= tasks.length) {
        if (elProgress) elProgress.textContent = "Done";
        if (elBtnCancel) elBtnCancel.disabled = true;
        activeToken = null;
        return;
      }
      var t = tasks[idx++];
      if (t.type === "begin") {
        if (elProgress) elProgress.textContent = "Batch " + t.batchNum + "...";
        evalHost("Artis_Forma_beginBatch", [{ sourceType: currentSource.type, artboards: t.batch }], elBtnGenerate, function (res) {
          activeToken = res.data ? res.data.token : null;
          nextStep();
        }, true, function () { abortRun(true); });
      } else if (t.type === "place") {
        if (elProgress) elProgress.textContent = "Forma " + t.forma.formaNumber + "/" + currentPlan.totalFormas + " (" + t.side + ")";
        evalHost("Artis_Forma_placeFormaSide", [{
          token: activeToken,
          artboardIndex: t.artboardIndex,
          side: t.side,
          forma: t.forma,
          sourceType: currentSource.type,
          pdfPath: currentSource.pdfPath,
          pdfPageMap: currentSource.pdfPageMap,
          embedPdf: embedPdf,
          marks: markOpts
        }], elBtnGenerate, nextStep, true, function () { abortRun(true); });
      } else if (t.type === "finalize") {
        evalHost("Artis_Forma_finalizeBatch", [activeToken], elBtnGenerate, function () {
          activeToken = null;
          nextStep();
        }, idx < tasks.length, function () { abortRun(true); });
      }
    }
    nextStep();
  }

  function exportFoldingDummy() {
    if (!currentPlan) updatePlanAndPreview();
    var pdfStr = Preview.generateFoldingDummyPdf(currentPlan, { paper: "a4", formaIndex: currentFormaIdx + 1 });
    var nr = getNodeRequire();
    if (nr) {
      try {
        var fs = nr("fs");
        var path = nr("path");
        var os = nr("os");
        var outDir = currentSource.pdfPath ? path.dirname(currentSource.pdfPath) : path.join(os.homedir(), "Desktop");
        var outPath = path.join(outDir, "Artis_Folding_Dummy_F" + (currentFormaIdx + 1) + ".pdf");
        fs.writeFileSync(outPath, pdfStr, "latin1");
        showToast("Saved Folding Dummy PDF", "success", "Open", function () {
          var cp = nr("child_process");
          cp.spawn(os.platform() === "win32" ? "explorer" : "open", [outPath], { detached: true, stdio: "ignore" }).unref();
        });
        return;
      } catch (e) {}
    }
    showToast("Folding Dummy PDF generated.", "success");
  }

  /* ========================================================================
   * 6. EVENT WIRING
   * ====================================================================== */
  function init() {
    loadPresets();
    applySheetPreset("double_demy");

    if (elUnit) {
      var userPickedFormaUnit = false;
      elUnit.addEventListener("change", function () {
        userPickedFormaUnit = true;
        switchUnit(elUnit.value);
      });
      window.addEventListener("artis:docUnit", function (e) {
        var d = e && e.detail;
        if (!d || !d.unit) return;
        if (d.changed) userPickedFormaUnit = false;
        if (userPickedFormaUnit) return;
        var mapped = (d.unit === "in") ? "in" : "mm";
        if (mapped !== currentUnit) {
          switchUnit(mapped);
          elUnit.value = mapped;
          if (elUnit._syncCustomTrigger) elUnit._syncCustomTrigger();
        }
      });
    }
    if (elSheetPreset) {
      elSheetPreset.addEventListener("change", function () {
        applySheetPreset(elSheetPreset.value);
        updatePlanAndPreview();
      });
    }
    if (elBtnSwapWH) {
      elBtnSwapWH.addEventListener("click", function () {
        if (!elSheetW || !elSheetH) return;
        var tmp = elSheetW.value;
        elSheetW.value = elSheetH.value;
        elSheetH.value = tmp;
        updatePlanAndPreview();
      });
    }
    if (elAutoCenter && elManualMargins) {
      elAutoCenter.addEventListener("change", function () {
        elManualMargins.hidden = elAutoCenter.checked;
        updatePlanAndPreview();
      });
    }
    if (elSize) {
      elSize.addEventListener("change", function () {
        var isCust = (elSize.value === "custom");
        if (elCustomRowsWrap) elCustomRowsWrap.hidden = !isCust;
        if (elCustomColsWrap) elCustomColsWrap.hidden = !isCust;
        updatePlanAndPreview();
      });
    }

    // Debounced input listeners for instant typing
    [
      elPageCount, elPageRange, elSheetW, elSheetH, elTrimW, elTrimH,
      elBleed, elColGap, elRowGap, elSpineGutter, elGripper,
      elMarginL, elMarginT, elMarginR, elMarginB, elCustomRows, elCustomCols,
      elGrind, elGsm, elBottling
    ].forEach(function (el) {
      if (el) el.addEventListener("input", scheduleUpdate);
    });

    [elPageScale, elBinding, elPressMode, elDirection, elFoldVariant, elRemainder, elSplitSpreads].forEach(function (el) {
      if (el) el.addEventListener("change", updatePlanAndPreview);
    });

    if (elFormaSelector) {
      elFormaSelector.addEventListener("change", function () {
        currentFormaIdx = parseInt(elFormaSelector.value, 10) || 0;
        updatePlanAndPreview();
      });
    }

    elViewButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        currentViewMode = btn.getAttribute("data-forma-view") || "front";
        elViewButtons.forEach(function (b) {
          b.setAttribute("aria-pressed", b === btn ? "true" : "false");
        });
        updatePlanAndPreview();
      });
    });

    if (elBtnSlotApply) {
      elBtnSlotApply.addEventListener("click", function () {
        if (!selectedSlot) return;
        var key = selectedSlot.formaNumber + ":" + selectedSlot.side + ":" + selectedSlot.row + ":" + selectedSlot.col;
        var pgVal = elSlotPage && elSlotPage.value !== "" ? parseInt(elSlotPage.value, 10) : null;
        if (pgVal === 0) pgVal = null;
        var rotVal = elSlotRot ? (parseInt(elSlotRot.value, 10) || 0) : 0;
        slotOverrides[key] = { page: pgVal, rotation: rotVal };
        updatePlanAndPreview();
      });
    }

    if (elBtnSlotReset) {
      elBtnSlotReset.addEventListener("click", function () {
        slotOverrides = {};
        selectedSlot = null;
        if (elSlotEditor) elSlotEditor.hidden = true;
        updatePlanAndPreview();
        showToast("Reset all slot overrides.", "idle");
      });
    }

    if (elSourceType && elPdfInput) {
      elSourceType.addEventListener("change", function () {
        currentSource.type = elSourceType.value;
        elPdfInput.hidden = (currentSource.type !== "pdf");
        if (currentSource.type === "pdf" && !currentSource.pdfPath) elPdfInput.click();
      });
    }

    if (elPdfInput) {
      elPdfInput.addEventListener("change", function () {
        var f = elPdfInput.files && elPdfInput.files[0];
        if (!f || !f.path) return;
        currentSource.type = "pdf";
        currentSource.pdfPath = f.path;
        currentSource.docName = f.name.replace(/\.[^\.]+$/, "");
        var info = inspectExternalPdf(f.path);
        if (info) {
          currentSource.hasReaderSpreads = info.hasReaderSpreads;
          if (elTrimW) elTrimW.value = String(fromMm(info.trimWMm, currentUnit));
          if (elTrimH) elTrimH.value = String(fromMm(info.trimHMm, currentUnit));
          var split = elSplitSpreads ? elSplitSpreads.checked : false;
          if (split || info.hasReaderSpreads) {
            var mapped = buildPdfPageMap(info.pageCount, split);
            currentSource.pdfPageMap = mapped ? mapped.map : null;
            if (elPageCount) elPageCount.value = String(mapped ? mapped.totalLogicalPages : info.pageCount);
          } else {
            currentSource.pdfPageMap = null;
            if (elPageCount) elPageCount.value = String(info.pageCount);
          }
          showToast("PDF: " + info.pageCount + "p (" + info.trimWMm + "×" + info.trimHMm + " mm)", "success");
          updatePlanAndPreview();
        }
      });
    }

    if (elBtnInspect) {
      elBtnInspect.addEventListener("click", function () {
        if (currentSource.type === "pdf") {
          if (!currentSource.pdfPath && elPdfInput) { elPdfInput.click(); return; }
          var info = inspectExternalPdf(currentSource.pdfPath);
          if (info) {
            if (elTrimW) elTrimW.value = String(fromMm(info.trimWMm, currentUnit));
            if (elTrimH) elTrimH.value = String(fromMm(info.trimHMm, currentUnit));
            if (elPageCount) elPageCount.value = String(info.pageCount);
            updatePlanAndPreview();
            showToast("Re-inspected PDF (" + info.pageCount + "p).", "success");
          }
          return;
        }
        evalHost("Artis_Forma_inspectSource", [], elBtnInspect, function (res) {
          if (res.data) {
            currentSource.type = "ai";
            currentSource.docName = res.data.docName || "ActiveDoc";
            if (elPageCount) elPageCount.value = String(res.data.pageCount);
            if (elTrimW) elTrimW.value = String(fromMm(res.data.trimWMm, currentUnit));
            if (elTrimH) elTrimH.value = String(fromMm(res.data.trimHMm, currentUnit));
            updatePlanAndPreview();
          }
        });
      });
    }

    if (elEmbedPdf) {
      elEmbedPdf.addEventListener("change", function () {
        if (elEmbedPdf.checked) {
          showToast("Warning: Embedding PDFs can substitute subset Bangla/Arabic fonts. Link is safer.", "warning");
        }
      });
    }

    if (elBtnSaveProfile) {
      elBtnSaveProfile.addEventListener("click", function () {
        var name = window.prompt("Save Team Preset Name:", "Shop Preset");
        if (!name) return;
        var cfg = getConfig();
        var list = getSavedTeamProfiles();
        list.push({
          id: "custom_" + Date.now(),
          name: name,
          sheetId: elSheetPreset ? elSheetPreset.value : "custom",
          formaSize: cfg.formaSize,
          binding: cfg.binding,
          pressMode: cfg.pressMode,
          direction: cfg.direction,
          foldVariant: cfg.foldVariant,
          gripperMm: cfg.gripperMm,
          bleedMm: cfg.bleedMm,
          grindMm: cfg.grindMm,
          gsm: cfg.gsm
        });
        try { localStorage.setItem("artis_forma_team_profiles", JSON.stringify(list)); } catch (e) {}
        refreshTeamProfiles();
        showToast("Saved preset: " + name, "success");
      });
    }

    if (elProfileSelect) {
      elProfileSelect.addEventListener("change", function () {
        var id = elProfileSelect.value;
        if (!id) return;
        var list = getSavedTeamProfiles();
        for (var i = 0; i < list.length; i++) {
          if (list[i].id === id) {
            var pr = list[i];
            if (elSheetPreset && pr.sheetId) { elSheetPreset.value = pr.sheetId; applySheetPreset(pr.sheetId); }
            if (elSize) elSize.value = String(pr.formaSize);
            if (elBinding) elBinding.value = pr.binding;
            if (elPressMode) elPressMode.value = pr.pressMode;
            if (elDirection) elDirection.value = pr.direction;
            if (elFoldVariant) elFoldVariant.value = pr.foldVariant || "head_to_head";
            if (elGripper) elGripper.value = String(fromMm(pr.gripperMm, currentUnit));
            if (elBleed) elBleed.value = String(fromMm(pr.bleedMm, currentUnit));
            if (elGrind) elGrind.value = String(fromMm(pr.grindMm || 0, currentUnit));
            if (elGsm) elGsm.value = String(pr.gsm || 80);
            [elSheetPreset, elSize, elBinding, elPressMode, elDirection, elFoldVariant].forEach(function (s) {
              if (s && s._syncCustomTrigger) s._syncCustomTrigger();
            });
            updatePlanAndPreview();
            showToast("Loaded preset: " + pr.name, "idle");
            break;
          }
        }
      });
    }

    if (elBtnDelProfile) {
      elBtnDelProfile.addEventListener("click", function () {
        var id = elProfileSelect ? elProfileSelect.value : "";
        if (!id) return;
        var list = getSavedTeamProfiles().filter(function (p) { return p.id !== id; });
        try { localStorage.setItem("artis_forma_team_profiles", JSON.stringify(list)); } catch (e) {}
        refreshTeamProfiles();
        showToast("Deleted preset.", "idle");
      });
    }

    var elBtnExpPresets = document.getElementById("btn-forma-export-presets");
    var elBtnImpPresets = document.getElementById("btn-forma-import-presets");
    var elImpPresetsFile = document.getElementById("forma-import-presets-file");

    if (elBtnExpPresets) {
      elBtnExpPresets.addEventListener("click", function () {
        var list = getSavedTeamProfiles();
        var jsonStr = JSON.stringify({ version: 1, profiles: list }, null, 2);
        var nr = getNodeRequire();
        if (nr) {
          try {
            var fs = nr("fs");
            var path = nr("path");
            var os = nr("os");
            var outPath = path.join(os.homedir(), "Desktop", "Artis_Forma_Presets.json");
            fs.writeFileSync(outPath, jsonStr, "utf8");
            showToast("Exported " + list.length + " preset(s) to Desktop.", "success");
            return;
          } catch (eExp) {}
        }
        showToast("Presets ready (" + list.length + ").", "idle");
      });
    }

    if (elBtnImpPresets && elImpPresetsFile) {
      elBtnImpPresets.addEventListener("click", function () {
        elImpPresetsFile.value = "";
        elImpPresetsFile.click();
      });
      elImpPresetsFile.addEventListener("change", function () {
        var f = elImpPresetsFile.files && elImpPresetsFile.files[0];
        if (!f) return;
        var nr = getNodeRequire();
        if (!nr || !f.path) return;
        try {
          var raw = nr("fs").readFileSync(f.path, "utf8");
          var parsed = JSON.parse(raw);
          var incoming = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.profiles) ? parsed.profiles : []);
          if (!incoming.length) {
            showToast("No presets found in JSON file.", "warning");
            return;
          }
          var existing = getSavedTeamProfiles();
          var byId = {};
          existing.forEach(function (p) { byId[p.id] = p; });
          incoming.forEach(function (p) { if (p && p.id && p.name) byId[p.id] = p; });
          var merged = Object.keys(byId).map(function (k) { return byId[k]; });
          localStorage.setItem("artis_forma_team_profiles", JSON.stringify(merged));
          refreshTeamProfiles();
          showToast("Imported " + incoming.length + " Forma preset(s).", "success");
        } catch (eImp) {
          showToast("Invalid presets JSON: " + eImp.message, "error");
        }
      });
    }

    if (elBtnDummy) elBtnDummy.addEventListener("click", exportFoldingDummy);
    if (elBtnGenerate) elBtnGenerate.addEventListener("click", runChunkedImposition);
    if (elBtnCancel) elBtnCancel.addEventListener("click", function () { cancelRequested = true; });

    updatePlanAndPreview();
  }

  init();
})();
