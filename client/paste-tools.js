/* ============================================================================
 * ARTIS — SMART PASTE IN PLACE TO ARTBOARDS UI CONTROLLER
 *
 * Features:
 *   - Target scopes: All, Odd, Even, Range (with Odd/Even filter), Manual Pick
 *   - Interactive clickable / Shift-clickable Artboard Chip Grid with tooltips
 *   - Smart cross-doc Skip Active behavior + direct Selection mode
 *   - Active / Master / Top / Bottom layer routing + Front / Back Z-order
 *   - Advanced: Linked Master Symbol, Facing-Page Mirror, Auto Page {#}
 *     (English / Bangla / Arabic / Roman), 9-point Mixed-Size Anchor Pin,
 *     Fine X/Y Nudge (auto-adopting document ruler units), Step N, Name Filter
 *   - Persistent Multi-Batch Manager (Select / Remove / Replace any pass)
 *   - Full last-used localStorage persistence + per-tab ↺ Reset defaults
 * ========================================================================== */
(function () {
  var bridge = window.ArtisBridge;
  var math = window.ArtisPasteMath;
  if (!bridge || !math) return;

  var features = bridge.features || {};
  if (features.pasteToArtboards === false) return;

  var panel = document.getElementById("panel-paste");
  if (!panel) return;

  var evalHost = bridge.evalHost;
  var evalHostBg = bridge.evalHostBg || evalHost;
  var showToast = bridge.showToast;

  var scopeBtns  = Array.prototype.slice.call(panel.querySelectorAll("[data-pst-scope]"));
  var sourceBtns = Array.prototype.slice.call(panel.querySelectorAll("[data-pst-source]"));
  var zBtns      = Array.prototype.slice.call(panel.querySelectorAll("[data-pst-z]"));

  var elRangeWrap     = document.getElementById("pst-range-wrap");
  var elRange         = document.getElementById("pst-range");
  var elRangeParity   = document.getElementById("pst-range-parity");
  var elPickTools     = document.getElementById("pst-pick-tools");
  var btnPickAll      = document.getElementById("btn-pst-pick-all");
  var btnPickOdd      = document.getElementById("btn-pst-pick-odd");
  var btnPickEven     = document.getElementById("btn-pst-pick-even");
  var btnPickInv      = document.getElementById("btn-pst-pick-inv");
  var btnPickNone     = document.getElementById("btn-pst-pick-none");
  var elDocInfo       = document.getElementById("pst-doc-info");
  var btnInspect      = document.getElementById("btn-pst-inspect");

  var elExcludeWrap   = document.getElementById("pst-exclude-wrap");
  var elExclude       = document.getElementById("pst-exclude");
  var elStartPage     = document.getElementById("pst-start-page");
  var elSkipActive    = document.getElementById("pst-skip-active");
  var elSkipLabel     = document.getElementById("pst-skip-label");
  var elChipGrid      = document.getElementById("pst-chip-grid");

  var elLayerMode     = document.getElementById("pst-layer-mode");
  var elLayerNameWrap = document.getElementById("pst-layer-name-wrap");
  var elLayerName     = document.getElementById("pst-layer-name");
  var elLockLayer     = document.getElementById("pst-lock-layer");
  var elMoveWrap      = document.getElementById("pst-move-wrap");
  var elMoveSource    = document.getElementById("pst-move-source");
  var elSlotLabel     = document.getElementById("pst-slot-label");

  var elAdvGroup      = document.getElementById("pst-adv-group");
  var elAsSymbol      = document.getElementById("pst-as-symbol");
  var elMirrorFacing  = document.getElementById("pst-mirror-facing");
  var elMirrorOpts    = document.getElementById("pst-mirror-opts");
  var elMirrorRef     = document.getElementById("pst-mirror-ref");
  var elFlipAlign     = document.getElementById("pst-flip-align");
  var elFlipArt       = document.getElementById("pst-flip-art");

  var elPageNum       = document.getElementById("pst-page-num");
  var elNumOpts       = document.getElementById("pst-num-opts");
  var elNumFormat     = document.getElementById("pst-num-format");
  var elZeroPad       = document.getElementById("pst-zero-pad");

  var elPinAnchor     = document.getElementById("pst-pin-anchor");
  var elNudgeX        = document.getElementById("pst-nudge-x");
  var elNudgeY        = document.getElementById("pst-nudge-y");
  var elUnit          = document.getElementById("pst-unit");
  var elStep          = document.getElementById("pst-step");
  var elNameMode      = document.getElementById("pst-name-mode");
  var elNameFilter    = document.getElementById("pst-name-filter");

  var elBatchSelect   = document.getElementById("pst-batch-select");
  var btnBatchSelect  = document.getElementById("btn-pst-select-batch");
  var btnBatchRemove  = document.getElementById("btn-pst-remove-batch");
  var btnBatchReplace = document.getElementById("btn-pst-replace-batch");
  var btnRun          = document.getElementById("btn-pst-run");

  var currentScope  = "all";        // "all" | "odd" | "even" | "range" | "pick"
  var currentSource = "clipboard";  // "clipboard" | "selection"
  var currentZ      = "front";      // "front" | "back"
  var currentUnit   = "mm";
  var userPickedUnit = false;
  var userToggledSkip = false;
  var pickedIndices = [];
  var lastClickedChip = -1;

  var docMeta = {
    totalArtboards: 4,
    activeIndex: 0,
    selectionCount: 0,
    selectionArtboard: 0,
    activeLayerName: "Layer 1",
    activeLayerLocked: false,
    artboards: [
      { index: 0, name: "Artboard 1", wPt: 595.28, hPt: 841.89 },
      { index: 1, name: "Artboard 2", wPt: 595.28, hPt: 841.89 },
      { index: 2, name: "Artboard 3", wPt: 595.28, hPt: 841.89 },
      { index: 3, name: "Artboard 4", wPt: 595.28, hPt: 841.89 }
    ],
    batches: []
  };

  function numVal(el, fallback) {
    if (!el) return fallback || 0;
    var n = parseFloat(el.value);
    return isNaN(n) ? (fallback || 0) : n;
  }

  function intVal(el, fallback) {
    if (!el) return fallback || 1;
    var n = parseInt(el.value, 10);
    return isNaN(n) ? (fallback || 1) : n;
  }

  function fitHeight() {
    if (typeof bridge.fitPopupHeight === "function") {
      setTimeout(function () { bridge.fitPopupHeight("paste"); }, 35);
    }
  }

  function savePickedIndices() {
    try { localStorage.setItem("artis_pst_picked", JSON.stringify(pickedIndices)); } catch (e) {}
  }

  function getEffectiveSourceIndex() {
    if (currentSource === "selection" && docMeta.selectionCount > 0) {
      return docMeta.selectionArtboard;
    }
    return docMeta.activeIndex;
  }

  function getFilterOpts() {
    return {
      scope: currentScope,
      range: elRange ? elRange.value : "",
      rangeParity: elRangeParity ? elRangeParity.value : "all",
      pickedIndices: pickedIndices,
      startPage: Math.max(1, intVal(elStartPage, 1)),
      step: Math.max(1, intVal(elStep, 1)),
      exclude: elExclude ? elExclude.value : "",
      skipActive: !!(elSkipActive && elSkipActive.checked),
      sourceIndex: getEffectiveSourceIndex(),
      nameFilterMode: elNameMode ? elNameMode.value : "none",
      nameFilter: elNameFilter ? elNameFilter.value : ""
    };
  }

  function getResolvedTargets() {
    return math.resolveTargetIndices(
      getFilterOpts(),
      docMeta.totalArtboards,
      docMeta.activeIndex,
      docMeta.artboards
    );
  }

  function convertNudgeUnits(newUnit) {
    if (!newUnit || newUnit === currentUnit) return;
    [elNudgeX, elNudgeY].forEach(function (inp) {
      if (!inp || inp.value === "") return;
      var v = parseFloat(inp.value);
      if (!isNaN(v) && v !== 0) {
        var pt = math.toPt(v, currentUnit);
        inp.value = String(math.fromPt(pt, newUnit));
      }
    });
    currentUnit = newUnit;
    renderChipGrid();
  }

  function setScope(scope, skipFit) {
    if (["all", "odd", "even", "range", "pick"].indexOf(scope) < 0) scope = "all";
    // When entering Pick mode with empty picks, seed with current resolved set (or active/all)
    if (scope === "pick" && currentScope !== "pick" && pickedIndices.length === 0) {
      pickedIndices = getResolvedTargets();
      savePickedIndices();
    }
    currentScope = scope;
    try { localStorage.setItem("artis_pst_scope", scope); } catch (e) {}
    scopeBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-pst-scope") === scope ? "true" : "false");
    });
    if (elRangeWrap) elRangeWrap.hidden = (scope !== "range");
    if (elPickTools) elPickTools.hidden = (scope !== "pick");
    if (elExcludeWrap) elExcludeWrap.hidden = (scope === "pick");
    refreshPreviewUI();
    if (!skipFit) fitHeight();
  }

  function setSource(src) {
    currentSource = (src === "selection") ? "selection" : "clipboard";
    try { localStorage.setItem("artis_pst_source", currentSource); } catch (e) {}
    sourceBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-pst-source") === currentSource ? "true" : "false");
    });
    if (elMoveWrap) elMoveWrap.hidden = (currentSource !== "selection");
    // Smart cross-doc default: Selection mode auto-enables Skip Source AB unless user explicitly overrode it
    if (!userToggledSkip && elSkipActive) {
      elSkipActive.checked = (currentSource === "selection");
    }
    refreshPreviewUI();
  }

  function setZOrder(z) {
    currentZ = (z === "back") ? "back" : "front";
    try { localStorage.setItem("artis_pst_z", currentZ); } catch (e) {}
    zBtns.forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-pst-z") === currentZ ? "true" : "false");
    });
  }

  function syncConditionalVisibility(skipFit) {
    if (elLayerNameWrap && elLayerMode) {
      elLayerNameWrap.hidden = (elLayerMode.value !== "dedicated");
    }
    if (elMirrorOpts && elMirrorFacing) {
      elMirrorOpts.hidden = !elMirrorFacing.checked;
    }
    if (elNumOpts && elPageNum) {
      elNumOpts.hidden = !elPageNum.checked;
    }
    // Lock out Symbol checkbox when Page Numbering {#} is enabled
    if (elAsSymbol && elPageNum) {
      if (elPageNum.checked) {
        elAsSymbol.disabled = true;
        if (elAsSymbol.parentElement) {
          elAsSymbol.parentElement.setAttribute("data-tip", "Disabled while Auto Page {#} is on (symbols share identical text across pages)");
        }
      } else {
        elAsSymbol.disabled = false;
        if (elAsSymbol.parentElement) {
          elAsSymbol.parentElement.setAttribute("data-tip", "Convert pasted art into a shared Illustrator Symbol (double-click 1 copy later to edit all pages at once)");
        }
      }
    }
    if (elNameFilter && elNameMode) {
      elNameFilter.hidden = (elNameMode.value === "none");
    }
    if (!skipFit) fitHeight();
  }

  function syncSourceLabels() {
    var srcIdx = getEffectiveSourceIndex();
    if (elSkipLabel) {
      if (currentSource === "selection") {
        elSkipLabel.textContent = "Skip Source (AB " + (srcIdx + 1) + ")";
      } else {
        elSkipLabel.textContent = "Skip Active (AB " + (docMeta.activeIndex + 1) + ")";
      }
    }
    sourceBtns.forEach(function (b) {
      if (b.getAttribute("data-pst-source") === "selection") {
        b.textContent = docMeta.selectionCount > 0 ? ("Selection (" + docMeta.selectionCount + ")") : "Selection";
      }
    });
  }

  function syncBatchControls() {
    var batches = Array.isArray(docMeta.batches) ? docMeta.batches : [];
    var hasBatches = batches.length > 0;
    if (elBatchSelect) {
      var prevVal = elBatchSelect.value;
      elBatchSelect.innerHTML = "";
      if (!hasBatches) {
        var optEmpty = document.createElement("option");
        optEmpty.value = "";
        optEmpty.textContent = "No pasted batches";
        elBatchSelect.appendChild(optEmpty);
        elBatchSelect.disabled = true;
      } else {
        elBatchSelect.disabled = false;
        for (var i = 0; i < batches.length; i++) {
          var b = batches[i];
          var opt = document.createElement("option");
          opt.value = b.id;
          var prefix = (i === 0) ? "Latest: " : "";
          opt.textContent = prefix + b.label + " (" + b.abCount + (b.abCount === 1 ? " AB)" : " ABs)");
          elBatchSelect.appendChild(opt);
        }
        if (batches.length > 1) {
          var optAll = document.createElement("option");
          optAll.value = "all";
          optAll.textContent = "All Batches (" + batches.length + ")";
          elBatchSelect.appendChild(optAll);
        }
        var exists = batches.some(function (x) { return x.id === prevVal; }) || (prevVal === "all" && batches.length > 1);
        elBatchSelect.value = exists ? prevVal : batches[0].id;
      }
      if (elBatchSelect._syncCustomTrigger) elBatchSelect._syncCustomTrigger();
    }
    if (btnBatchSelect) btnBatchSelect.disabled = !hasBatches;
    if (btnBatchRemove) btnBatchRemove.disabled = !hasBatches;
    if (btnBatchReplace) btnBatchReplace.disabled = !hasBatches;
  }

  function toggleChipIndex(idx, shiftKey) {
    var total = docMeta.totalArtboards;
    if (idx < 0 || idx >= total) return;

    // In All / Odd / Even / Range modes, NEVER silently switch to Pick or allow adding an
    // out-of-parity artboard (e.g. adding Odd AB 1 while Even is selected!).
    // Instead, clicking a matching chip toggles it in Skip # (Exclude) while keeping the active scope intact!
    if (currentScope !== "pick") {
      var startPg = Math.max(1, intVal(elStartPage, 1));
      var isOdd = ((startPg + idx) % 2) === 1;
      if (currentScope === "even" && isOdd) {
        showToast("Even mode only targets even pages. Switch to Pick for custom pages.", "idle");
        return;
      }
      if (currentScope === "odd" && !isOdd) {
        showToast("Odd mode only targets odd pages. Switch to Pick for custom pages.", "idle");
        return;
      }
      if (!elExclude) return;
      var exList = math.parsePageRange(elExclude.value, total, true);
      var exMap = {};
      for (var ei = 0; ei < exList.length; ei++) exMap[exList[ei]] = true;
      var srcIdx0 = getEffectiveSourceIndex();
      if (idx === srcIdx0 && elSkipActive && elSkipActive.checked) {
        elSkipActive.checked = false;
        userToggledSkip = true;
        refreshPreviewUI();
        return;
      }
      if (exMap[idx]) delete exMap[idx];
      else exMap[idx] = true;
      var nextEx = [];
      for (var ek = 0; ek < total; ek++) {
        if (exMap[ek]) nextEx.push(String(ek + 1));
      }
      elExclude.value = nextEx.join(", ");
      try { elExclude.dispatchEvent(new Event("change", { bubbles: true })); } catch (eEv) {}
      refreshPreviewUI();
      return;
    }

    var working = pickedIndices.slice();
    var map = {};
    for (var i = 0; i < working.length; i++) map[working[i]] = true;

    var srcIdx = getEffectiveSourceIndex();
    if (idx === srcIdx && elSkipActive && elSkipActive.checked && !map[idx]) {
      elSkipActive.checked = false;
      userToggledSkip = true;
    }

    var turnOn = !map[idx];
    if (shiftKey && lastClickedChip >= 0 && lastClickedChip < total) {
      var a = Math.min(lastClickedChip, idx);
      var b = Math.max(lastClickedChip, idx);
      for (var k = a; k <= b; k++) {
        if (turnOn) map[k] = true;
        else delete map[k];
      }
    } else {
      if (turnOn) map[idx] = true;
      else delete map[idx];
    }
    lastClickedChip = idx;

    var next = [];
    for (var m = 0; m < total; m++) {
      if (map[m]) next.push(m);
    }
    pickedIndices = next;
    savePickedIndices();
    refreshPreviewUI();
  }

  function renderChipGrid() {
    if (!elChipGrid) return;
    var total = Math.max(1, docMeta.totalArtboards || 1);
    var targets = getResolvedTargets();
    var tMap = {};
    for (var i = 0; i < targets.length; i++) tMap[targets[i]] = true;

    var srcIdx = getEffectiveSourceIndex();
    var startPg = Math.max(1, intVal(elStartPage, 1));
    var maxChips = Math.min(total, 200);

    elChipGrid.innerHTML = "";
    var frag = document.createDocumentFragment();

    for (var c = 0; c < maxChips; c++) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      var isTarget = !!tMap[c];
      var isSrc = (c === srcIdx);
      btn.className = "pst-ab-chip" + (isTarget ? " is-targeted" : "") + (isSrc ? " is-source" : "");
      btn.setAttribute("data-ab-idx", String(c));
      btn.setAttribute("aria-pressed", isTarget ? "true" : "false");
      btn.textContent = String(c + 1) + (isSrc ? "•" : "");

      var meta = docMeta.artboards && docMeta.artboards[c];
      var abName = meta ? meta.name : ("Artboard " + (c + 1));
      var sizeStr = "";
      if (meta && meta.wPt && meta.hPt) {
        sizeStr = " · " + math.fromPt(meta.wPt, currentUnit) + "×" + math.fromPt(meta.hPt, currentUnit) + " " + currentUnit;
      }
      var logicalPg = startPg + c;
      var pgInfo = (startPg !== 1) ? (" (Book Pg " + logicalPg + ")") : "";
      var roleInfo = isSrc ? (currentSource === "selection" ? " [Source Selection]" : " [Active AB]") : "";
      var clickHint = (currentScope === "pick") ? " · Click to pick (Shift+Click range)" : " · Click to skip/include";
      btn.setAttribute("data-tip", "AB " + (c + 1) + pgInfo + " — " + abName + sizeStr + roleInfo + clickHint);
      frag.appendChild(btn);
    }

    if (total > maxChips) {
      var more = document.createElement("span");
      more.className = "swatch-tag";
      more.textContent = "+" + (total - maxChips) + " more";
      frag.appendChild(more);
    }

    elChipGrid.appendChild(frag);
  }

  function refreshPreviewUI() {
    syncSourceLabels();
    var targets = getResolvedTargets();
    var total = docMeta.totalArtboards || 1;
    if (elDocInfo) {
      elDocInfo.textContent = targets.length + " / " + total + (total === 1 ? " AB" : " ABs");
    }
    if (btnRun) {
      btnRun.textContent = "Paste in Place (" + targets.length + ")";
      btnRun.disabled = (targets.length === 0);
    }
    renderChipGrid();
  }

  function buildAutoBatchLabel(targetCount) {
    var custom = elSlotLabel ? elSlotLabel.value.replace(/^\s+|\s+$/g, "") : "";
    if (custom) return custom;
    var map = { all: "All", odd: "Odd", even: "Even", range: "Range", pick: "Picked" };
    var base = map[currentScope] || "Paste";
    if (currentScope === "range" && elRange && elRange.value) {
      base = "Pg " + elRange.value.replace(/\s+/g, "");
    }
    if (elPageNum && elPageNum.checked) base += " {#}";
    return base;
  }

  function buildRunPayload(replaceBatchId) {
    var targets = getResolvedTargets();
    var fOpts = getFilterOpts();
    return {
      // Authoritative filter parameters resolved live against Illustrator's active document on the host
      scope: fOpts.scope,
      range: fOpts.range,
      rangeParity: fOpts.rangeParity,
      pickedIndices: fOpts.pickedIndices,
      step: fOpts.step,
      exclude: fOpts.exclude,
      skipActive: fOpts.skipActive,
      nameFilterMode: fOpts.nameFilterMode,
      nameFilter: fOpts.nameFilter,
      targets: targets,
      replaceBatchId: replaceBatchId || "",
      sourceMode: currentSource,
      moveSource: !!(elMoveSource && elMoveSource.checked && currentSource === "selection"),
      layerMode: elLayerMode ? elLayerMode.value : "active",
      dedicatedLayerName: (elLayerName && elLayerName.value.replace(/^\s+|\s+$/g, "")) || "ARTIS_MASTER",
      zOrder: currentZ,
      lockLayerAfter: !!(elLockLayer && elLockLayer.checked),
      batchLabel: buildAutoBatchLabel(targets.length),
      asSymbol: !!(elAsSymbol && elAsSymbol.checked && !(elPageNum && elPageNum.checked)),
      pinAnchor: elPinAnchor ? elPinAnchor.value : "top_left",
      mirrorFacing: !!(elMirrorFacing && elMirrorFacing.checked),
      mirrorRefParity: elMirrorRef ? elMirrorRef.value : "auto",
      flipTextAlign: !(elFlipAlign && !elFlipAlign.checked),
      flipArtwork: !!(elFlipArt && elFlipArt.checked),
      pageNumbering: !!(elPageNum && elPageNum.checked),
      startPage: Math.max(1, intVal(elStartPage, 1)),
      numFormat: elNumFormat ? elNumFormat.value : "en",
      zeroPad: elZeroPad ? intVal(elZeroPad, 1) : 1,
      unit: currentUnit,
      nudgeX: numVal(elNudgeX, 0),
      nudgeY: numVal(elNudgeY, 0)
    };
  }

  function applyInspectResult(data) {
    if (!data) return;
    docMeta.totalArtboards = Math.max(1, data.totalArtboards || 1);
    docMeta.activeIndex = Math.max(0, data.activeIndex || 0);
    docMeta.selectionCount = data.selectionCount || 0;
    docMeta.selectionArtboard = (typeof data.selectionArtboard === "number") ? data.selectionArtboard : docMeta.activeIndex;
    docMeta.activeLayerName = data.activeLayerName || "Layer 1";
    docMeta.activeLayerLocked = !!data.activeLayerLocked;
    if (Array.isArray(data.artboards) && data.artboards.length > 0) {
      docMeta.artboards = data.artboards;
    }
    docMeta.batches = Array.isArray(data.batches) ? data.batches : [];

    if (data.unit && !userPickedUnit && elUnit && ["mm", "in", "cm", "pt", "px"].indexOf(data.unit) >= 0) {
      if (data.unit !== currentUnit) {
        convertNudgeUnits(data.unit);
        elUnit.value = data.unit;
        if (elUnit._syncCustomTrigger) elUnit._syncCustomTrigger();
      }
    }

    // Clamp pickedIndices to current artboard count
    pickedIndices = pickedIndices.filter(function (i) { return i >= 0 && i < docMeta.totalArtboards; });

    syncBatchControls();
    refreshPreviewUI();
  }

  function inspectDoc(silent) {
    if (silent) {
      evalHostBg("Artis_Paste_inspect", [], function (res) {
        if (res && res.data) applyInspectResult(res.data);
      });
    } else {
      evalHost("Artis_Paste_inspect", [], btnInspect, function (res) {
        if (res && res.data) applyInspectResult(res.data);
      });
    }
  }

  function runPaste(replaceId, triggerBtn) {
    var payload = buildRunPayload(replaceId);
    if (!payload.targets || payload.targets.length === 0) {
      showToast("No target artboards selected.", "error");
      return;
    }
    evalHost("Artis_Paste_run", [payload], triggerBtn || btnRun, function (res) {
      if (res && res.data && Array.isArray(res.data.batches)) {
        docMeta.batches = res.data.batches;
        syncBatchControls();
      }
      inspectDoc(true);
    });
  }

  function runBatchAction(action, triggerBtn) {
    var batchId = (elBatchSelect && elBatchSelect.value) ? elBatchSelect.value : "last";
    if (!batchId) {
      showToast("No pasted batch available.", "error");
      return;
    }
    evalHost("Artis_Paste_manageBatch", [{ action: action, batchId: batchId }], triggerBtn, function (res) {
      if (res && res.data && Array.isArray(res.data.batches)) {
        docMeta.batches = res.data.batches;
        syncBatchControls();
      }
    });
  }

  function seedPickHelper(mode) {
    var total = docMeta.totalArtboards;
    var startPg = Math.max(1, intVal(elStartPage, 1));
    var curMap = {};
    for (var i = 0; i < pickedIndices.length; i++) curMap[pickedIndices[i]] = true;

    var next = [];
    for (var k = 0; k < total; k++) {
      var isOdd = ((startPg + k) % 2) === 1;
      if (mode === "all") next.push(k);
      else if (mode === "odd" && isOdd) next.push(k);
      else if (mode === "even" && !isOdd) next.push(k);
      else if (mode === "invert" && !curMap[k]) next.push(k);
    }
    pickedIndices = next;
    savePickedIndices();
    refreshPreviewUI();
  }

  var PST_PERSIST_IDS = [
    "pst-range", "pst-range-parity", "pst-exclude", "pst-start-page", "pst-skip-active",
    "pst-layer-mode", "pst-layer-name", "pst-lock-layer", "pst-move-source", "pst-slot-label",
    "pst-as-symbol", "pst-mirror-facing", "pst-mirror-ref", "pst-flip-align", "pst-flip-art",
    "pst-page-num", "pst-num-format", "pst-zero-pad",
    "pst-pin-anchor", "pst-nudge-x", "pst-nudge-y", "pst-unit", "pst-step",
    "pst-name-mode", "pst-name-filter"
  ];

  function init() {
    if (typeof bridge.initPersistedControls === "function") {
      bridge.initPersistedControls(PST_PERSIST_IDS);
    }

    try {
      var sScope = localStorage.getItem("artis_pst_scope");
      if (sScope) currentScope = sScope;
      var sSource = localStorage.getItem("artis_pst_source");
      if (sSource) currentSource = sSource;
      var sZ = localStorage.getItem("artis_pst_z");
      if (sZ) currentZ = sZ;
      if (localStorage.getItem("artis_pst_skip_toggled") === "1") userToggledSkip = true;
      var sPicked = localStorage.getItem("artis_pst_picked");
      if (sPicked) {
        var parsed = JSON.parse(sPicked);
        if (Array.isArray(parsed)) pickedIndices = parsed;
      }
    } catch (e) {}

    if (elUnit) {
      currentUnit = elUnit.value || "mm";
      elUnit.addEventListener("change", function () {
        userPickedUnit = true;
        convertNudgeUnits(elUnit.value);
      });
      window.addEventListener("artis:docUnit", function (e) {
        var d = e && e.detail;
        if (!d || !d.unit) return;
        if (d.changed) userPickedUnit = false;
        if (userPickedUnit) return;
        if (d.unit !== currentUnit) {
          convertNudgeUnits(d.unit);
          elUnit.value = d.unit;
          if (elUnit._syncCustomTrigger) elUnit._syncCustomTrigger();
        }
      });
    }

    scopeBtns.forEach(function (b) {
      b.addEventListener("click", function () { setScope(b.getAttribute("data-pst-scope"), false); });
    });
    sourceBtns.forEach(function (b) {
      b.addEventListener("click", function () { setSource(b.getAttribute("data-pst-source")); });
    });
    zBtns.forEach(function (b) {
      b.addEventListener("click", function () { setZOrder(b.getAttribute("data-pst-z")); });
    });

    if (elSkipActive) {
      elSkipActive.addEventListener("change", function () {
        userToggledSkip = true;
        try { localStorage.setItem("artis_pst_skip_toggled", "1"); } catch (e) {}
        refreshPreviewUI();
      });
    }

    if (elChipGrid) {
      elChipGrid.addEventListener("click", function (e) {
        var chip = e.target.closest("[data-ab-idx]");
        if (!chip) return;
        var idx = parseInt(chip.getAttribute("data-ab-idx"), 10);
        if (!isNaN(idx)) toggleChipIndex(idx, !!e.shiftKey);
      });
    }

    if (btnPickAll)  btnPickAll.addEventListener("click",  function () { seedPickHelper("all"); });
    if (btnPickOdd)  btnPickOdd.addEventListener("click",  function () { seedPickHelper("odd"); });
    if (btnPickEven) btnPickEven.addEventListener("click", function () { seedPickHelper("even"); });
    if (btnPickInv)  btnPickInv.addEventListener("click",  function () { seedPickHelper("invert"); });
    if (btnPickNone) btnPickNone.addEventListener("click", function () { seedPickHelper("none"); });

    var filterInputs = [
      elRange, elRangeParity, elExclude, elStartPage,
      elStep, elNameMode, elNameFilter
    ];
    filterInputs.forEach(function (el) {
      if (!el) return;
      el.addEventListener("input", refreshPreviewUI);
      el.addEventListener("change", refreshPreviewUI);
    });

    [elLayerMode, elMirrorFacing, elPageNum, elNameMode].forEach(function (el) {
      if (!el) return;
      el.addEventListener("change", function () { syncConditionalVisibility(false); });
    });

    if (elAdvGroup) {
      elAdvGroup.addEventListener("toggle", fitHeight);
    }

    // Pressing Enter inside inputs executes Paste immediately
    [elRange, elExclude, elStartPage, elLayerName, elSlotLabel, elNudgeX, elNudgeY, elStep, elNameFilter].forEach(function (inp) {
      if (!inp) return;
      inp.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          inp.blur();
          runPaste("", btnRun);
        }
      });
    });

    if (btnInspect)      btnInspect.addEventListener("click",      function () { inspectDoc(false); });
    if (btnRun)          btnRun.addEventListener("click",          function () { runPaste("", btnRun); });
    if (btnBatchSelect)  btnBatchSelect.addEventListener("click",  function () { runBatchAction("select", btnBatchSelect); });
    if (btnBatchRemove)  btnBatchRemove.addEventListener("click",  function () { runBatchAction("remove", btnBatchRemove); });
    if (btnBatchReplace) {
      btnBatchReplace.addEventListener("click", function () {
        var bId = (elBatchSelect && elBatchSelect.value) ? elBatchSelect.value : "last";
        runPaste(bId, btnBatchReplace);
      });
    }

    // Auto-refresh live artboards/batches when popup window regains focus or cursor enters Paste panel
    var lastHoverInspectAt = 0;
    panel.addEventListener("mouseenter", function () {
      var now = Date.now();
      if (!panel.hidden && (now - lastHoverInspectAt) > 500) {
        lastHoverInspectAt = now;
        inspectDoc(true);
      }
    });
    window.addEventListener("focus", function () {
      if (!panel.hidden) {
        setTimeout(function () {
          if (!panel.hidden) inspectDoc(true);
        }, 120);
      }
    });

    if (typeof bridge.registerTabReset === "function") {
      bridge.registerTabReset("paste", function () {
        userPickedUnit = false;
        userToggledSkip = false;
        pickedIndices = [];
        lastClickedChip = -1;
        if (typeof bridge.resetPersistedControls === "function") {
          bridge.resetPersistedControls(PST_PERSIST_IDS);
        }
        try {
          localStorage.removeItem("artis_pst_scope");
          localStorage.removeItem("artis_pst_source");
          localStorage.removeItem("artis_pst_z");
          localStorage.removeItem("artis_pst_skip_toggled");
          localStorage.removeItem("artis_pst_picked");
        } catch (e) {}
        currentUnit = (elUnit && elUnit.value) ? elUnit.value : "mm";
        setSource("clipboard");
        setZOrder("front");
        setScope("all", true);
        syncConditionalVisibility(true);
        refreshPreviewUI();
        fitHeight();
        showToast("Restored Smart Paste defaults", "idle");
      });
    }

    setSource(currentSource);
    setZOrder(currentZ);
    setScope(currentScope, true);
    syncConditionalVisibility(true);
    syncBatchControls();
    refreshPreviewUI();

    window.ArtisPasteRefresh = function () {
      inspectDoc(true);
    };
  }

  init();
})();
