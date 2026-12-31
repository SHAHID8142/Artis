/* ============================================================================
 * ARTIS FORMA SETTING — CLEAN 3-STEP STUDIO CONTROLLER
 * Step 1: Pages & Size (auto-adopts .ai & PDF page size, page count & colors)
 * Step 2: Spacing & Sheet (Auto-Fit Sheet default + Fixed Sheet + explicit gaps)
 * Step 3: Marks & Color (Press L-Brackets, Middle Marks, G▼P, Auto/1C Grayscale)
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

  var presetsData = { sheets: [], ctpPlates: [], profiles: [] };
  var currentSource = {
    type: "ai",
    fileFormat: "ai",
    docName: "ActiveDocument",
    pdfPath: "",
    pageCount: 16,
    hasReaderSpreads: false,
    pdfPageMap: null,
    detectedPlates: null
  };
  var currentStep = "pages";          // "pages" | "spacing" | "marks"
  var currentFormaSize = "16";        // "4" | "8" | "16" | "32" | "custom"
  var currentDirection = "ltr";       // "ltr" | "rtl"
  var currentSheetMode = "auto";      // "auto" | "fixed"
  var currentColorMode = "auto";      // "auto" | "cmyk" | "2color" | "k1" | "custom"
  var currentPlan = null;
  var currentFormaIdx = 0;
  var currentViewMode = "front";
  var currentUnit = "mm";
  var userPickedFormaUnit = false;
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

  function inspectExternalFilePath(filePath) {
    var nr = getNodeRequire();
    if (!nr || !FileInspector) return null;
    try {
      return FileInspector.inspectExternalFile(nr("fs"), nr("zlib"), filePath);
    } catch (e) {
      return null;
    }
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
  var panel = document.getElementById("panel-forma");
  if (!panel) return;

  var stepBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-forma-step]"));
  var stepPanes = {
    pages: document.getElementById("forma-step-pages"),
    spacing: document.getElementById("forma-step-spacing"),
    marks: document.getElementById("forma-step-marks")
  };
  var srcBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-forma-src]"));
  var sizeBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-forma-size]"));
  var dirBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-forma-dir]"));
  var sheetModeBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-forma-sheetmode]"));
  var colorModeBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-forma-color]"));
  var elViewButtons = Array.prototype.slice.call(panel.querySelectorAll("[data-forma-view]"));

  var elPdfInput = document.getElementById("forma-pdf-file");
  var elBtnInspect = document.getElementById("btn-forma-inspect");
  var elEmbedWrap = document.getElementById("forma-embed-wrap");
  var elEmbedPdf = document.getElementById("forma-embed-pdf");
  var elSrcBadge = document.getElementById("forma-src-badge");

  var elTrimW = document.getElementById("forma-trim-w");
  var elTrimH = document.getElementById("forma-trim-h");
  var elUnit = document.getElementById("forma-unit");
  var elPageCount = document.getElementById("forma-page-count");
  var elPageRange = document.getElementById("forma-page-range");

  var elCustomRcWrap = document.getElementById("forma-custom-rc-wrap");
  var elCustomRows = document.getElementById("forma-custom-rows");
  var elCustomCols = document.getElementById("forma-custom-cols");
  var elBinding = document.getElementById("forma-binding");
  var elPressMode = document.getElementById("forma-press-mode");

  // Step 2: Sheet & Spacing
  var elAutoSheetReadout = document.getElementById("forma-autosheet-readout");
  var elFixedSheetBox = document.getElementById("forma-fixed-sheet-box");
  var elSheetPreset = document.getElementById("forma-sheet-preset");
  var elPageScale = document.getElementById("forma-page-scale");
  var elSheetW = document.getElementById("forma-sheet-w");
  var elSheetH = document.getElementById("forma-sheet-h");
  var elBtnSwapWH = document.getElementById("btn-forma-swap-wh");
  var elAutoCenter = document.getElementById("forma-autocenter");
  var elManualMargins = document.getElementById("forma-manual-margins");
  var elMarginL = document.getElementById("forma-margin-l");
  var elMarginT = document.getElementById("forma-margin-t");
  var elMarginR = document.getElementById("forma-margin-r");
  var elMarginB = document.getElementById("forma-margin-b");

  var elBleed = document.getElementById("forma-bleed");
  var elSpineGutter = document.getElementById("forma-spine-gutter");
  var elCutGap = document.getElementById("forma-cut-gap");
  var elRowGap = document.getElementById("forma-row-gap");
  var elOuterMargin = document.getElementById("forma-outer-margin");
  var elGripper = document.getElementById("forma-gripper");

  // Advanced Bindery & Presets
  var elAdvDrawer = document.getElementById("forma-adv-drawer");
  var elProfileSelect = document.getElementById("forma-team-profile");
  var elBtnSaveProfile = document.getElementById("btn-forma-save-profile");
  var elBtnDelProfile = document.getElementById("btn-forma-del-profile");
  var elFoldVariant = document.getElementById("forma-fold-variant");
  var elRemainder = document.getElementById("forma-remainder");
  var elSplitSpreads = document.getElementById("forma-split-spreads");
  var elGrind = document.getElementById("forma-grind");
  var elGsm = document.getElementById("forma-gsm");
  var elBottling = document.getElementById("forma-bottling");

  // Step 3: Marks & Color
  var elCustomInks = document.getElementById("forma-custom-inks");
  var elInkC = document.getElementById("forma-ink-c");
  var elInkM = document.getElementById("forma-ink-m");
  var elInkY = document.getElementById("forma-ink-y");
  var elInkK = document.getElementById("forma-ink-k");
  var elColorNote = document.getElementById("forma-color-note");

  var elChkCrop = document.getElementById("forma-mk-crop");
  var elCropStyle = document.getElementById("forma-mk-crop-style");
  var elChkMiddle = document.getElementById("forma-mk-middle");
  var elChkCenter = document.getElementById("forma-mk-center");
  var elChkGripper = document.getElementById("forma-mk-gripper");
  var elGripperEdge = document.getElementById("forma-mk-gripper-edge");
  var elChkFold = document.getElementById("forma-mk-fold");
  var elChkCollation = document.getElementById("forma-mk-collation");
  var elChkReg = document.getElementById("forma-mk-reg");
  var elChkColor = document.getElementById("forma-mk-color");
  var elColorPos = document.getElementById("forma-mk-color-pos");
  var elMarksInk = document.getElementById("forma-marks-ink");
  var elChkSlug = document.getElementById("forma-mk-slug");
  var elPressNotes = document.getElementById("forma-press-notes");

  // Preview & Footer
  var elFormaSelector = document.getElementById("forma-preview-index");
  var elPreviewBox = document.getElementById("forma-preview-box");
  var elSlotEditor = document.getElementById("forma-slot-editor");
  var elSlotLabel = document.getElementById("forma-slot-label");
  var elSlotPage = document.getElementById("forma-slot-page");
  var elSlotRot = document.getElementById("forma-slot-rot");
  var elBtnSlotApply = document.getElementById("btn-forma-slot-apply");
  var elBtnSlotReset = document.getElementById("btn-forma-slot-reset");

  var elFitBadge = document.getElementById("forma-fit-badge");
  var elSummary = document.getElementById("forma-summary");
  var elProgress = document.getElementById("forma-progress");
  var elBtnDummy = document.getElementById("btn-forma-dummy");
  var elBtnGenerate = document.getElementById("btn-forma-generate");
  var elBtnCancel = document.getElementById("btn-forma-cancel");

  /* ========================================================================
   * 3. UNIT CONVERSION, PRESETS & MODE SETTERS
   * ====================================================================== */
  var DIM_INPUTS = [
    elSheetW, elSheetH, elTrimW, elTrimH, elBleed,
    elCutGap, elRowGap, elSpineGutter, elOuterMargin, elGripper,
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

  function fitHeight() {
    if (typeof bridge.fitPopupHeight === "function") {
      setTimeout(function () { bridge.fitPopupHeight("forma"); }, 40);
    }
  }

  function switchUnit(newUnit) {
    if (!newUnit || newUnit === currentUnit) return;
    DIM_INPUTS.forEach(function (inp) {
      if (!inp || inp.value === "") return;
      var mm = toMm(inp.value, currentUnit);
      inp.value = String(fromMm(mm, newUnit));
    });
    currentUnit = newUnit;
    updatePlanAndPreview();
  }

  function setStep(step, skipFit) {
    if (!stepPanes[step]) step = "pages";
    currentStep = step;
    stepBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-forma-step") === step ? "true" : "false");
    });
    Object.keys(stepPanes).forEach(function (k) {
      if (stepPanes[k]) stepPanes[k].hidden = (k !== step);
    });
    if (!skipFit) fitHeight();
  }

  function setSourceType(type, triggerPick) {
    currentSource.type = (type === "pdf") ? "pdf" : "ai";
    srcBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-forma-src") === currentSource.type ? "true" : "false");
    });
    if (elEmbedWrap) elEmbedWrap.hidden = (currentSource.type !== "pdf");
    if (elBtnInspect) elBtnInspect.textContent = (currentSource.type === "pdf") ? "Pick PDF/EPS" : "Read Doc";
    if (triggerPick && currentSource.type === "pdf" && !currentSource.pdfPath && elPdfInput) {
      elPdfInput.click();
    }
  }

  function setFormaSize(sz) {
    currentFormaSize = String(sz || "16");
    sizeBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-forma-size") === currentFormaSize ? "true" : "false");
    });
    if (elCustomRcWrap) elCustomRcWrap.hidden = (currentFormaSize !== "custom");
    updatePlanAndPreview();
  }

  function setDirection(dir) {
    currentDirection = (dir === "rtl") ? "rtl" : "ltr";
    dirBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-forma-dir") === currentDirection ? "true" : "false");
    });
    updatePlanAndPreview();
  }

  function setSheetMode(mode, skipFit) {
    currentSheetMode = (mode === "fixed") ? "fixed" : "auto";
    sheetModeBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-forma-sheetmode") === currentSheetMode ? "true" : "false");
    });
    if (elFixedSheetBox) elFixedSheetBox.hidden = (currentSheetMode !== "fixed");
    updatePlanAndPreview();
    if (!skipFit) fitHeight();
  }

  function formatDetectedPlates(det) {
    if (!det) return "Auto-detects used CMYK & Spot plates per forma";
    var parts = [];
    if (det.c) parts.push("C");
    if (det.m) parts.push("M");
    if (det.y) parts.push("Y");
    if (det.k) parts.push("K");
    if (det.spots && det.spots.length) {
      for (var i = 0; i < det.spots.length; i++) parts.push(det.spots[i].name);
    }
    return parts.length ? ("Detected plates: " + parts.join(" · ")) : "Auto-detects used CMYK & Spot plates per forma";
  }

  function setColorMode(mode, skipFit) {
    if (["auto", "cmyk", "2color", "k1", "custom"].indexOf(mode) < 0) mode = "auto";
    currentColorMode = mode;
    colorModeBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-forma-color") === mode ? "true" : "false");
    });
    var showInks = (mode === "2color" || mode === "custom");
    if (elCustomInks) elCustomInks.hidden = !showInks;
    if (mode === "2color") {
      // Ensure sensible default 2-color selection (C + K) if all 4 or 0 checked
      var checkedCount = [elInkC, elInkM, elInkY, elInkK].filter(function (c) { return c && c.checked; }).length;
      if (checkedCount === 0 || checkedCount > 2) {
        if (elInkC) elInkC.checked = true;
        if (elInkM) elInkM.checked = false;
        if (elInkY) elInkY.checked = false;
        if (elInkK) elInkK.checked = true;
      }
    }
    if (elColorNote) {
      if (mode === "k1") {
        elColorNote.textContent = "1-Color K: auto-converts vectors, text & images on imposed copy to Grayscale";
        elColorNote.setAttribute("data-mode", "k1");
      } else if (mode === "cmyk") {
        elColorNote.textContent = "Full 4-Color Process (C · M · Y · K)";
        elColorNote.removeAttribute("data-mode");
      } else if (mode === "2color" || mode === "custom") {
        var picked = [];
        if (elInkC && elInkC.checked) picked.push("C");
        if (elInkM && elInkM.checked) picked.push("M");
        if (elInkY && elInkY.checked) picked.push("Y");
        if (elInkK && elInkK.checked) picked.push("K");
        elColorNote.textContent = "Manual plates: " + (picked.length ? picked.join(" + ") : "K");
        elColorNote.removeAttribute("data-mode");
      } else {
        elColorNote.textContent = formatDetectedPlates(currentSource.detectedPlates);
        elColorNote.removeAttribute("data-mode");
      }
    }
    updatePlanAndPreview();
    if (!skipFit) fitHeight();
  }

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

  function getMarkOpts(cfg) {
    return {
      cropMarks: elChkCrop ? elChkCrop.checked : true,
      cropStyle: elCropStyle ? elCropStyle.value : "bracket",
      middleMarks: elChkMiddle ? elChkMiddle.checked : true,
      centerCross: elChkCenter ? elChkCenter.checked : true,
      gripperMark: elChkGripper ? elChkGripper.checked : true,
      gripperEdge: elGripperEdge ? elGripperEdge.value : "bottom",
      foldLines: elChkFold ? elChkFold.checked : true,
      collation: elChkCollation ? elChkCollation.checked : true,
      regTargets: elChkReg ? elChkReg.checked : false,
      colorBadges: elChkColor ? elChkColor.checked : true,
      colorMarkPos: elColorPos ? elColorPos.value : "4corners",
      marksInk: elMarksInk ? elMarksInk.value : "auto",
      sideLay: true,
      sideLaySide: "left",
      slug: elChkSlug ? elChkSlug.checked : true,
      pressNotes: elPressNotes ? elPressNotes.value : "",
      unit: currentUnit,
      trimWMm: cfg ? cfg.trimWMm : 140,
      trimHMm: cfg ? cfg.trimHMm : 216,
      jobName: currentSource.docName || "ArtisForma",
      totalFormas: currentPlan ? currentPlan.totalFormas : 1,
      direction: cfg ? cfg.direction : currentDirection
    };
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
    elProfileSelect.innerHTML = '<option value="">Team Presets...</option>';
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
    var isCustom = (currentFormaSize === "custom");
    return {
      totalSourcePages: parseInt(elPageCount ? elPageCount.value : "16", 10) || 16,
      pageRange: elPageRange ? elPageRange.value : "",
      formaType: isCustom ? "custom" : "standard",
      formaSize: isCustom ? 16 : (parseInt(currentFormaSize, 10) || 16),
      customRows: parseInt(elCustomRows ? elCustomRows.value : "2", 10) || 2,
      customCols: parseInt(elCustomCols ? elCustomCols.value : "2", 10) || 2,
      binding: elBinding ? elBinding.value : "perfect",
      pressMode: elPressMode ? elPressMode.value : "sheetwise",
      direction: currentDirection,
      foldVariant: elFoldVariant ? elFoldVariant.value : "head_to_head",
      remainderMode: elRemainder ? elRemainder.value : "pad",
      sheetMode: currentSheetMode,
      pageScaleMode: elPageScale ? elPageScale.value : "actual",
      trimWMm: Math.max(10, toMm(elTrimW ? elTrimW.value : "140", currentUnit)),
      trimHMm: Math.max(10, toMm(elTrimH ? elTrimH.value : "216", currentUnit)),
      sheetWMm: Math.max(20, toMm(elSheetW ? elSheetW.value : "914.4", currentUnit)),
      sheetHMm: Math.max(20, toMm(elSheetH ? elSheetH.value : "584.2", currentUnit)),
      bleedMm: Math.max(0, toMm(elBleed ? elBleed.value : "3", currentUnit)),
      spineGutterMm: Math.max(0, toMm(elSpineGutter ? elSpineGutter.value : "0", currentUnit)),
      cutGapMm: (elCutGap && elCutGap.value !== "") ? Math.max(0, toMm(elCutGap.value, currentUnit)) : 6,
      rowGapMm: (elRowGap && elRowGap.value !== "") ? Math.max(0, toMm(elRowGap.value, currentUnit)) : 6,
      outerMarginMm: Math.max(0, toMm(elOuterMargin ? elOuterMargin.value : "14", currentUnit)),
      gripperMm: Math.max(0, toMm(elGripper ? elGripper.value : "15", currentUnit)),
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
   * 4. DEBOUNCED LIVE PLAN & INTERACTIVE SHEET PREVIEW
   * ====================================================================== */
  function scheduleUpdate() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(updatePlanAndPreview, 90);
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
        o.textContent = "Forma " + (i + 1) + "/" + currentPlan.formas.length + " (" + currentPlan.formas[i].signatureSize + "p)";
        elFormaSelector.appendChild(o);
      }
      if (parseInt(prev, 10) < currentPlan.formas.length) elFormaSelector.value = prev;
      currentFormaIdx = parseInt(elFormaSelector.value, 10) || 0;
      if (elFormaSelector._syncCustomTrigger) elFormaSelector._syncCustomTrigger();
    }

    var fm = currentPlan.formas[currentFormaIdx];
    var uLbl = currentUnit;
    if (elFitBadge && fm) {
      elFitBadge.textContent = (fm.sheetMode === "auto") ? "AUTO" : (fm.fits ? "FITS" : "OVERFLOW");
      elFitBadge.setAttribute("data-fit", fm.fits ? "ok" : "err");
    }
    if (fm) {
      var sw = fromMm(MathEngine.ptToMm(fm.sheetWPt), uLbl);
      var sh = fromMm(MathEngine.ptToMm(fm.sheetHPt), uLbl);
      if (elAutoSheetReadout) {
        elAutoSheetReadout.textContent = "Sheet: " + sw + " × " + sh + " " + uLbl;
      }
      if (elSummary) {
        var colLbl = (currentColorMode === "k1") ? "1C Gray" : (currentColorMode === "cmyk" ? "CMYK" : (currentColorMode === "auto" ? "Auto Plates" : "Custom"));
        var blanks = Math.max(0, (currentPlan.totalPaddedPages || 0) - (currentPlan.totalSourcePages || 0));
        var blankHint = (blanks >= 4 && cfg.remainderMode !== "mixed") ? (" · +" + blanks + " blk") : "";
        elSummary.textContent = sw + "×" + sh + " " + uLbl +
          " · " + currentPlan.totalFormas + " Forma" + (currentPlan.totalFormas === 1 ? "" : "s") +
          " (" + currentPlan.plateSets + " Plates) · " + colLbl + blankHint;
      }
    }

    if (elPreviewBox && fm) {
      var selKey = selectedSlot ? (selectedSlot.formaNumber + ":" + selectedSlot.side + ":" + selectedSlot.row + ":" + selectedSlot.col) : "";
      Preview.renderFormaSvg(elPreviewBox, fm, {
        viewMode: currentViewMode,
        selectedSlotKey: selKey,
        marks: getMarkOpts(cfg),
        colorOpts: getColorOpts(),
        detectedPlates: currentSource.detectedPlates,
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
   * 5. AUTO-INSPECT ACTIVE .AI & PDF + CHUNKED IMPOSITION
   * ====================================================================== */
  function inspectActiveAi(silent) {
    evalHost("Artis_Forma_inspectSource", [], silent ? null : elBtnInspect, function (res) {
      if (!res || !res.data) return;
      var d = res.data;
      currentSource.type = "ai";
      currentSource.docName = d.docName || "ActiveDoc";
      currentSource.pageCount = d.pageCount || 16;
      currentSource.detectedPlates = d.detectedPlates || null;

      if (d.docUnit && !userPickedFormaUnit) {
        var mapped = (d.docUnit === "in") ? "in" : "mm";
        if (mapped !== currentUnit) {
          switchUnit(mapped);
          if (elUnit) {
            elUnit.value = mapped;
            if (elUnit._syncCustomTrigger) elUnit._syncCustomTrigger();
          }
        }
      }
      if (elPageCount) elPageCount.value = String(d.pageCount);
      if (elTrimW) elTrimW.value = String(fromMm(d.trimWMm, currentUnit));
      if (elTrimH) elTrimH.value = String(fromMm(d.trimHMm, currentUnit));

      if (elSrcBadge) {
        var wDisp = fromMm(d.trimWMm, currentUnit);
        var hDisp = fromMm(d.trimHMm, currentUnit);
        elSrcBadge.textContent = d.docName + " · " + d.pageCount + " pgs · " + wDisp + "×" + hDisp + " " + currentUnit;
      }
      if (currentColorMode === "auto" && elColorNote) {
        elColorNote.textContent = formatDetectedPlates(currentSource.detectedPlates);
      }
      updatePlanAndPreview();
    }, !!silent);
  }

  function runChunkedImposition() {
    if (!currentPlan || !currentPlan.batches || !currentPlan.batches.length) return;
    if (currentSource.type === "pdf" && !currentSource.pdfPath) {
      showToast("Pick a PDF or EPS file first in Step 1.", "error");
      setStep("pages", false);
      return;
    }
    var fm0 = currentPlan.formas[0];
    if (fm0 && !fm0.fits) {
      showToast("Pages overflow the fixed sheet — switch to Auto-Fit Sheet or pick a larger sheet.", "error");
      setStep("spacing", false);
      return;
    }
    cancelRequested = false;
    if (elBtnCancel) elBtnCancel.disabled = false;

    var cfg = getConfig();
    var markOpts = getMarkOpts(cfg);
    var colorOpts = getColorOpts();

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
      if (cancelRequested) { abortRun(false); return; }
      if (idx >= tasks.length) {
        if (elProgress) elProgress.textContent = "";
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
        if (elProgress) elProgress.textContent = "F" + t.forma.formaNumber + "/" + currentPlan.totalFormas + " " + t.side;
        evalHost("Artis_Forma_placeFormaSide", [{
          token: activeToken,
          artboardIndex: t.artboardIndex,
          side: t.side,
          forma: t.forma,
          sourceType: (currentSource.type === "pdf" && currentSource.fileFormat === "eps") ? "eps" : currentSource.type,
          pdfPath: currentSource.pdfPath,
          pdfPageMap: currentSource.pdfPageMap,
          embedPdf: embedPdf,
          marks: markOpts,
          colorOpts: colorOpts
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

    stepBtns.forEach(function (b) {
      b.addEventListener("click", function () { setStep(b.getAttribute("data-forma-step"), false); });
    });
    srcBtns.forEach(function (b) {
      b.addEventListener("click", function () { setSourceType(b.getAttribute("data-forma-src"), true); });
    });
    sizeBtns.forEach(function (b) {
      b.addEventListener("click", function () { setFormaSize(b.getAttribute("data-forma-size")); });
    });
    dirBtns.forEach(function (b) {
      b.addEventListener("click", function () { setDirection(b.getAttribute("data-forma-dir")); });
    });
    sheetModeBtns.forEach(function (b) {
      b.addEventListener("click", function () { setSheetMode(b.getAttribute("data-forma-sheetmode"), false); });
    });
    colorModeBtns.forEach(function (b) {
      b.addEventListener("click", function () { setColorMode(b.getAttribute("data-forma-color"), false); });
    });

    if (elUnit) {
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
        fitHeight();
      });
    }
    if (elAdvDrawer) {
      elAdvDrawer.addEventListener("toggle", fitHeight);
    }

    // Live debounced numeric & text inputs
    [
      elPageCount, elPageRange, elSheetW, elSheetH, elTrimW, elTrimH,
      elBleed, elCutGap, elRowGap, elSpineGutter, elOuterMargin, elGripper,
      elMarginL, elMarginT, elMarginR, elMarginB, elCustomRows, elCustomCols,
      elGrind, elGsm, elBottling
    ].forEach(function (el) {
      if (el) el.addEventListener("input", scheduleUpdate);
    });

    // Live select & checkbox updates (including all Marks & Color toggles!)
    [
      elPageScale, elBinding, elPressMode, elFoldVariant, elRemainder, elSplitSpreads,
      elChkCrop, elCropStyle, elChkMiddle, elChkCenter, elChkGripper, elGripperEdge,
      elChkFold, elChkCollation, elChkReg, elChkColor, elColorPos, elMarksInk, elChkSlug
    ].forEach(function (el) {
      if (el) el.addEventListener("change", updatePlanAndPreview);
    });

    [elInkC, elInkM, elInkY, elInkK].forEach(function (cb) {
      if (cb) cb.addEventListener("change", function () { setColorMode(currentColorMode, true); });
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

    if (elPdfInput) {
      elPdfInput.addEventListener("change", function () {
        var f = elPdfInput.files && elPdfInput.files[0];
        if (!f || !f.path) return;
        currentSource.type = "pdf";
        currentSource.pdfPath = f.path;
        currentSource.docName = f.name.replace(/\.[^\.]+$/, "");
        var info = inspectExternalFilePath(f.path);
        if (info) {
          currentSource.fileFormat = info.format || "pdf";
          currentSource.hasReaderSpreads = !!info.hasReaderSpreads;
          currentSource.detectedPlates = info.detectedPlates || null;
          if (elTrimW) elTrimW.value = String(fromMm(info.trimWMm, currentUnit));
          if (elTrimH) elTrimH.value = String(fromMm(info.trimHMm, currentUnit));
          var split = elSplitSpreads ? elSplitSpreads.checked : false;
          if (info.format === "pdf" && (split || info.hasReaderSpreads)) {
            var mapped = buildPdfPageMap(info.pageCount, split);
            currentSource.pdfPageMap = mapped ? mapped.map : null;
            if (elPageCount) elPageCount.value = String(mapped ? mapped.totalLogicalPages : info.pageCount);
          } else {
            currentSource.pdfPageMap = null;
            if (elPageCount) elPageCount.value = String(info.pageCount);
          }
          if (elSrcBadge) {
            elSrcBadge.textContent = f.name + " (" + info.fileSizeMB + " MB) · " + info.pageCount + " pg" +
              (info.pageCount === 1 ? "" : "s") + " · " +
              fromMm(info.trimWMm, currentUnit) + "×" + fromMm(info.trimHMm, currentUnit) + " " + currentUnit;
          }
          if (currentColorMode === "auto" && elColorNote) {
            elColorNote.textContent = formatDetectedPlates(currentSource.detectedPlates);
          }
          var warnArr = info.warnings || [];
          showToast(
            "Loaded " + info.format.toUpperCase() + " (" + info.pageCount + "p, " + info.fileSizeMB + " MB)",
            warnArr.length ? "warning" : "success",
            null, null, warnArr
          );
          updatePlanAndPreview();
        }
      });
    }

    if (elBtnInspect) {
      elBtnInspect.addEventListener("click", function () {
        if (currentSource.type === "pdf") {
          if (elPdfInput) { elPdfInput.value = ""; elPdfInput.click(); }
          return;
        }
        inspectActiveAi(false);
      });
    }

    if (elEmbedPdf) {
      elEmbedPdf.addEventListener("change", function () {
        if (elEmbedPdf.checked) {
          showToast("Warning: Embedding PDFs can alter subset Bangla/Arabic fonts. Link is safer.", "warning");
        }
      });
    }

    // Team Presets Save / Load / Delete / Export / Import
    if (elBtnSaveProfile) {
      elBtnSaveProfile.addEventListener("click", function () {
        var name = window.prompt("Save Team Preset Name:", "Shop Preset");
        if (!name) return;
        var cfg = getConfig();
        var list = getSavedTeamProfiles();
        list.push({
          id: "custom_" + Date.now(),
          name: name,
          sheetMode: cfg.sheetMode,
          sheetId: elSheetPreset ? elSheetPreset.value : "custom",
          formaSize: cfg.formaSize,
          binding: cfg.binding,
          pressMode: cfg.pressMode,
          direction: cfg.direction,
          foldVariant: cfg.foldVariant,
          gripperMm: cfg.gripperMm,
          outerMarginMm: cfg.outerMarginMm,
          cutGapMm: cfg.cutGapMm,
          rowGapMm: cfg.rowGapMm,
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
            if (pr.sheetMode) setSheetMode(pr.sheetMode, true);
            if (elSheetPreset && pr.sheetId) { elSheetPreset.value = pr.sheetId; applySheetPreset(pr.sheetId); }
            if (pr.formaSize) setFormaSize(String(pr.formaSize));
            if (elBinding && pr.binding) elBinding.value = pr.binding;
            if (elPressMode && pr.pressMode) elPressMode.value = pr.pressMode;
            if (pr.direction) setDirection(pr.direction);
            if (elFoldVariant && pr.foldVariant) elFoldVariant.value = pr.foldVariant;
            if (elGripper && pr.gripperMm != null) elGripper.value = String(fromMm(pr.gripperMm, currentUnit));
            if (elOuterMargin && pr.outerMarginMm != null) elOuterMargin.value = String(fromMm(pr.outerMarginMm, currentUnit));
            if (elCutGap && pr.cutGapMm != null) elCutGap.value = String(fromMm(pr.cutGapMm, currentUnit));
            if (elRowGap && pr.rowGapMm != null) elRowGap.value = String(fromMm(pr.rowGapMm, currentUnit));
            if (elBleed && pr.bleedMm != null) elBleed.value = String(fromMm(pr.bleedMm, currentUnit));
            if (elGrind && pr.grindMm != null) elGrind.value = String(fromMm(pr.grindMm, currentUnit));
            if (elGsm && pr.gsm != null) elGsm.value = String(pr.gsm);
            [elSheetPreset, elBinding, elPressMode, elFoldVariant].forEach(function (s) {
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
          if (!incoming.length) { showToast("No presets found in JSON file.", "warning"); return; }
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

    if (typeof bridge.initPersistedControls === "function") {
      bridge.initPersistedControls(["forma-press-notes", "forma-marks-ink", "forma-mk-crop-style", "forma-mk-color-pos"]);
    }
    setStep("pages", true);
    setSourceType("ai", false);
    setSheetMode("auto", true);
    setColorMode("auto", true);
    updatePlanAndPreview();

    window.ArtisFormaRefresh = function () {
      if (currentSource.type === "ai") inspectActiveAi(true);
    };
  }

  init();
})();
