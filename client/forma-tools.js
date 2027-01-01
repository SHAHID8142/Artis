/* ============================================================================
 * ARTIS FORMA SETTING — PRO BOOK CTP MAKER CONTROLLER
 * Features:
 *   - Automatic Pre-Plate Check (Missing links w/ exact filenames, Multi-Color
 *     body text, White Overprint trap, RGB images/vectors, >300% TAC, <280 PPI,
 *     Hairlines, Mixed Artboards) + Click-to-Select + 1-Click Fix Safe
 *   - Bulletproof Active .ai (open document selector) AND Multi-Page PDF
 *   - Minimal Press-Room Marks + Unified Mark Distance (4-Corner bold outlined
 *     C/M/Y/K boxes + single-row bottom strip: Notes | + | Forma 1A/1B)
 *   - Zero-Tolerance Pre-Save Press-Ready Pipeline (0 links, 0 live fonts,
 *     Expand Appearance @ 300 PPI, 1C Grayscale OR RGB->CMYK w/ backup control)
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
  var evalHostBg = bridge.evalHostBg || evalHost;
  var showToast = bridge.showToast;

  var panel = document.getElementById("panel-forma");
  if (!panel) return;

  /* ========================================================================
   * 1. STATE & DOM REFERENCES
   * ====================================================================== */
  var currentLayout = "2x4";     // "2x2" | "2x4" | "1x2"
  var currentDirection = "ltr";  // "ltr" | "rtl"
  var currentSourceType = "ai";  // "ai" | "pdf"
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
    docFolder: "",
    pdfPath: "",
    pageCount: 16,
    sourceTrimWMm: 0,
    sourceTrimHMm: 0,
    detectedPlates: null,
    openDocs: [],
    lastMissingNames: []
  };
  var aspectLocked = true;
  var manualStartForma = false;

  var STORAGE_LAST_KEY = "artis_forma_last_v3";
  var STORAGE_PRESETS_KEY = "artis_forma_shop_presets_v1";
  var BUILTIN_PRESETS = [
    { id: "_dd16", name: "Double Demy 16p Book (5.5×8.5 in)", builtin: true, data: { layout: "2x4", direction: "ltr", unit: "in", w: 5.5, h: 8.5, spine: 0, mid: 0, row: 0, markDist: 0.16, sheetGap: 1.32, colorMode: "cmyk", colorPos: "4corners", marksInk: "auto", collate: false } },
    { id: "_dc16", name: "Double Crown 16p Book (4.75×7.25 in)", builtin: true, data: { layout: "2x4", direction: "ltr", unit: "in", w: 4.75, h: 7.25, spine: 0, mid: 0, row: 0, markDist: 0.15, sheetGap: 1.25, colorMode: "cmyk", colorPos: "4corners", marksInk: "auto", collate: false } },
    { id: "_mag",  name: "Bangla Magazine 16p (5.65×8.65 in)", builtin: true, data: { layout: "2x4", direction: "ltr", unit: "in", w: 5.65, h: 8.65, spine: 0, mid: 0, row: 0, markDist: 0.16, sheetGap: 1.32, colorMode: "cmyk", colorPos: "4corners", marksInk: "auto", collate: true } },
    { id: "_rtl",  name: "Arabic Kitab 16p (RTL)", builtin: true, data: { layout: "2x4", direction: "rtl", unit: "in", w: 5.5, h: 8.5, spine: 0, mid: 0, row: 0, markDist: 0.16, sheetGap: 1.32, colorMode: "k1", colorPos: "4corners", marksInk: "auto", collate: true } },
    { id: "_k18p", name: "1-Color Gray Book (2×2 8p)", builtin: true, data: { layout: "2x2", direction: "ltr", unit: "in", w: 5.5, h: 8.5, spine: 0, mid: 0, row: 0, markDist: 0.16, sheetGap: 1.32, colorMode: "k1", colorPos: "4corners", marksInk: "auto", collate: false } }
  ];

  var layoutBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-ctp-layout]"));
  var dirBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-ctp-dir]"));
  var srcBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-ctp-src]"));
  var colorBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-ctp-color]"));

  var elBtnCheck = document.getElementById("btn-forma-check");
  var elCheckChips = document.getElementById("forma-check-chips");
  var elBtnFixSafe = document.getElementById("btn-forma-fix-safe");

  var elShopPreset = document.getElementById("forma-shop-preset");
  var elBtnPresetSave = document.getElementById("btn-forma-preset-save");
  var elBtnPresetDel = document.getElementById("btn-forma-preset-del");

  var elAiDoc = document.getElementById("forma-ai-doc");
  var elPdfFile = document.getElementById("forma-pdf-file");
  var elBtnInspect = document.getElementById("btn-forma-inspect");
  var elBtnAddPart = document.getElementById("btn-forma-add-part");
  var elSrcBadge = document.getElementById("forma-src-badge");
  var elPartsBar = document.getElementById("forma-parts-bar");

  var elTrimW = document.getElementById("forma-trim-w");
  var elTrimH = document.getElementById("forma-trim-h");
  var elUnit = document.getElementById("forma-unit");
  var elPageCount = document.getElementById("forma-page-count");
  var elStartPage = document.getElementById("forma-start-page");
  var elEndPage = document.getElementById("forma-end-page");
  var elStartNum = document.getElementById("forma-start-num");
  var elOnlySingle = document.getElementById("forma-only-single");
  var elJobName = document.getElementById("forma-job-name");
  var sourceParts = [];
  var pdfPickAppendMode = false;
  var elAutoResize = document.getElementById("forma-auto-resize");
  var elBtnAspectLock = document.getElementById("btn-forma-aspect-lock");
  var elLockIconClosed = document.getElementById("forma-lock-icon-closed");
  var elLockIconOpen = document.getElementById("forma-lock-icon-open");
  var elAspectLockLabel = document.getElementById("forma-aspect-lock-label");
  var elResizeStatus = document.getElementById("forma-resize-status");

  var elGapSpine = document.getElementById("forma-gap-spine");
  var elGapMid = document.getElementById("forma-gap-mid");
  var elGapRow = document.getElementById("forma-gap-row");
  var elMarkDist = document.getElementById("forma-mark-dist");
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
  var elMkCollation = document.getElementById("forma-mk-collation");
  var elMkTopSide = document.getElementById("forma-mk-topside");
  var elMkOuter = document.getElementById("forma-mk-outer");
  var elPressNotes = document.getElementById("forma-press-notes");

  var elPreviewIndex = document.getElementById("forma-preview-index");
  var elSheetDim = document.getElementById("forma-sheet-dim");
  var elSummary = document.getElementById("forma-summary");
  var elPreviewBox = document.getElementById("forma-preview-box");

  var elUnlinkAssets = document.getElementById("forma-unlink-assets");
  var elOutlineFonts = document.getElementById("forma-outline-fonts");
  var elExpandApp = document.getElementById("forma-expand-app");
  var elRemoveGuides = document.getElementById("forma-remove-guides");
  var elTwoSheetAbs = document.getElementById("forma-two-sheet-abs");
  var elRgbMode = document.getElementById("forma-rgb-mode");
  var elRgbWarn = document.getElementById("forma-rgb-warn");

  var elSaveFolder = document.getElementById("forma-save-folder");
  var elBtnBrowse = document.getElementById("btn-forma-browse");
  var elSaveFormat = document.getElementById("forma-save-format");

  var elBtnStep1 = document.getElementById("btn-forma-step1");
  var elBtnStep2 = document.getElementById("btn-forma-step2");
  var elBtnAll = document.getElementById("btn-forma-all");
  var elBtnCancel = document.getElementById("btn-forma-cancel");
  var elProgress = document.getElementById("forma-progress");

  var DIM_INPUTS = [elTrimW, elTrimH, elGapSpine, elGapMid, elGapRow, elMarkDist, elGapSheet];

  /* ========================================================================
   * 2. HELPERS (NODE, UNITS, FOLDER OPEN, IMAGE HEADER INSPECTOR)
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

  function inspectLinkedHeaders(paths) {
    var map = {};
    if (!paths || !paths.length || !window.ArtisImageInspector) return map;
    try {
      var batch = window.ArtisImageInspector.inspectBatch(paths);
      Object.keys(batch).forEach(function (k) {
        map[String(k).replace(/\\/g, "/").toLowerCase()] = batch[k];
      });
    } catch (e) {}
    return map;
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

  function suggestOutputFolder(baseDir, jobName, forceOverwrite) {
    if (!baseDir) return;
    if (!forceOverwrite && elSaveFolder && elSaveFolder.value.trim()) return;
    var nr = getNodeRequire();
    var clean = String(jobName || "Book").replace(/[^a-zA-Z0-9_\-]/g, "_") || "Book";
    if (nr) {
      try {
        var pathMod = nr("path");
        if (elSaveFolder) elSaveFolder.value = pathMod.join(baseDir, clean + "_Formas");
        return;
      } catch (e) {}
    }
    if (elSaveFolder) elSaveFolder.value = baseDir + "/" + clean + "_Formas";
  }

  /* ========================================================================
   * 3. PRE-PLATE CHECK STRIP (MISSING LINKS, MULTI-COLOR TEXT, OVERPRINT, RGB)
   * ====================================================================== */
  function renderCheckMessage(text, stateClass) {
    if (!elCheckChips) return;
    elCheckChips.innerHTML = "";
    var span = document.createElement("span");
    span.className = "forma-check-pill" + (stateClass ? (" " + stateClass) : "");
    span.textContent = text;
    elCheckChips.appendChild(span);
    if (elBtnFixSafe) elBtnFixSafe.hidden = true;
  }

  function renderCheckIssues(data) {
    if (!elCheckChips) return;
    elCheckChips.innerHTML = "";
    var issues = (data && data.issues) ? data.issues : [];
    if (issues.length === 0) {
      renderCheckMessage("✓ Plate Ready — 0 issues", "is-ok");
      return;
    }

    issues.forEach(function (iss) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn forma-check-pill " + (iss.severity === "err" ? "is-err" : "is-warn");
      btn.textContent = iss.label;
      btn.setAttribute("data-tip", iss.detail + (iss.canSelect ? " (Click to select & zoom)" : ""));
      if (iss.canSelect) {
        btn.addEventListener("click", function () {
          evalHost("Artis_Forma_selectCheckIssue", [sourceInfo.docName, iss.key], btn, null, false);
        });
      } else {
        btn.disabled = true;
      }
      elCheckChips.appendChild(btn);
    });

    if (elBtnFixSafe) {
      elBtnFixSafe.hidden = !(data && data.fixableCount > 0);
    }
  }

  function runPreplateCheck(silent) {
    if (currentSourceType !== "ai") {
      if (sourceInfo.pdfPath) {
        renderCheckMessage("PDF ready · Fonts must be installed to Outline on Embed", "is-ok");
      } else {
        renderCheckMessage("Pick a PDF file or switch to Active .ai for full Pre-Plate Check", "");
      }
      return;
    }
    if (!sourceInfo.docName) {
      renderCheckMessage("Open an .ai document and click Read Doc", "");
      return;
    }

    // Step A: list linked image paths for instant Node.js RGB/CMYK header pre-scan
    var runList = silent ? evalHostBg : function (fn, args, cb) { evalHost(fn, args, null, cb, true); };
    runList("Artis_CmykAssets_listPaths", [sourceInfo.docName], function (pathRes) {
      var paths = (pathRes && pathRes.data && pathRes.data.paths) ? pathRes.data.paths : [];
      var linkedMap = inspectLinkedHeaders(paths);
      // Step B: run full Pre-Plate Check inside Illustrator
      var onCheckDone = function (res) {
        if (!res || !res.ok || !res.data) return;
        if (res.data.isTemplate) {
          sourceInfo.lastMissingNames = [];
          renderCheckMessage("Select your source .ai file to check", "");
          return;
        }
        sourceInfo.lastMissingNames = res.data.missingNames || [];
        renderCheckIssues(res.data);
        if (!silent && sourceInfo.lastMissingNames.length > 0) {
          showToast("Missing link(s): " + sourceInfo.lastMissingNames.join(", "), "error");
        }
      };
      if (silent) {
        evalHostBg("Artis_Forma_preplateCheck", [sourceInfo.docName, linkedMap], onCheckDone);
      } else {
        evalHost("Artis_Forma_preplateCheck", [sourceInfo.docName, linkedMap], elBtnCheck, onCheckDone, false);
      }
    });
  }

  /* ========================================================================
   * 4. SEGMENTED MODE SETTERS
   * ====================================================================== */
  function setLayout(key) {
    currentLayout = (key === "2x2" || key === "1x2") ? key : "2x4";
    layoutBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-ctp-layout") === currentLayout ? "true" : "false");
    });
    if (elOnlySingle && elOnlySingle.checked) syncOnlySingleFormaRange();
    updatePreview();
  }

  function setDirection(dir) {
    currentDirection = (dir === "rtl") ? "rtl" : "ltr";
    dirBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-ctp-dir") === currentDirection ? "true" : "false");
    });
    updatePreview();
  }

  function syncAiDocSelector() {
    if (!elAiDoc) return;
    elAiDoc.hidden = (currentSourceType !== "ai");
    var trigger = elAiDoc.nextSibling;
    if (trigger && trigger.classList && trigger.classList.contains("custom-select-trigger")) {
      trigger.hidden = (currentSourceType !== "ai");
    }
  }

  function setSourceType(type, triggerAction) {
    currentSourceType = (type === "pdf") ? "pdf" : "ai";
    srcBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-ctp-src") === currentSourceType ? "true" : "false");
    });
    syncAiDocSelector();
    renderSourceParts();
    if (elBtnInspect) elBtnInspect.textContent = (currentSourceType === "pdf") ? "Pick PDF" : "Read Doc";

    if (currentSourceType === "pdf") {
      if (triggerAction && !sourceInfo.pdfPath && elPdfFile) elPdfFile.click();
      runPreplateCheck(true);
    } else if (triggerAction) {
      inspectActiveAi(false, "");
    }
  }

  function setColorMode(mode, skipFit) {
    if (["auto", "cmyk", "k1", "custom"].indexOf(mode) < 0) mode = "cmyk";
    currentColorMode = mode;
    colorBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-ctp-color") === mode ? "true" : "false");
    });
    if (elCustomInks) elCustomInks.hidden = (mode !== "custom");
    if (mode === "k1" && elUnlinkAssets) elUnlinkAssets.checked = true;
    updatePreview();
    if (!skipFit) fitHeight();
  }

  function syncRgbWarn() {
    if (!elRgbWarn || !elRgbMode) return;
    elRgbWarn.hidden = (elRgbMode.value !== "master_nobackup");
  }

  function setAspectLock(locked) {
    aspectLocked = !!locked;
    if (elBtnAspectLock) elBtnAspectLock.setAttribute("aria-pressed", aspectLocked ? "true" : "false");
    if (elLockIconClosed) elLockIconClosed.hidden = !aspectLocked;
    if (elLockIconOpen) elLockIconOpen.hidden = aspectLocked;
    if (elAspectLockLabel) elAspectLockLabel.textContent = aspectLocked ? "Lock Ratio" : "Free Stretch";
    updateResizeStatus();
  }

  function updateResizeStatus() {
    if (!elResizeStatus) return;
    var enabled = !!(elAutoResize && elAutoResize.checked);
    var tgtW = Math.max(1, toMm(elTrimW ? elTrimW.value : "5.5", currentUnit));
    var tgtH = Math.max(1, toMm(elTrimH ? elTrimH.value : "8.5", currentUnit));
    var srcW = sourceInfo.sourceTrimWMm || 0;
    var srcH = sourceInfo.sourceTrimHMm || 0;
    var hasSrc = (srcW > 1 && srcH > 1);
    var differs = hasSrc && (Math.abs(srcW - tgtW) > 0.3 || Math.abs(srcH - tgtH) > 0.3);

    if (elBtnAspectLock) {
      elBtnAspectLock.classList.toggle("is-muted", !enabled);
    }

    if (!enabled) {
      if (differs) {
        var sw = fromMm(srcW, currentUnit);
        var sh = fromMm(srcH, currentUnit);
        elResizeStatus.textContent = "Source " + sw + "×" + sh + " — enable Resize";
        elResizeStatus.setAttribute("data-state", "warn");
      } else {
        elResizeStatus.textContent = "100% Actual";
        elResizeStatus.removeAttribute("data-state");
      }
      return;
    }

    if (!hasSrc || !differs) {
      elResizeStatus.textContent = aspectLocked ? "Auto-Fit (Locked)" : "Auto-Stretch (Free)";
      elResizeStatus.setAttribute("data-state", "ok");
      return;
    }

    var rx = (tgtW / srcW) * 100;
    var ry = (tgtH / srcH) * 100;
    if (aspectLocked) {
      var u = Math.round(Math.min(rx, ry));
      elResizeStatus.textContent = "Fit " + u + "% (Locked)";
      elResizeStatus.setAttribute("data-state", "ok");
    } else {
      var diffPct = Math.abs(rx - ry);
      var rxR = Math.round(rx);
      var ryR = Math.round(ry);
      elResizeStatus.textContent = "Scale " + rxR + "%×" + ryR + "%" + (diffPct > 5 ? " ⚠" : "");
      elResizeStatus.setAttribute("data-state", diffPct > 5 ? "warn" : "ok");
    }
  }

  /* ========================================================================
   * 5. CONFIG & LIVE PREVIEW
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

  function getMarkOpts(plan) {
    var dMm = Math.max(0.7, toMm(elMarkDist ? elMarkDist.value : "0.16", currentUnit));
    return {
      enabled: true,
      centerPlus: elMkCenter ? elMkCenter.checked : true,
      bottomMid: elMkBotMid ? elMkBotMid.checked : true,
      formaLabel: elMkLabel ? elMkLabel.checked : true,
      colorBoxes: elMkColor ? elMkColor.checked : true,
      collation: !!(elMkCollation && elMkCollation.checked),
      topSideMid: elMkTopSide ? elMkTopSide.checked : false,
      outerCuts: elMkOuter ? elMkOuter.checked : false,
      colorPos: elColorPos ? elColorPos.value : "4corners",
      marksInk: elMarksInk ? elMarksInk.value : "auto",
      markOffsetPt: (plan && typeof plan.markOffsetPt === "number") ? plan.markOffsetPt : MathEngine.mmToPt(dMm),
      pressInfo: elPressNotes ? elPressNotes.value : "",
      jobName: (elJobName && elJobName.value.trim()) ? elJobName.value.trim() : ""
    };
  }

  function syncAutoStartForma() {
    if (manualStartForma || !elStartNum) return;
    var sp = Math.max(1, parseInt(elStartPage ? elStartPage.value : "1", 10) || 1);
    var ppf = (currentLayout === "2x2") ? 8 : ((currentLayout === "1x2") ? 4 : 16);
    elStartNum.value = String(Math.floor((sp - 1) / ppf) + 1);
  }

  function buildPlan() {
    var totalPgs = Math.max(1, parseInt(elPageCount ? elPageCount.value : "16", 10) || 16);
    var sp = Math.max(1, parseInt(elStartPage ? elStartPage.value : "1", 10) || 1);
    var ep = Math.max(sp, parseInt(elEndPage ? elEndPage.value : String(totalPgs), 10) || totalPgs);
    if (ep > totalPgs) ep = totalPgs;
    var startF = Math.max(1, parseInt(elStartNum ? elStartNum.value : "1", 10) || 1);

    return MathEngine.buildBookCtpPlan({
      layout: currentLayout,
      direction: currentDirection,
      trimWMm: Math.max(10, toMm(elTrimW ? elTrimW.value : "5.5", currentUnit)),
      trimHMm: Math.max(10, toMm(elTrimH ? elTrimH.value : "8.5", currentUnit)),
      spineGapMm: Math.max(0, toMm(elGapSpine ? elGapSpine.value : "0", currentUnit)),
      midGapHMm: Math.max(0, toMm(elGapMid ? elGapMid.value : "0", currentUnit)),
      rowGapVMm: Math.max(0, toMm(elGapRow ? elGapRow.value : "0", currentUnit)),
      markOffsetMm: Math.max(0.7, toMm(elMarkDist ? elMarkDist.value : "0.16", currentUnit)),
      sheetGapMm: Math.max(5, toMm(elGapSheet ? elGapSheet.value : "1.32", currentUnit)),
      colorPos: elColorPos ? elColorPos.value : "4corners",
      outerCuts: !!(elMkOuter && elMkOuter.checked),
      topSideMid: !!(elMkTopSide && elMkTopSide.checked),
      totalSourcePages: totalPgs,
      startPage: sp,
      endPage: ep,
      startFormaNum: startF
    });
  }

  function snapshotSettings() {
    return {
      layout: currentLayout,
      direction: currentDirection,
      unit: currentUnit,
      w: parseFloat(elTrimW ? elTrimW.value : "5.5") || 5.5,
      h: parseFloat(elTrimH ? elTrimH.value : "8.5") || 8.5,
      spine: parseFloat(elGapSpine ? elGapSpine.value : "0") || 0,
      mid: parseFloat(elGapMid ? elGapMid.value : "0") || 0,
      row: parseFloat(elGapRow ? elGapRow.value : "0") || 0,
      markDist: parseFloat(elMarkDist ? elMarkDist.value : "0.16") || 0.16,
      sheetGap: parseFloat(elGapSheet ? elGapSheet.value : "1.32") || 1.32,
      colorMode: currentColorMode,
      colorPos: elColorPos ? elColorPos.value : "4corners",
      marksInk: elMarksInk ? elMarksInk.value : "auto",
      centerPlus: elMkCenter ? elMkCenter.checked : true,
      botMid: elMkBotMid ? elMkBotMid.checked : true,
      formaLabel: elMkLabel ? elMkLabel.checked : true,
      colorBox: elMkColor ? elMkColor.checked : true,
      collate: !!(elMkCollation && elMkCollation.checked),
      topSide: !!(elMkTopSide && elMkTopSide.checked),
      outerCut: !!(elMkOuter && elMkOuter.checked),
      pressInfo: elPressNotes ? elPressNotes.value : "",
      unlink: elUnlinkAssets ? elUnlinkAssets.checked : true,
      outline: elOutlineFonts ? elOutlineFonts.checked : true,
      expand: elExpandApp ? elExpandApp.checked : true,
      delGuides: elRemoveGuides ? elRemoveGuides.checked : true,
      twoSheetAbs: elTwoSheetAbs ? elTwoSheetAbs.checked : true,
      rgbMode: elRgbMode ? elRgbMode.value : "output_only",
      saveFormat: elSaveFormat ? elSaveFormat.value : "ai",
      autoResize: !!(elAutoResize && elAutoResize.checked),
      lockAspect: aspectLocked
    };
  }

  function applySettingsSnapshot(s, keepSize) {
    if (!s) return;
    if (s.unit && s.unit !== currentUnit) {
      currentUnit = s.unit;
      if (elUnit) { elUnit.value = s.unit; if (elUnit._syncCustomTrigger) elUnit._syncCustomTrigger(); }
    }
    if (!keepSize) {
      if (s.w != null && elTrimW) elTrimW.value = String(s.w);
      if (s.h != null && elTrimH) elTrimH.value = String(s.h);
    }
    if (s.spine != null && elGapSpine) elGapSpine.value = String(s.spine);
    if (s.mid != null && elGapMid) elGapMid.value = String(s.mid);
    if (s.row != null && elGapRow) elGapRow.value = String(s.row);
    if (s.markDist != null && elMarkDist) elMarkDist.value = String(s.markDist);
    if (s.sheetGap != null && elGapSheet) elGapSheet.value = String(s.sheetGap);
    if (s.colorPos && elColorPos) { elColorPos.value = s.colorPos; if (elColorPos._syncCustomTrigger) elColorPos._syncCustomTrigger(); }
    if (s.marksInk && elMarksInk) { elMarksInk.value = s.marksInk; if (elMarksInk._syncCustomTrigger) elMarksInk._syncCustomTrigger(); }
    if (s.centerPlus != null && elMkCenter) elMkCenter.checked = !!s.centerPlus;
    if (s.botMid != null && elMkBotMid) elMkBotMid.checked = !!s.botMid;
    if (s.formaLabel != null && elMkLabel) elMkLabel.checked = !!s.formaLabel;
    if (s.colorBox != null && elMkColor) elMkColor.checked = !!s.colorBox;
    if (s.collate != null && elMkCollation) elMkCollation.checked = !!s.collate;
    if (s.topSide != null && elMkTopSide) elMkTopSide.checked = !!s.topSide;
    if (s.outerCut != null && elMkOuter) elMkOuter.checked = !!s.outerCut;
    if (s.pressInfo != null && elPressNotes) elPressNotes.value = String(s.pressInfo);
    if (s.unlink != null && elUnlinkAssets) elUnlinkAssets.checked = !!s.unlink;
    if (s.outline != null && elOutlineFonts) elOutlineFonts.checked = !!s.outline;
    if (s.expand != null && elExpandApp) elExpandApp.checked = !!s.expand;
    if (s.delGuides != null && elRemoveGuides) elRemoveGuides.checked = !!s.delGuides;
    if (s.twoSheetAbs != null && elTwoSheetAbs) elTwoSheetAbs.checked = !!s.twoSheetAbs;
    if (s.rgbMode && elRgbMode) { elRgbMode.value = s.rgbMode; if (elRgbMode._syncCustomTrigger) elRgbMode._syncCustomTrigger(); syncRgbWarn(); }
    if (s.saveFormat && elSaveFormat) { elSaveFormat.value = s.saveFormat; if (elSaveFormat._syncCustomTrigger) elSaveFormat._syncCustomTrigger(); }
    if (s.autoResize != null && elAutoResize) elAutoResize.checked = !!s.autoResize;
    if (s.lockAspect != null) setAspectLock(!!s.lockAspect);
    if (s.layout) setLayout(s.layout);
    if (s.direction) setDirection(s.direction);
    if (s.colorMode) setColorMode(s.colorMode, true);
  }

  function saveLastSettings() {
    try { localStorage.setItem(STORAGE_LAST_KEY, JSON.stringify(snapshotSettings())); } catch (e) {}
  }

  function getCustomPresets() {
    try {
      var raw = localStorage.getItem(STORAGE_PRESETS_KEY);
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr)) return arr;
      }
    } catch (e) {}
    return [];
  }

  function refreshShopPresets(selectedId) {
    if (!elShopPreset) return;
    var list = BUILTIN_PRESETS.concat(getCustomPresets());
    elShopPreset.innerHTML = '<option value="">Shop Presets…</option>';
    list.forEach(function (pr) {
      var o = document.createElement("option");
      o.value = pr.id;
      o.textContent = (pr.builtin ? "" : "★ ") + pr.name;
      elShopPreset.appendChild(o);
    });
    if (selectedId) elShopPreset.value = selectedId;
    if (elShopPreset._syncCustomTrigger) elShopPreset._syncCustomTrigger();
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
        var dispF = currentPlan.startFormaNum + (f - 1);
        var fStart = currentPlan.startPage + (f - 1) * currentPlan.pagesPerForma;
        var fEnd = Math.min(currentPlan.endPage, fStart + currentPlan.pagesPerForma - 1);
        var opt = document.createElement("option");
        opt.value = String(f);
        opt.textContent = "Forma " + dispF + " (Pgs " + fStart + "-" + fEnd + ")";
        elPreviewIndex.appendChild(opt);
      }
      previewFormaNum = (prev >= 1 && prev <= currentPlan.totalFormas) ? prev : 1;
      elPreviewIndex.value = String(previewFormaNum);
      if (elPreviewIndex._syncCustomTrigger) elPreviewIndex._syncCustomTrigger();
    }

    if (elSheetDim) {
      var shW = fromMm(MathEngine.ptToMm(currentPlan.sheetW), currentUnit);
      var shH = fromMm(MathEngine.ptToMm(currentPlan.sheetH), currentUnit);
      var fullW = fromMm(MathEngine.ptToMm(currentPlan.fullSheetWPt), currentUnit);
      var fullH = fromMm(MathEngine.ptToMm(currentPlan.fullSheetHPt), currentUnit);
      elSheetDim.textContent = "Sheet: " + shW + "×" + shH + " " + currentUnit;
      elSheetDim.setAttribute("data-tip", "Artwork Sheet A/B: " + shW + " × " + shH + " " + currentUnit + " | With marks: " + fullW + " × " + fullH + " " + currentUnit);
    }

    if (elSummary) {
      var colTag = (currentColorMode === "k1") ? "1C Gray" : (currentColorMode === "auto" ? "Auto" : (currentColorMode === "custom" ? "Custom" : "CMYK"));
      var blk = currentPlan.blanksOnLastForma > 0 ? (" · +" + currentPlan.blanksOnLastForma + " blk") : "";
      var abTag = (elTwoSheetAbs && elTwoSheetAbs.checked) ? " · 2 ABs" : "";
      var gapTag = currentPlan.sheetGapAutoExpanded ? " · A↔B auto" : "";
      elSummary.textContent = currentPlan.totalFormas + " Forma" + (currentPlan.totalFormas === 1 ? "" : "s") +
        " · " + currentPlan.activePageCount + "p · " + currentPlan.layout + " · " + colTag + abTag + blk + gapTag;
    }

    if (elPreviewBox) {
      Preview.renderBookCtpSvg(elPreviewBox, currentPlan, {
        formaNum: previewFormaNum,
        displayFormaNum: currentPlan.startFormaNum + (previewFormaNum - 1),
        twoSheetArtboards: elTwoSheetAbs ? elTwoSheetAbs.checked : true,
        marks: getMarkOpts(currentPlan),
        colorOpts: getColorOpts(),
        detectedPlates: sourceInfo.detectedPlates
      });
    }
    updateResizeStatus();
    saveLastSettings();
  }

  /* ========================================================================
   * 6. SOURCE INSPECTION (OPEN .AI LIST + STREAMING PDF / EPS)
   * ====================================================================== */
  function populateOpenDocs(openDocs, selectedName) {
    if (!elAiDoc) return;
    elAiDoc.innerHTML = "";
    if (!openDocs || openDocs.length === 0) {
      var emptyOpt = document.createElement("option");
      emptyOpt.value = "";
      emptyOpt.textContent = "No open .ai";
      elAiDoc.appendChild(emptyOpt);
    } else {
      openDocs.forEach(function (d) {
        var opt = document.createElement("option");
        opt.value = d.name;
        opt.textContent = d.name + " (" + d.pageCount + "p)";
        elAiDoc.appendChild(opt);
      });
      if (selectedName) elAiDoc.value = selectedName;
    }
    if (elAiDoc._syncCustomTrigger) elAiDoc._syncCustomTrigger();
    syncAiDocSelector();
  }

  function inspectActiveAi(silent, requestedDocName) {
    var onInsp = function (res) {
      if (!res || !res.data) {
        populateOpenDocs([], "");
        return;
      }
      var d = res.data;
      sourceInfo.openDocs = d.openDocs || [];
      if (d.templateDocName) activeTemplateDocName = d.templateDocName;

      if (d.isSetupDoc) {
        populateOpenDocs(sourceInfo.openDocs, "");
        if (elSrcBadge) elSrcBadge.textContent = "Template active (" + d.docName + ") — open a source .ai or pick PDF";
        renderCheckMessage("Open a source .ai document to check", "");
        return;
      }

      sourceInfo.docName = d.docName || "";
      sourceInfo.docFolder = d.docFolder || "";
      sourceInfo.pageCount = d.pageCount || 16;
      sourceInfo.sourceTrimWMm = d.trimWMm || 0;
      sourceInfo.sourceTrimHMm = d.trimHMm || 0;
      sourceInfo.detectedPlates = d.detectedPlates || null;
      populateOpenDocs(sourceInfo.openDocs, sourceInfo.docName);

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
      // Keep user's target W × H if Auto-Resize is already enabled; otherwise auto-adopt source size
      var keepTargetSize = !!(elAutoResize && elAutoResize.checked);
      if (!keepTargetSize) {
        if (elTrimW) elTrimW.value = String(fromMm(d.trimWMm, currentUnit));
        if (elTrimH) elTrimH.value = String(fromMm(d.trimHMm, currentUnit));
      }
      if (elPageCount) elPageCount.value = String(d.pageCount);
      if (elStartPage) elStartPage.value = "1";
      if (elEndPage) elEndPage.value = String(d.pageCount);
      var cleanJob = sourceInfo.docName.replace(/\.[^.]+$/, "");
      if (elJobName) elJobName.value = cleanJob;
      if (sourceInfo.docFolder) suggestOutputFolder(sourceInfo.docFolder, cleanJob, false);

      if (elSrcBadge) {
        elSrcBadge.textContent = d.docName + " · " + d.pageCount + "p · " +
          fromMm(d.trimWMm, currentUnit) + "×" + fromMm(d.trimHMm, currentUnit) + " " + currentUnit;
      }
      // Keep single active .ai synced in sourceParts unless user explicitly queued multiple .ai parts
      var aiParts = sourceParts.filter(function (p) { return p.type === "ai"; });
      if (aiParts.length <= 1) {
        sourceParts = sourceParts.filter(function (p) { return p.type !== "ai"; });
        sourceParts.push({ type: "ai", docName: d.docName, name: d.docName, pageCount: d.pageCount });
      }
      renderSourceParts();
      if (elOnlySingle && elOnlySingle.checked) syncOnlySingleFormaRange();
      updatePreview();
      runPreplateCheck(true);
    };
    if (silent) {
      evalHostBg("Artis_Forma_inspectSource", [requestedDocName || ""], onInsp);
    } else {
      evalHost("Artis_Forma_inspectSource", [requestedDocName || ""], elBtnInspect, onInsp, false);
    }
  }

  function syncOnlySingleFormaRange() {
    if (!elOnlySingle || !elOnlySingle.checked) return;
    var ppf = (currentLayout === "2x2") ? 8 : ((currentLayout === "1x2") ? 4 : 16);
    var fNum = Math.max(1, parseInt(elStartNum ? elStartNum.value : "1", 10) || 1);
    var totalP = Math.max(1, parseInt(elPageCount ? elPageCount.value : "16", 10) || 16);
    var fromPg = Math.min(totalP, (fNum - 1) * ppf + 1);
    var toPg = Math.min(totalP, fNum * ppf);
    if (elStartPage) elStartPage.value = String(fromPg);
    if (elEndPage) elEndPage.value = String(toPg);
  }

  function renderSourceParts() {
    if (!elPartsBar) return;
    var sameType = sourceParts.filter(function (p) { return p.type === currentSourceType; });
    if (sameType.length <= 1) {
      elPartsBar.hidden = true;
      elPartsBar.innerHTML = "";
      return;
    }
    elPartsBar.hidden = false;
    elPartsBar.innerHTML = "";
    var totalP = 0;
    sameType.forEach(function (pt, idx) {
      totalP += (pt.pageCount || 0);
      var chip = document.createElement("span");
      chip.className = "preflight-chip forma-part-chip";
      var lbl = document.createElement("span");
      lbl.textContent = (idx + 1) + ". " + pt.name + " (" + pt.pageCount + "p)";
      chip.appendChild(lbl);
      if (idx > 0) {
        var up = document.createElement("button");
        up.type = "button";
        up.className = "preflight-chip-btn";
        up.textContent = "↑";
        up.setAttribute("aria-label", "Move part up");
        up.addEventListener("click", function () {
          var prev = sameType[idx - 1];
          var aIdx = sourceParts.indexOf(pt);
          var bIdx = sourceParts.indexOf(prev);
          if (aIdx >= 0 && bIdx >= 0) {
            sourceParts[aIdx] = prev;
            sourceParts[bIdx] = pt;
            syncFromSourceParts();
          }
        });
        chip.appendChild(up);
      }
      var rm = document.createElement("button");
      rm.type = "button";
      rm.className = "preflight-chip-btn";
      rm.textContent = "×";
      rm.setAttribute("aria-label", "Remove part");
      rm.addEventListener("click", function () {
        var rIdx = sourceParts.indexOf(pt);
        if (rIdx >= 0) sourceParts.splice(rIdx, 1);
        syncFromSourceParts();
      });
      chip.appendChild(rm);
      elPartsBar.appendChild(chip);
    });
    var totTag = document.createElement("span");
    totTag.className = "swatch-tag";
    totTag.textContent = "Total: " + totalP + "p continuous";
    elPartsBar.appendChild(totTag);
  }

  function syncFromSourceParts() {
    var sameType = sourceParts.filter(function (p) { return p.type === currentSourceType; });
    renderSourceParts();
    if (sameType.length === 0) return;
    var totalP = 0;
    for (var i = 0; i < sameType.length; i++) totalP += (sameType[i].pageCount || 0);
    sourceInfo.pageCount = totalP;
    if (sameType[0].type === "pdf") sourceInfo.pdfPath = sameType[0].path;
    else sourceInfo.docName = sameType[0].docName;
    if (elPageCount) elPageCount.value = String(totalP);
    if (elOnlySingle && elOnlySingle.checked) {
      syncOnlySingleFormaRange();
    } else {
      if (elStartPage) elStartPage.value = "1";
      if (elEndPage) elEndPage.value = String(totalP);
    }
    if (elSrcBadge) {
      if (sameType.length > 1) {
        elSrcBadge.textContent = sameType.length + " Parts queued · " + totalP + " continuous pages";
      } else {
        elSrcBadge.textContent = sameType[0].name + " · " + totalP + "p";
      }
    }
    updatePreview();
  }

  function handlePickedFiles(fileList, append) {
    if (!fileList || fileList.length === 0) return;
    var nr = getNodeRequire();
    var added = [];
    var firstInfo = null;
    for (var i = 0; i < fileList.length; i++) {
      var file = fileList[i];
      if (!file) continue;
      var fPath = file.path || file.name;
      var info = null;
      if (nr && FileInspector) {
        try { info = FileInspector.inspectExternalFile(nr("fs"), nr("zlib"), fPath); } catch (e) {}
      }
      if (info && info.format === "eps") {
        showToast("Skipped EPS (" + file.name + ") — use multi-page PDF or Active .ai.", "warn");
        continue;
      }
      var pCnt = (info && info.pageCount > 0) ? info.pageCount : 16;
      added.push({ type: "pdf", path: fPath, name: file.name, pageCount: pCnt, info: info });
      if (!firstInfo && info && info.pageCount > 0) firstInfo = info;
    }
    if (added.length === 0) return;

    if (!append) {
      sourceParts = sourceParts.filter(function (p) { return p.type !== "pdf"; });
    }
    added.forEach(function (a) { sourceParts.push(a); });

    var firstFile = added[0];
    if (!append) {
      sourceInfo.pdfPath = firstFile.path;
      var cleanJob = firstFile.name.replace(/\.[^.]+$/, "");
      if (elJobName) elJobName.value = cleanJob;
      if (firstInfo) {
        sourceInfo.sourceTrimWMm = firstInfo.trimWMm || 0;
        sourceInfo.sourceTrimHMm = firstInfo.trimHMm || 0;
        var keepTargetPdf = !!(elAutoResize && elAutoResize.checked);
        if (!keepTargetPdf) {
          if (elTrimW) elTrimW.value = String(fromMm(firstInfo.trimWMm, currentUnit));
          if (elTrimH) elTrimH.value = String(fromMm(firstInfo.trimHMm, currentUnit));
        }
        var wDisp = fromMm(firstInfo.trimWMm, currentUnit);
        var hDisp = fromMm(firstInfo.trimHMm, currentUnit);
        if (firstInfo.warnings && firstInfo.warnings.length > 0) {
          renderCheckMessage("⚠ " + firstInfo.warnings[0], "is-warn");
        } else {
          renderCheckMessage("✓ PDF ready (" + wDisp + "×" + hDisp + " " + currentUnit + ") · Fonts must be installed to Outline", "is-ok");
        }
      }
      if (nr) {
        try { suggestOutputFolder(nr("path").dirname(firstFile.path), cleanJob, true); } catch (eDir) {}
      }
    }

    syncFromSourceParts();
    var pdfParts = sourceParts.filter(function (p) { return p.type === "pdf"; });
    var totPdf = pdfParts.reduce(function (s, p) { return s + p.pageCount; }, 0);
    showToast(pdfParts.length > 1
      ? ("Queued " + pdfParts.length + " PDF parts (" + totPdf + " continuous pages)")
      : ("Loaded " + firstFile.name + " (" + firstFile.pageCount + " pages)"), "ok");
  }

  /* ========================================================================
   * 7. OPTIONAL MASTER RGB->CMYK PRE-PASS (PHOTOSHOP ICC WITH/WITHOUT BACKUP)
   * ====================================================================== */
  function maybeConvertMasterRgbThen(nextFn) {
    var rgbMode = elRgbMode ? elRgbMode.value : "output_only";
    if (currentSourceType !== "ai" || currentColorMode === "k1" ||
        (rgbMode !== "master_backup" && rgbMode !== "master_nobackup")) {
      nextFn();
      return;
    }

    var skipBackup = (rgbMode === "master_nobackup");
    if (elProgress) elProgress.textContent = "Scanning source RGB links…";

    evalHost("Artis_CmykAssets_listPaths", [sourceInfo.docName], null, function (pathRes) {
      var paths = (pathRes && pathRes.data && pathRes.data.paths) ? pathRes.data.paths : [];
      var preScanned = inspectLinkedHeaders(paths);
      evalHost("Artis_CmykAssets_prepare", [preScanned, {
        docName: sourceInfo.docName,
        skipRgbBackup: skipBackup,
        skipEmbeddedCmykPrompt: true
      }], null, function (prepRes) {
        if (!prepRes || !prepRes.ok) {
          if (elProgress) elProgress.textContent = "";
          showToast((prepRes && prepRes.message) ? prepRes.message : "Master RGB->CMYK failed.", "error");
          return;
        }
        var total = (prepRes.data && prepRes.data.total) ? prepRes.data.total : 0;
        if (total === 0) {
          nextFn();
          return;
        }
        var idx = 0;
        function processNextImg() {
          if (cancelRequested || idx >= total) {
            evalHost("Artis_CmykAssets_finalize", [cancelRequested], null, function () {
              if (!cancelRequested) nextFn();
              else if (elProgress) elProgress.textContent = "";
            }, true);
            return;
          }
          if (elProgress) elProgress.textContent = "Converting RGB→CMYK " + (idx + 1) + "/" + total + "…";
          evalHost("Artis_CmykAssets_processOne", [idx++], null, function () {
            setTimeout(processNextImg, 20);
          }, true);
        }
        processNextImg();
      }, true);
    }, true);
  }

  /* ========================================================================
   * 8. STEP 1 (SETUP), STEP 2 (PLACE & SAVE) & ALL-IN-ONE RUNNERS
   * ====================================================================== */
  function runStep1(callback) {
    currentPlan = buildPlan();
    var payload = {
      plan: currentPlan,
      marks: getMarkOpts(currentPlan),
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

  function checkMissingLinkSafetyGate() {
    if (currentSourceType !== "ai") return true;
    var missing = sourceInfo.lastMissingNames || [];
    if (missing.length === 0) return true;
    var listTxt = missing.slice(0, 5).join(", ") + (missing.length > 5 ? "…" : "");
    showToast("Missing link(s) detected: " + listTxt, "error");
    return window.confirm(
      "PRE-PLATE WARNING: " + missing.length + " missing linked file(s) found in " + sourceInfo.docName + ":\n\n" +
      listTxt + "\n\nMissing links cannot be embedded for CTP.\nClick Cancel to relink first, or OK to continue anyway."
    );
  }

  function runStep2(explicitTemplateName, skipLinkCheck) {
    currentPlan = buildPlan();
    if (currentSourceType === "pdf" && !sourceInfo.pdfPath) {
      showToast("Pick a PDF file first.", "error");
      if (elPdfFile) elPdfFile.click();
      return;
    }
    if (currentSourceType === "ai" && !sourceInfo.docName) {
      showToast("Select an open .ai document (click Read Doc) first.", "error");
      return;
    }
    if (!skipLinkCheck && !checkMissingLinkSafetyGate()) return;

    ensureSaveFolderThen(function (saveFolder) {
      cancelRequested = false;
      if (elBtnCancel) elBtnCancel.disabled = false;

      maybeConvertMasterRgbThen(function () {
        var saveFormat = elSaveFormat ? elSaveFormat.value : "ai";
        var jobName = (elJobName && elJobName.value.trim()) ? elJobName.value.trim() : "Forma";
        var activeParts = sourceParts.filter(function (p) { return p.type === currentSourceType; }).map(function (p) {
          return { type: p.type, path: p.path || "", docName: p.docName || "", name: p.name || "", pageCount: p.pageCount || 0 };
        });
        var prepOpts = {
          templateDocName: explicitTemplateName || activeTemplateDocName || "",
          sourceType: currentSourceType,
          sourceDocName: sourceInfo.docName,
          pdfPath: sourceInfo.pdfPath,
          sourceParts: activeParts,
          saveFolder: saveFolder,
          saveFormat: saveFormat,
          jobName: jobName,
          unlinkAssets: elUnlinkAssets ? elUnlinkAssets.checked : true,
          outlineFonts: elOutlineFonts ? elOutlineFonts.checked : true,
          expandAppearance: elExpandApp ? elExpandApp.checked : true,
          removePageNumbers: elRemoveGuides ? elRemoveGuides.checked : true,
          twoSheetArtboards: elTwoSheetAbs ? elTwoSheetAbs.checked : true,
          autoResize: !!(elAutoResize && elAutoResize.checked),
          lockAspect: aspectLocked,
          rgbMode: elRgbMode ? elRgbMode.value : "output_only",
          colorOpts: getColorOpts(),
          marks: getMarkOpts(currentPlan),
          plan: {
            sheetA: currentPlan.sheetA,
            sheetB: currentPlan.sheetB,
            spineCollation: currentPlan.spineCollation,
            origWPt: currentPlan.origWPt,
            origHPt: currentPlan.origHPt
          }
        };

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

          var queue = [];
          if (saveFormat === "open") {
            queue.push(Math.min(previewFormaNum, totalFormas));
          } else if (elOnlySingle && elOnlySingle.checked) {
            queue.push(1);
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
                  var hasWarns = (finRes.warnings && finRes.warnings.length > 0);
                  var level = cancelRequested ? "warn" : (hasWarns ? "warn" : "ok");
                  var text = hasWarns ? (finRes.message + " (" + finRes.warnings[0] + ")") : finRes.message;
                  if (outDir && saveFormat !== "open" && !cancelRequested) {
                    showToast(text, level, {
                      action: { label: "Open Folder", onClick: function () { openFolderInOS(outDir); } }
                    });
                  } else {
                    showToast(text, level);
                  }
                }
              }, true);
              return;
            }

            var fNum = queue[qIdx++];
            var dispF = currentPlan.startFormaNum + (fNum - 1);
            var isLast = (qIdx >= queue.length);
            if (elProgress) {
              elProgress.textContent = "Forma " + dispF + " (" + fNum + "/" + totalFormas + ")" +
                (currentColorMode === "k1" ? " Gray + Outline…" : " Unlink + Outline + Save…");
            }

            evalHost("Artis_Forma_runSingleForma", [{
              token: token,
              formaNum: fNum,
              displayFormaNum: dispF,
              totalFormas: totalFormas,
              startPage: currentPlan.startPage,
              endPage: currentPlan.endPage,
              clearAfterSave: !isLast
            }], null, function (stepRes) {
              if (!stepRes || !stepRes.ok) cancelRequested = true;
              setTimeout(nextForma, 20);
            }, true);
          }
          nextForma();
        }, false);
      });
    });
  }

  function runAllInOne() {
    if (currentSourceType === "pdf" && !sourceInfo.pdfPath) {
      showToast("Pick a PDF file first.", "error");
      if (elPdfFile) elPdfFile.click();
      return;
    }
    if (currentSourceType === "ai" && !sourceInfo.docName) {
      inspectActiveAi(false, "");
      showToast("Loading open .ai document — click All-in-One again once loaded.", "warn");
      return;
    }
    if (!checkMissingLinkSafetyGate()) return;
    ensureSaveFolderThen(function (saveFolder) {
      if (saveFolder && elSaveFolder) elSaveFolder.value = saveFolder;
      runStep1(function (ok, res) {
        if (!ok) {
          showToast((res && res.message) ? res.message : "Step 1 failed.", "error");
          return;
        }
        var docName = (res && res.data && res.data.docName) ? res.data.docName : activeTemplateDocName;
        runStep2(docName, true);
      });
    });
  }

  /* ========================================================================
   * 9. EVENT BINDING
   * ====================================================================== */
  layoutBtns.forEach(function (b) {
    b.addEventListener("click", function () {
      setLayout(b.getAttribute("data-ctp-layout"));
      syncAutoStartForma();
      updatePreview();
    });
  });

  if (elShopPreset) {
    elShopPreset.addEventListener("change", function () {
      var id = elShopPreset.value;
      if (!id) return;
      var all = BUILTIN_PRESETS.concat(getCustomPresets());
      for (var i = 0; i < all.length; i++) {
        if (all[i].id === id) {
          applySettingsSnapshot(all[i].data, false);
          updatePreview();
          showToast("Loaded preset: " + all[i].name, "ok");
          break;
        }
      }
    });
  }
  if (elBtnPresetSave) {
    elBtnPresetSave.addEventListener("click", function () {
      var name = window.prompt("Preset name (e.g. Bangla Book 16p):");
      if (!name || !name.trim()) return;
      var list = getCustomPresets();
      var id = "u_" + Date.now();
      list.push({ id: id, name: name.trim(), builtin: false, data: snapshotSettings() });
      try { localStorage.setItem(STORAGE_PRESETS_KEY, JSON.stringify(list)); } catch (e) {}
      refreshShopPresets(id);
      showToast("Saved preset: " + name.trim(), "ok");
    });
  }
  if (elBtnPresetDel) {
    elBtnPresetDel.addEventListener("click", function () {
      var id = elShopPreset ? elShopPreset.value : "";
      if (!id || id.indexOf("_") === 0) {
        showToast("Select a custom (★) preset to delete.", "warn");
        return;
      }
      var list = getCustomPresets().filter(function (p) { return p.id !== id; });
      try { localStorage.setItem(STORAGE_PRESETS_KEY, JSON.stringify(list)); } catch (e) {}
      refreshShopPresets("");
      showToast("Deleted custom preset.", "ok");
    });
  }
  dirBtns.forEach(function (b) {
    b.addEventListener("click", function () { setDirection(b.getAttribute("data-ctp-dir")); });
  });
  srcBtns.forEach(function (b) {
    b.addEventListener("click", function () { setSourceType(b.getAttribute("data-ctp-src"), true); });
  });
  colorBtns.forEach(function (b) {
    b.addEventListener("click", function () { setColorMode(b.getAttribute("data-ctp-color"), false); });
  });

  if (elBtnCheck) elBtnCheck.addEventListener("click", function () { runPreplateCheck(false); });
  if (elBtnFixSafe) {
    elBtnFixSafe.addEventListener("click", function () {
      if (!sourceInfo.docName) return;
      evalHost("Artis_Forma_fixCheckSafe", [sourceInfo.docName], elBtnFixSafe, function (res) {
        if (res && res.ok) runPreplateCheck(true);
      }, false);
    });
  }

  if (elAiDoc) {
    elAiDoc.addEventListener("change", function () {
      if (elAiDoc.value) inspectActiveAi(false, elAiDoc.value);
    });
  }

  if (elBtnInspect) {
    elBtnInspect.addEventListener("click", function () {
      if (currentSourceType === "pdf") {
        pdfPickAppendMode = false;
        if (elPdfFile) elPdfFile.click();
      } else {
        sourceParts = sourceParts.filter(function (p) { return p.type !== "ai"; });
        inspectActiveAi(false, elAiDoc ? elAiDoc.value : "");
      }
    });
  }

  if (elBtnAddPart) {
    elBtnAddPart.addEventListener("click", function () {
      if (currentSourceType === "pdf") {
        pdfPickAppendMode = true;
        if (elPdfFile) elPdfFile.click();
      } else {
        var selName = elAiDoc ? elAiDoc.value : "";
        var matchDoc = null;
        for (var i = 0; i < (sourceInfo.openDocs || []).length; i++) {
          if (sourceInfo.openDocs[i].name === selName) { matchDoc = sourceInfo.openDocs[i]; break; }
        }
        if (!matchDoc) {
          showToast("Select another open .ai document in the dropdown first, then click + Part.", "warn");
          return;
        }
        sourceParts.push({ type: "ai", docName: matchDoc.name, name: matchDoc.name, pageCount: matchDoc.pageCount || 1 });
        syncFromSourceParts();
        showToast("Added " + matchDoc.name + " (" + matchDoc.pageCount + "p) to book queue.", "ok");
      }
    });
  }

  if (elPdfFile) {
    elPdfFile.addEventListener("change", function () {
      if (elPdfFile.files && elPdfFile.files.length > 0) {
        handlePickedFiles(elPdfFile.files, pdfPickAppendMode);
      }
      pdfPickAppendMode = false;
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

  if (elStartPage) {
    elStartPage.addEventListener("input", function () {
      manualStartForma = false;
      syncAutoStartForma();
      scheduleUpdate();
    });
  }
  if (elStartNum) {
    elStartNum.addEventListener("input", function () {
      manualStartForma = true;
      if (elOnlySingle && elOnlySingle.checked) syncOnlySingleFormaRange();
      scheduleUpdate();
    });
  }
  if (elOnlySingle) {
    elOnlySingle.addEventListener("change", function () {
      if (elOnlySingle.checked) {
        syncOnlySingleFormaRange();
      } else {
        if (elStartPage) elStartPage.value = "1";
        if (elEndPage) elEndPage.value = String(parseInt(elPageCount ? elPageCount.value : "16", 10) || 16);
      }
      updatePreview();
    });
  }

  var liveInputs = [
    elTrimW, elTrimH, elEndPage, elJobName,
    elGapSpine, elGapMid, elGapRow, elMarkDist, elGapSheet, elPressNotes
  ];
  liveInputs.forEach(function (el) {
    if (!el) return;
    el.addEventListener("input", scheduleUpdate);
    el.addEventListener("change", updatePreview);
  });

  var liveChecks = [
    elColorPos, elMarksInk, elInkC, elInkM, elInkY, elInkK,
    elMkCenter, elMkBotMid, elMkLabel, elMkColor, elMkCollation, elMkTopSide, elMkOuter,
    elUnlinkAssets, elOutlineFonts, elExpandApp, elRemoveGuides, elTwoSheetAbs, elSaveFormat
  ];
  liveChecks.forEach(function (el) {
    if (!el) return;
    el.addEventListener("change", updatePreview);
  });

  if (elRgbMode) elRgbMode.addEventListener("change", syncRgbWarn);

  if (elAutoResize) {
    elAutoResize.addEventListener("change", updateResizeStatus);
  }
  if (elBtnAspectLock) {
    elBtnAspectLock.addEventListener("click", function () {
      if (elAutoResize && !elAutoResize.checked) {
        elAutoResize.checked = true;
      }
      setAspectLock(!aspectLocked);
    });
  }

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
   * 10. INIT & POPUP REFRESH HOOK (AUTO-INSPECTS & RUNS PRE-PLATE CHECK!)
   * ====================================================================== */
  window.ArtisFormaRefresh = function () {
    if (currentSourceType === "ai") inspectActiveAi(true, "");
    updatePreview();
  };

  setLayout("2x4");
  setDirection("ltr");
  setSourceType("ai", false);
  setColorMode("cmyk", true);
  setAspectLock(true);
  var DEFAULT_FORMA_SNAPSHOT = snapshotSettings();
  refreshShopPresets("");
  try {
    var savedLast = localStorage.getItem(STORAGE_LAST_KEY);
    if (savedLast) applySettingsSnapshot(JSON.parse(savedLast), false);
  } catch (eRest) {}
  if (typeof bridge.registerTabReset === "function") {
    bridge.registerTabReset("forma", function () {
      userPickedUnit = false;
      try { localStorage.removeItem(STORAGE_LAST_KEY); } catch (e) {}
      applySettingsSnapshot(DEFAULT_FORMA_SNAPSHOT, false);
      if (elOnlySingle) elOnlySingle.checked = false;
      if (elStartNum) elStartNum.value = "1";
      if (elStartPage) elStartPage.value = "1";
      if (elEndPage) elEndPage.value = String(sourceInfo.pageCount || 16);
      syncRgbWarn();
      updatePreview();
      showToast("Restored Forma defaults", "idle");
    });
  }
  syncRgbWarn();
  updatePreview();
})();
