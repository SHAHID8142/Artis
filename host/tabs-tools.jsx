/* ============================================================================
 * ARTIS — Automated Text Tab Stops Manager (Strict ES3 ExtendScript)
 * Namespaced under Artis_Tabs_* so the module stays isolated & removable.
 * ========================================================================== */

function _tabsRulerUnitName(doc) {
  try {
    var ru = doc.rulerUnits;
    if (ru === RulerUnits.Millimeters) return "mm";
    if (ru === RulerUnits.Centimeters) return "cm";
    if (ru === RulerUnits.Inches) return "in";
    if (ru === RulerUnits.Pixels) return "px";
  } catch (e) {}
  return "pt";
}

function _tabsAlignToKey(a) {
  try {
    if (a === TabStopAlignment.Center) return "center";
    if (a === TabStopAlignment.Right) return "right";
    if (a === TabStopAlignment.Decimal) return "decimal";
  } catch (e) {}
  return "left";
}

function _tabsKeyToAlign(key) {
  var k = String(key || "left").toLowerCase();
  if (k === "center") return TabStopAlignment.Center;
  if (k === "right") return TabStopAlignment.Right;
  if (k === "decimal") return TabStopAlignment.Decimal;
  return TabStopAlignment.Left;
}

function _tabsCollectFramesFromItem(item, out, seen) {
  if (!item) return;
  try {
    if (item.locked || item.hidden) return;
  } catch (e0) {}

  var t = "";
  try { t = item.typename; } catch (e1) { return; }

  if (t === "TextFrame") {
    for (var s = 0; s < seen.length; s++) {
      if (seen[s] === item) return;
    }
    seen.push(item);
    out.push(item);
  } else if (t === "PathItem" && item.parent && item.parent.typename === "TextFrame") {
    _tabsCollectFramesFromItem(item.parent, out, seen);
  } else if (t === "GroupItem") {
    var kids = item.pageItems;
    for (var i = 0; i < kids.length; i++) {
      _tabsCollectFramesFromItem(kids[i], out, seen);
    }
  }
}

function _tabsResolveSelection(doc) {
  var res = {
    isTextRange: false,
    textRange: null,
    frames: [],
    parentFrame: null
  };
  var sel = null;
  try { sel = doc.selection; } catch (e) { sel = null; }
  if (!sel) return res;

  try {
    if (sel.typename === "TextRange") {
      res.isTextRange = true;
      res.textRange = sel;
      try {
        if (sel.story && sel.story.textFrames && sel.story.textFrames.length > 0) {
          res.parentFrame = sel.story.textFrames[0];
          res.frames.push(res.parentFrame);
        }
      } catch (ef) {}
      return res;
    }
  } catch (eTr) {}

  if (sel.length && sel.length > 0) {
    var seen = [];
    for (var i = 0; i < sel.length; i++) {
      _tabsCollectFramesFromItem(sel[i], res.frames, seen);
    }
    if (res.frames.length > 0) {
      res.parentFrame = res.frames[0];
    }
  }
  return res;
}

function _tabsGetFrameColumnWidthPt(tf) {
  if (!tf) return 283.465; // 100 mm fallback
  try {
    if (tf.kind === TextType.AREATEXT && tf.textPath) {
      var pathW = Math.abs(tf.textPath.width || tf.width || 0);
      var cols = 1;
      var gutter = 0;
      try { cols = Math.max(1, parseInt(tf.columnCount, 10) || 1); } catch (ec) {}
      try { gutter = Math.max(0, parseFloat(tf.columnGutter) || 0); } catch (eg) {}
      if (pathW > 1) {
        var colW = (pathW - (cols - 1) * gutter) / cols;
        if (colW > 1) return Math.round(colW * 1000) / 1000;
      }
    }
  } catch (e1) {}
  try {
    var w = Math.abs(tf.width || 0);
    if (w > 1) return Math.round(w * 1000) / 1000;
  } catch (e2) {}
  return 283.465;
}

function _tabsCountMaxTabsInParagraphs(paras) {
  var maxTabs = 0;
  if (!paras) return 0;
  for (var i = 0; i < paras.length; i++) {
    try {
      var txt = String(paras[i].contents || "");
      var c = 0;
      for (var j = 0; j < txt.length; j++) {
        if (txt.charCodeAt(j) === 9) c++;
      }
      if (c > maxTabs) maxTabs = c;
    } catch (e) {}
  }
  return maxTabs;
}

function _tabsReadStopsFromRange(rangeObj) {
  var stops = [];
  if (!rangeObj) return stops;
  try {
    var raw = rangeObj.paragraphAttributes.tabStops;
    if (!raw || raw.length === 0) return stops;
    for (var i = 0; i < raw.length; i++) {
      var ts = raw[i];
      var pos = parseFloat(ts.position) || 0;
      var al = _tabsAlignToKey(ts.alignment);
      var dec = ".";
      var ld = "";
      try { if (ts.decimalCharacter) dec = String(ts.decimalCharacter); } catch (ed) {}
      try { if (ts.leader) ld = String(ts.leader); } catch (el) {}
      // Ignore our neutral clear sentinel (single 0pt Left stop with empty leader)
      if (raw.length === 1 && pos <= 0.05 && al === "left" && ld === "") {
        return [];
      }
      if (pos <= 0.05) continue;
      stops.push({
        posPt: Math.round(pos * 1000) / 1000,
        align: al,
        decimalChar: dec,
        leader: ld
      });
    }
  } catch (e) {}
  return stops;
}

function _tabsBuildStopInfos(stopsArr) {
  var infos = [];
  for (var i = 0; i < stopsArr.length; i++) {
    var s = stopsArr[i];
    if (!s) continue;
    var pos = parseFloat(s.posPt);
    if (!isFinite(pos) || pos <= 0.05) continue;
    var ts = new TabStopInfo();
    ts.position = pos;
    ts.alignment = _tabsKeyToAlign(s.align);
    try {
      if (s.decimalChar && String(s.decimalChar).length > 0) {
        ts.decimalCharacter = String(s.decimalChar).charAt(0);
      }
    } catch (ed) {}
    try {
      ts.leader = s.leader ? String(s.leader).slice(0, 8) : "";
    } catch (el) {}
    infos.push(ts);
  }
  return infos;
}

function _tabsSortAndDedupeRaw(arr) {
  arr.sort(function (a, b) { return a.posPt - b.posPt; });
  var out = [];
  for (var i = 0; i < arr.length; i++) {
    if (out.length > 0 && Math.abs(arr[i].posPt - out[out.length - 1].posPt) < 0.25) {
      out[out.length - 1] = arr[i];
    } else {
      out.push(arr[i]);
    }
  }
  return out;
}

function _tabsTargetParagraphs(resolved, scopeMode) {
  var targets = [];
  if (resolved.isTextRange && resolved.textRange && scopeMode !== "all_paragraphs") {
    try {
      var trParas = resolved.textRange.paragraphs;
      if (trParas && trParas.length > 0) {
        for (var i = 0; i < trParas.length; i++) targets.push(trParas[i]);
        return targets;
      }
    } catch (e) {}
    targets.push(resolved.textRange);
    return targets;
  }
  for (var f = 0; f < resolved.frames.length; f++) {
    var tf = resolved.frames[f];
    try {
      var ps = tf.paragraphs;
      if (ps && ps.length > 0) {
        for (var p = 0; p < ps.length; p++) targets.push(ps[p]);
      } else {
        targets.push(tf.textRange);
      }
    } catch (ef) {
      try { targets.push(tf.textRange); } catch (er) {}
    }
  }
  return targets;
}

function Artis_Tabs_inspect() {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");

    var docUnit = _tabsRulerUnitName(doc);
    var resolved = _tabsResolveSelection(doc);
    if (!resolved.isTextRange && resolved.frames.length === 0) {
      return _ok("Select a text frame or text range to inspect.", [], {
        hasSelection: false,
        docUnit: docUnit,
        frameCount: 0,
        paragraphCount: 0,
        isTextRange: false,
        frameKind: "none",
        frameWidthPt: 283.465,
        tabCharCount: 0,
        existingStops: []
      });
    }

    var paras = _tabsTargetParagraphs(resolved, "auto");
    var firstRange = paras.length > 0 ? paras[0] : (resolved.parentFrame ? resolved.parentFrame.textRange : null);
    var stops = _tabsReadStopsFromRange(firstRange);
    var widthPt = _tabsGetFrameColumnWidthPt(resolved.parentFrame);
    var tabCharCount = _tabsCountMaxTabsInParagraphs(paras);
    var kindStr = "area";
    try {
      if (resolved.parentFrame) {
        if (resolved.parentFrame.kind === TextType.POINTTEXT) kindStr = "point";
        else if (resolved.parentFrame.kind === TextType.PATHTEXT) kindStr = "path";
      }
    } catch (ek) {}

    var summary = resolved.isTextRange
      ? ("Read " + stops.length + " tab(s) from " + paras.length + " selected paragraph(s).")
      : ("Read " + stops.length + " tab(s) from " + resolved.frames.length + " text frame(s).");

    return _ok(summary, [], {
      hasSelection: true,
      docUnit: docUnit,
      frameCount: resolved.frames.length,
      paragraphCount: paras.length,
      isTextRange: resolved.isTextRange,
      frameKind: kindStr,
      frameWidthPt: widthPt,
      tabCharCount: tabCharCount,
      existingStops: stops
    });
  } catch (e) {
    return _err("Inspect tabs failed: " + e.message);
  }
}

function Artis_Tabs_apply(payload) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");

    var cfg = payload || {};
    var stopsIn = cfg.stops || [];
    var mode = cfg.mode || "replace"; // "replace" | "merge"
    var scope = cfg.scope || "auto";  // "auto" | "all_paragraphs"

    if (!stopsIn || stopsIn.length === 0) {
      return _err("Add or generate at least one tab stop before applying.");
    }

    var resolved = _tabsResolveSelection(doc);
    if (!resolved.isTextRange && resolved.frames.length === 0) {
      return _err("Select one or more text frames (or text paragraphs) first.");
    }

    var savedSel = null;
    if (!resolved.isTextRange) {
      try {
        savedSel = [];
        for (var si = 0; si < doc.selection.length; si++) savedSel.push(doc.selection[si]);
      } catch (es) { savedSel = null; }
    }

    var paras = _tabsTargetParagraphs(resolved, scope);
    if (paras.length === 0) {
      return _err("Selected text has no editable paragraphs.");
    }

    var appliedCount = 0;
    var warnings = [];

    if (mode === "merge") {
      for (var m = 0; m < paras.length; m++) {
        try {
          var existing = _tabsReadStopsFromRange(paras[m]);
          var combined = [];
          for (var eIdx = 0; eIdx < existing.length; eIdx++) combined.push(existing[eIdx]);
          for (var nIdx = 0; nIdx < stopsIn.length; nIdx++) combined.push(stopsIn[nIdx]);
          var merged = _tabsSortAndDedupeRaw(combined);
          var mergedInfos = _tabsBuildStopInfos(merged);
          if (mergedInfos.length > 0) {
            paras[m].paragraphAttributes.tabStops = mergedInfos;
            appliedCount++;
          }
        } catch (em) {
          warnings.push("Skipped paragraph #" + (m + 1) + ": " + em.message);
        }
      }
    } else {
      var infos = _tabsBuildStopInfos(_tabsSortAndDedupeRaw(stopsIn.slice(0)));
      if (infos.length === 0) {
        return _err("No valid tab stop positions (> 0) to apply.");
      }
      // Apply cleanly to each paragraph (fast & handles mixed ranges reliably)
      for (var p = 0; p < paras.length; p++) {
        try {
          paras[p].paragraphAttributes.tabStops = infos;
          appliedCount++;
        } catch (ep) {
          warnings.push("Skipped paragraph #" + (p + 1) + ": " + ep.message);
        }
      }
    }

    // Preserve selection cleanly
    if (savedSel && savedSel.length > 0) {
      try { doc.selection = savedSel; } catch (er1) {
        try {
          for (var rIdx = 0; rIdx < savedSel.length; rIdx++) savedSel[rIdx].selected = true;
        } catch (er2) {}
      }
    }
    app.redraw();

    var targetDesc = resolved.isTextRange
      ? (appliedCount + " paragraph(s)")
      : (resolved.frames.length + " frame(s), " + appliedCount + " paragraph(s)");
    return _ok(
      "Applied " + stopsIn.length + " tab stop(s) to " + targetDesc + ".",
      warnings,
      { appliedParagraphs: appliedCount, stopCount: stopsIn.length }
    );
  } catch (e) {
    return _err("Apply tabs failed: " + e.message);
  }
}

function Artis_Tabs_clear(payload) {
  try {
    var doc = _requireDoc();
    if (!doc) return _err("Open a document first.");

    var cfg = payload || {};
    var scope = cfg.scope || "auto";

    var resolved = _tabsResolveSelection(doc);
    if (!resolved.isTextRange && resolved.frames.length === 0) {
      return _err("Select one or more text frames (or text paragraphs) first.");
    }

    var savedSel = null;
    if (!resolved.isTextRange) {
      try {
        savedSel = [];
        for (var si = 0; si < doc.selection.length; si++) savedSel.push(doc.selection[si]);
      } catch (es) { savedSel = null; }
    }

    var paras = _tabsTargetParagraphs(resolved, scope);
    if (paras.length === 0) {
      return _err("Selected text has no editable paragraphs.");
    }

    /* Illustrator ignores tabStops = [] in ExtendScript; a single neutral Left stop at 0pt
     * clears all custom stops and falls back to default tab spacing without resetting fonts/styles. */
    var clearStop = new TabStopInfo();
    clearStop.position = 0;
    clearStop.alignment = TabStopAlignment.Left;
    try { clearStop.leader = ""; } catch (el) {}

    var cleared = 0;
    for (var p = 0; p < paras.length; p++) {
      try {
        paras[p].paragraphAttributes.tabStops = [clearStop];
        cleared++;
      } catch (ep) {}
    }

    if (savedSel && savedSel.length > 0) {
      try { doc.selection = savedSel; } catch (er1) {
        try {
          for (var rIdx = 0; rIdx < savedSel.length; rIdx++) savedSel[rIdx].selected = true;
        } catch (er2) {}
      }
    }
    app.redraw();

    return _ok("Cleared custom tab stops on " + cleared + " paragraph(s).", [], { clearedParagraphs: cleared });
  } catch (e) {
    return _err("Clear tabs failed: " + e.message);
  }
}
