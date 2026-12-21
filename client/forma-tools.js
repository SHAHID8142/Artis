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
    type: "ai", // "ai" | "pdf"
    docName: "ActiveDocument",
    pdfPath: "",
    pageCount: 16,
    trimWMm: 140,
    trimHMm: 216,
    hasReaderSpreads: false,
    pdfPageMap: null
  };
  var currentPlan = null;
  var currentFormaIdx = 0;
  var currentViewMode = "front";
  var cancelRequested = false;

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
    return {
      wPt: Math.abs(nums[2] - nums[0]),
      hPt: Math.abs(nums[3] - nums[1])
    };
  }

  function inspectExternalPdf(pdfPath) {
    var nr = getNodeRequire();
    if (!nr) return null;
    var fs = nr("fs");
    var zlib = nr("zlib");
    var rawBuf = fs.readFileSync(pdfPath);
    var text = rawBuf.toString("latin1");

    // Decompress any PDF 1.5+ /ObjStm streams for accurate /Type /Page inspection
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
          var inflated = zlib.inflateSync(rawBuf.slice(startIdx, endIdx)).toString("latin1");
          extraChunks.push(inflated);
        } catch (eZ) {}
      }
    }
    var fullCorpus = extraChunks.length ? (text + "\n" + extraChunks.join("\n")) : text;

    // Extract page dictionaries (/Type /Page but NOT /Type /Pages)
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
        if (rot === 90 || rot === 270) {
          box = { wPt: box.hPt, hPt: box.wPt };
        }
        pageBoxes.push(box);
      }
    }

    // Fallback page count from /Type /Pages /Count N if compressed/linearized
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
      hasReaderSpreads: hasSpreads,
      pageBoxes: pageBoxes
    };
  }

  function buildPdfPageMap(totalPdfPages, splitSpreads, firstBoxW) {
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
   * 2. DOM ELEMENTS & STATE
   * ====================================================================== */
  var elSourceType = document.getElementById("forma-source-type");
  var elBtnInspect = document.getElementById("btn-forma-inspect");
  var elPdfInput = document.getElementById("forma-pdf-file");
  var elSplitSpreads = document.getElementById("forma-split-spreads");
  var elEmbedPdf = document.getElementById("forma-embed-pdf");

  var elSheetPreset = document.getElementById("forma-sheet-preset");
  var elSheetUnit = document.getElementById("forma-sheet-unit");
  var elSheetW = document.getElementById("forma-sheet-w");
  var elSheetH = document.getElementById("forma-sheet-h");
  var elPlatePreset = document.getElementById("forma-plate-preset");

  var elSize = document.getElementById("forma-size");
  var elBinding = document.getElementById("forma-binding");
  var elPressMode = document.getElementById("forma-press-mode");
  var elDirection = document.getElementById("forma-direction");
  var elFoldVariant = document.getElementById("forma-fold-variant");
  var elRemainder = document.getElementById("forma-remainder");

  var elTrimW = document.getElementById("forma-trim-w");
  var elTrimH = document.getElementById("forma-trim-h");
  var elPageCount = document.getElementById("forma-page-count");
  var elGripper = document.getElementById("forma-gripper");
  var elBleed = document.getElementById("forma-bleed");
  var elGrind = document.getElementById("forma-grind");
  var elGsm = document.getElementById("forma-gsm");

  var elProfileSelect = document.getElementById("forma-team-profile");
  var elBtnSaveProfile = document.getElementById("btn-forma-save-profile");
  var elBtnDelProfile = document.getElementById("btn-forma-del-profile");

  var elFitBadge = document.getElementById("forma-fit-badge");
  var elSummary = document.getElementById("forma-summary");
  var elPreviewBox = document.getElementById("forma-preview-box");
  var elSlotInspector = document.getElementById("forma-slot-inspector");
  var elFormaSelector = document.getElementById("forma-preview-index");
  var elViewButtons = Array.prototype.slice.call(document.querySelectorAll("[data-forma-view]"));

  var elBtnDummy = document.getElementById("btn-forma-dummy");
  var elBtnGenerate = document.getElementById("btn-forma-generate");
  var elBtnCancel = document.getElementById("btn-forma-cancel");
  var elProgress = document.getElementById("forma-progress");

  var elChkCrop = document.getElementById("forma-mk-crop");
  var elChkFold = document.getElementById("forma-mk-fold");
  var elChkReg = document.getElementById("forma-mk-reg");
  var elChkCollation = document.getElementById("forma-mk-collation");
  var elChkSideLay = document.getElementById("forma-mk-sidelay");
  var elChkSlug = document.getElementById("forma-mk-slug");
  var elChkBar = document.getElementById("forma-mk-bar");

  /* ========================================================================
   * 3. PRESETS & CONFIG READER
   * ====================================================================== */
  function loadPresets() {
    var nr = getNodeRequire();
    if (nr) {
      try {
        var fs = nr("fs");
        var path = nr("path");
        var pFile = path.join(path.dirname(decodeURIComponent(window.location.pathname)), "forma-presets.json");
        if (fs.existsSync(pFile)) {
          presetsData = JSON.parse(fs.readFileSync(pFile, "utf8"));
        }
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
    // Landscape default for presses (long edge horizontal)
    var dispW = Math.max(wMm, hMm);
    var dispH = Math.min(wMm, hMm);
    var u = elSheetUnit ? elSheetUnit.value : "mm";
    if (elSheetW) elSheetW.value = String(Math.round((u === "in" ? dispW / 25.4 : dispW) * 100) / 100);
    if (elSheetH) elSheetH.value = String(Math.round((u === "in" ? dispH / 25.4 : dispH) * 100) / 100);
  }

  function getConfig() {
    var u = elSheetUnit ? elSheetUnit.value : "mm";
    var rawW = parseFloat(elSheetW ? elSheetW.value : "914.4") || 914.4;
    var rawH = parseFloat(elSheetH ? elSheetH.value : "584.2") || 584.2;
    var sheetWMm = (u === "in") ? (rawW * 25.4) : rawW;
    var sheetHMm = (u === "in") ? (rawH * 25.4) : rawH;

    return {
      totalSourcePages: parseInt(elPageCount ? elPageCount.value : "16", 10) || 16,
      formaSize: parseInt(elSize ? elSize.value : "16", 10) || 16,
      binding: elBinding ? elBinding.value : "perfect",
      pressMode: elPressMode ? elPressMode.value : "sheetwise",
      direction: elDirection ? elDirection.value : "ltr",
      foldVariant: elFoldVariant ? elFoldVariant.value : "head_to_head",
      remainderMode: elRemainder ? elRemainder.value : "pad",
      trimWMm: parseFloat(elTrimW ? elTrimW.value : "140") || 140,
      trimHMm: parseFloat(elTrimH ? elTrimH.value : "216") || 216,
      sheetWMm: sheetWMm,
      sheetHMm: sheetHMm,
      gripperMm: parseFloat(elGripper ? elGripper.value : "12") || 12,
      bleedMm: parseFloat(elBleed ? elBleed.value : "3") || 3,
      grindMm: parseFloat(elGrind ? elGrind.value : "0") || 0,
      gsm: parseFloat(elGsm ? elGsm.value : "80") || 80
    };
  }

  /* ========================================================================
   * 4. LIVE PLAN RECOMPUTATION & PREVIEW RENDER
   * ====================================================================== */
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
      var grain = (fm.sheetWPt >= fm.sheetHPt) ? "Long Grain" : "Short Grain";
      elSummary.textContent = currentPlan.totalFormas + " Formas · " + currentPlan.plateSets + " Plates · " +
        Math.round(MathEngine.ptToMm(fm.footprintWPt)) + "×" + Math.round(MathEngine.ptToMm(fm.footprintHPt)) + " mm · " +
        grain + (currentPlan.maxCreepMm > 0 ? (" · Creep " + currentPlan.maxCreepMm + "mm") : "");
    }

    if (elPreviewBox && fm) {
      Preview.renderFormaSvg(elPreviewBox, fm, {
        viewMode: currentViewMode,
        onSlotClick: function (slot) {
          if (!elSlotInspector) return;
          elSlotInspector.textContent = "Page " + (slot.page === null ? "Blank" : slot.page) +
            " · Rot " + slot.rotation + "° · Creep " + Math.round(MathEngine.ptToMm(slot.creepShiftPt) * 100) / 100 +
            "mm · Bleed(S/O/H/F): 0/" + Math.round(MathEngine.ptToMm(slot.bleedPt.outer) * 10) / 10 + "/" +
            Math.round(MathEngine.ptToMm(slot.bleedPt.head) * 10) / 10 + "/" + Math.round(MathEngine.ptToMm(slot.bleedPt.foot) * 10) / 10 + "mm";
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
      sideLay: elChkSideLay ? elChkSideLay.checked : true,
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
        var fm = currentPlan.formas[ab.formaNumber - 1];
        tasks.push({
          type: "place",
          artboardIndex: a,
          side: ab.side,
          forma: fm
        });
      }
      tasks.push({ type: "finalize" });
    }

    var idx = 0;
    var activeToken = null;
    var embedPdf = elEmbedPdf ? elEmbedPdf.checked : false;

    function nextStep() {
      if (cancelRequested) {
        if (elProgress) elProgress.textContent = "Cancelled";
        if (elBtnCancel) elBtnCancel.disabled = true;
        showToast("Forma imposition cancelled.", "warning");
        return;
      }
      if (idx >= tasks.length) {
        if (elProgress) elProgress.textContent = "Done";
        if (elBtnCancel) elBtnCancel.disabled = true;
        return;
      }

      var t = tasks[idx++];
      if (t.type === "begin") {
        if (elProgress) elProgress.textContent = "Batch " + t.batchNum + "...";
        evalHost("Artis_Forma_beginBatch", [{
          sourceType: currentSource.type,
          artboards: t.batch
        }], elBtnGenerate, function (res) {
          activeToken = res.data ? res.data.token : null;
          nextStep();
        }, true);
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
        }], elBtnGenerate, function () {
          nextStep();
        }, true);
      } else if (t.type === "finalize") {
        evalHost("Artis_Forma_finalizeBatch", [activeToken], elBtnGenerate, function () {
          nextStep();
        }, idx < tasks.length);
      }
    }

    nextStep();
  }

  function exportFoldingDummy() {
    if (!currentPlan) updatePlanAndPreview();
    var pdfStr = Preview.generateFoldingDummyPdf(currentPlan, {
      paper: "a4",
      formaIndex: currentFormaIdx + 1
    });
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

    if (elSheetPreset) {
      elSheetPreset.addEventListener("change", function () {
        applySheetPreset(elSheetPreset.value);
        updatePlanAndPreview();
      });
    }

    [
      elSheetUnit, elSheetW, elSheetH, elSize, elBinding, elPressMode,
      elDirection, elFoldVariant, elRemainder, elTrimW, elTrimH,
      elPageCount, elGripper, elBleed, elGrind, elGsm
    ].forEach(function (el) {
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

    if (elSourceType && elPdfInput) {
      elSourceType.addEventListener("change", function () {
        currentSource.type = elSourceType.value;
        elPdfInput.hidden = (currentSource.type !== "pdf");
        if (currentSource.type === "pdf" && !currentSource.pdfPath) {
          elPdfInput.click();
        }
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
          if (elTrimW) elTrimW.value = String(info.trimWMm);
          if (elTrimH) elTrimH.value = String(info.trimHMm);
          var split = elSplitSpreads ? elSplitSpreads.checked : false;
          if (split || info.hasReaderSpreads) {
            var mapped = buildPdfPageMap(info.pageCount, split, info.trimWMm);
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
          if (!currentSource.pdfPath && elPdfInput) {
            elPdfInput.click();
            return;
          }
          if (elPdfInput && !currentSource.pdfPath) return;
          var info = inspectExternalPdf(currentSource.pdfPath);
          if (info) {
            if (elTrimW) elTrimW.value = String(info.trimWMm);
            if (elTrimH) elTrimH.value = String(info.trimHMm);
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
            if (elTrimW) elTrimW.value = String(res.data.trimWMm);
            if (elTrimH) elTrimH.value = String(res.data.trimHMm);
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
            if (elGripper) elGripper.value = String(pr.gripperMm);
            if (elBleed) elBleed.value = String(pr.bleedMm);
            if (elGrind) elGrind.value = String(pr.grindMm || 0);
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

    if (elBtnDummy) elBtnDummy.addEventListener("click", exportFoldingDummy);
    if (elBtnGenerate) elBtnGenerate.addEventListener("click", runChunkedImposition);
    if (elBtnCancel) {
      elBtnCancel.addEventListener("click", function () {
        cancelRequested = true;
      });
    }

    updatePlanAndPreview();
  }

  init();
})();
