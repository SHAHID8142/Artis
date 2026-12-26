/* ============================================================================
 * ARTIS — MODULAR ROUNDED CORNERS ENGINE (Strict ES3 ExtendScript)
 * Isolated module for flexible, re-editable corner rounding & styling:
 *   - Styles: Round (Circular Arc), Squircle (Continuous Smoothing),
 *             Inverted (Scoop), Chamfer (Bevel), Notch (Inward Step)
 *   - Per-Corner (TL / TR / BR / BL) & Linked control
 *   - Target Filters: All Corners, Selected Anchors, Outer (Convex), Inner (Concave)
 *   - Angle Range Filter (Min° - Max°), Absolute vs Relative Radius, % Pill mode
 *   - Non-Destructive Re-Editable Bake (stores original vertices in path.note)
 *     + Live Round Corners Effect + Duplicate Original + Reset / Sharpen
 *
 * All public functions are namespaced `Artis_Corners_*`.
 * Depends on _ok / _err / _serialize from host/index.jsx.
 * ========================================================================== */

var _ARTIS_CORNER_META_PREFIX = "ARTIS_CORNERS_V1:";

/* ---------- Unit & Geometry Helpers ---------- */

function _crnToPt(val, unit) {
  var n = Number(val);
  if (isNaN(n) || !isFinite(n)) return 0;
  if (unit === "mm") return n * (72 / 25.4);
  if (unit === "cm") return n * (72 / 2.54);
  if (unit === "in") return n * 72;
  return n; // pt or px
}

function _crnDist(a, b) {
  var dx = b[0] - a[0];
  var dy = b[1] - a[1];
  return Math.sqrt(dx * dx + dy * dy);
}

function _crnNear(a, b) {
  return Math.abs(a[0] - b[0]) < 0.01 && Math.abs(a[1] - b[1]) < 0.01;
}

function _crnCollectPathItems(items, out) {
  if (!items || !items.length) return;
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (!it || it.locked || it.hidden) continue;
    try {
      if (it.typename === "PathItem") {
        if (!it.guides && !it.clipping && it.pathPoints.length >= 3) {
          out.push(it);
        }
      } else if (it.typename === "CompoundPathItem") {
        _crnCollectPathItems(it.pathItems, out);
      } else if (it.typename === "GroupItem") {
        _crnCollectPathItems(it.pageItems, out);
      }
    } catch (e) {}
  }
}

/* ---------- Non-Destructive Metadata Serialization (ES3) ---------- */

function _crnSnapshotPath(pathItem) {
  var pts = [];
  for (var i = 0; i < pathItem.pathPoints.length; i++) {
    var pp = pathItem.pathPoints[i];
    pts.push({
      a: [Math.round(pp.anchor[0] * 1000) / 1000, Math.round(pp.anchor[1] * 1000) / 1000],
      l: [Math.round(pp.leftDirection[0] * 1000) / 1000, Math.round(pp.leftDirection[1] * 1000) / 1000],
      r: [Math.round(pp.rightDirection[0] * 1000) / 1000, Math.round(pp.rightDirection[1] * 1000) / 1000],
      t: (pp.pointType === PointType.SMOOTH) ? 1 : 0
    });
  }
  return { closed: !!pathItem.closed, pts: pts };
}

function _crnReadMeta(pathItem) {
  try {
    var note = String(pathItem.note || "");
    var idx = note.indexOf(_ARTIS_CORNER_META_PREFIX);
    if (idx < 0) return null;
    var jsonStr = note.substring(idx + _ARTIS_CORNER_META_PREFIX.length);
    var endIdx = jsonStr.indexOf("\n");
    if (endIdx >= 0) jsonStr = jsonStr.substring(0, endIdx);
    return eval("(" + jsonStr + ")");
  } catch (e) {
    return null;
  }
}

function _crnWriteMeta(pathItem, metaObj) {
  try {
    var note = String(pathItem.note || "");
    var idx = note.indexOf(_ARTIS_CORNER_META_PREFIX);
    var line = _ARTIS_CORNER_META_PREFIX + _serialize(metaObj);
    if (idx >= 0) {
      var after = note.indexOf("\n", idx);
      var prefix = note.substring(0, idx);
      var suffix = (after >= 0) ? note.substring(after) : "";
      pathItem.note = prefix + line + suffix;
    } else {
      pathItem.note = note ? (note + "\n" + line) : line;
    }
  } catch (e) {}
}

function _crnClearMeta(pathItem) {
  try {
    var note = String(pathItem.note || "");
    var idx = note.indexOf(_ARTIS_CORNER_META_PREFIX);
    if (idx < 0) return;
    var after = note.indexOf("\n", idx);
    var prefix = note.substring(0, idx).replace(/\n$/, "");
    var suffix = (after >= 0) ? note.substring(after + 1) : "";
    pathItem.note = (prefix && suffix) ? (prefix + "\n" + suffix) : (prefix || suffix);
  } catch (e) {}
}

function _crnApplyPointsToPath(pathItem, pts, closed) {
  var coords = [];
  for (var i = 0; i < pts.length; i++) {
    coords.push(pts[i].a);
  }
  pathItem.setEntirePath(coords);
  pathItem.closed = !!closed;
  for (var j = 0; j < pts.length && j < pathItem.pathPoints.length; j++) {
    var pp = pathItem.pathPoints[j];
    pp.anchor = pts[j].a;
    pp.leftDirection = pts[j].l;
    pp.rightDirection = pts[j].r;
    pp.pointType = pts[j].t ? PointType.SMOOTH : PointType.CORNER;
  }
}

/* ---------- Polygon Orientation & Quadrant Mapping ---------- */

function _crnSignedArea(pts) {
  var n = pts.length;
  var area2 = 0;
  for (var i = 0; i < n; i++) {
    var p1 = pts[i].a;
    var p2 = pts[(i + 1) % n].a;
    area2 += (p1[0] * p2[1] - p2[0] * p1[1]);
  }
  return area2 * 0.5;
}

function _crnBounds(pts) {
  var minX = 1e12, maxX = -1e12, minY = 1e12, maxY = -1e12;
  for (var i = 0; i < pts.length; i++) {
    var x = pts[i].a[0], y = pts[i].a[1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return {
    left: minX, right: maxX, bottom: minY, top: maxY,
    cx: (minX + maxX) * 0.5, cy: (minY + maxY) * 0.5,
    w: maxX - minX, h: maxY - minY
  };
}

function _crnQuadrant(pt, bounds) {
  // Illustrator Y-up: top > bottom
  var isLeft = pt[0] <= bounds.cx + 0.001;
  var isTop = pt[1] >= bounds.cy - 0.001;
  if (isLeft && isTop) return "tl";
  if (!isLeft && isTop) return "tr";
  if (!isLeft && !isTop) return "br";
  return "bl";
}

function _crnRadiusForVertex(pt, bounds, o) {
  if (o.linked) {
    return o.radius;
  }
  var q = _crnQuadrant(pt, bounds);
  if (q === "tl") return o.tl;
  if (q === "tr") return o.tr;
  if (q === "br") return o.br;
  return o.bl;
}

/* ---------- Core Corner Geometry Builder ---------- */

function _crnBuildPath(baseSnap, selectedFlags, o) {
  var pts = baseSnap.pts;
  var closed = baseSnap.closed;
  var n = pts.length;
  if (n < 3) return { pts: pts, roundedCount: 0 };

  var bounds = _crnBounds(pts);
  var area = closed ? _crnSignedArea(pts) : 0; // >0 = CCW in Y-up, <0 = CW in Y-up
  var target = o.target || "all";
  var minAng = (typeof o.minAngle === "number" && !isNaN(o.minAngle)) ? o.minAngle : 1;
  var maxAng = (typeof o.maxAngle === "number" && !isNaN(o.maxAngle)) ? o.maxAngle : 178;
  var style = o.style || "round";
  var method = o.method || "absolute";
  var unit = o.unit || "mm";
  var smooth = Math.max(0, Math.min(1, (Number(o.smoothness) || 0) / 100));

  // Pass 1: evaluate each vertex's eligibility and desired tangent distance
  var info = [];
  for (var i = 0; i < n; i++) {
    var rec = { eligible: false, dWant: 0, theta: 0, L1: 0, L2: 0, ux: 0, uy: 0, vx: 0, vy: 0 };
    info.push(rec);

    if (!closed && (i === 0 || i === n - 1)) continue;
    if (target === "selected" && selectedFlags && !selectedFlags[i]) continue;

    var prevIdx = (i - 1 + n) % n;
    var nextIdx = (i + 1) % n;
    var prev = pts[prevIdx];
    var curr = pts[i];
    var next = pts[nextIdx];

    // Check that incoming and outgoing segments at this vertex are straight (or corner)
    var inStraight = _crnNear(curr.l, curr.a) && _crnNear(prev.r, prev.a);
    var outStraight = _crnNear(curr.r, curr.a) && _crnNear(next.l, next.a);
    if (!inStraight || !outStraight) continue;

    var L1 = _crnDist(curr.a, prev.a);
    var L2 = _crnDist(curr.a, next.a);
    if (L1 < 0.05 || L2 < 0.05) continue;

    var ux = (prev.a[0] - curr.a[0]) / L1;
    var uy = (prev.a[1] - curr.a[1]) / L1;
    var vx = (next.a[0] - curr.a[0]) / L2;
    var vy = (next.a[1] - curr.a[1]) / L2;

    var dot = ux * vx + uy * vy;
    if (dot > 1) dot = 1;
    if (dot < -1) dot = -1;
    var theta = Math.acos(dot);
    var deg = theta * (180 / Math.PI);
    if (deg < minAng || deg > maxAng) continue;

    // Convex vs Concave check for closed polygons
    if (closed && (target === "convex" || target === "concave")) {
      // Edge in = curr - prev = (-ux, -uy), edge out = next - curr = (vx, vy)
      // Cross = (-ux)*vy - (-uy)*vx = uy*vx - ux*vy
      var cross = uy * vx - ux * vy;
      var isConvex = (area > 0) ? (cross > 0) : (cross < 0);
      if (target === "convex" && !isConvex) continue;
      if (target === "concave" && isConvex) continue;
    }

    var rawVal = _crnRadiusForVertex(curr.a, bounds, o);
    if (!rawVal || rawVal <= 0) continue;

    var dWant = 0;
    if (unit === "%") {
      var pct = Math.max(0, Math.min(100, rawVal));
      dWant = (pct / 100) * Math.min(L1, L2) * 0.5;
    } else {
      var rPt = _crnToPt(rawVal, unit);
      if (method === "relative") {
        dWant = rPt;
      } else {
        var halfTan = Math.tan(theta * 0.5);
        dWant = (halfTan > 0.001) ? (rPt / halfTan) : rPt;
      }
    }

    if (dWant <= 0.01) continue;
    rec.eligible = true;
    rec.dWant = dWant;
    rec.theta = theta;
    rec.L1 = L1;
    rec.L2 = L2;
    rec.ux = ux;
    rec.uy = uy;
    rec.vx = vx;
    rec.vy = vy;
  }

  // Pass 2: clamp distances safely against neighboring corners so edges never overlap
  var newPts = [];
  var roundedCount = 0;

  for (var k = 0; k < n; k++) {
    var c = info[k];
    var orig = pts[k];
    if (!c.eligible) {
      newPts.push(orig);
      continue;
    }

    var pIdx = (k - 1 + n) % n;
    var nIdx = (k + 1) % n;
    var prevWillRound = info[pIdx] && info[pIdx].eligible;
    var nextWillRound = info[nIdx] && info[nIdx].eligible;

    var maxD1 = prevWillRound ? (c.L1 * 0.5) : (c.L1 - 0.02);
    var maxD2 = nextWillRound ? (c.L2 * 0.5) : (c.L2 - 0.02);
    var maxD = Math.min(maxD1, maxD2);
    if (maxD <= 0.02) {
      newPts.push(orig);
      continue;
    }

    var d = Math.min(c.dWant, maxD);
    var dEff = d;
    if (style === "squircle" && smooth > 0) {
      dEff = Math.min(d * (1 + 0.55 * smooth), maxD);
    }

    var S = [orig.a[0] + dEff * c.ux, orig.a[1] + dEff * c.uy];
    var E = [orig.a[0] + dEff * c.vx, orig.a[1] + dEff * c.vy];

    roundedCount++;

    if (style === "chamfer") {
      newPts.push({ a: S, l: S, r: S, t: 0 });
      newPts.push({ a: E, l: E, r: E, t: 0 });
    } else if (style === "notch") {
      var Q = [S[0] + E[0] - orig.a[0], S[1] + E[1] - orig.a[1]];
      newPts.push({ a: S, l: S, r: S, t: 0 });
      newPts.push({ a: Q, l: Q, r: Q, t: 0 });
      newPts.push({ a: E, l: E, r: E, t: 0 });
    } else if (style === "inverted") {
      // Inward perpendicular to u pointing toward v side, and to v pointing toward u side
      var dotUV = c.ux * c.vx + c.uy * c.vy;
      var nux = c.vx - dotUV * c.ux;
      var nuy = c.vy - dotUV * c.uy;
      var nuLen = Math.sqrt(nux * nux + nuy * nuy) || 1;
      nux /= nuLen; nuy /= nuLen;

      var nvx = c.ux - dotUV * c.vx;
      var nvy = c.uy - dotUV * c.vy;
      var nvLen = Math.sqrt(nvx * nvx + nvy * nvy) || 1;
      nvx /= nvLen; nvy /= nvLen;

      var hInv = (4 / 3) * dEff * Math.tan(c.theta * 0.25);
      newPts.push({
        a: S,
        l: S,
        r: [S[0] + hInv * nux, S[1] + hInv * nuy],
        t: 0
      });
      newPts.push({
        a: E,
        l: [E[0] + hInv * nvx, E[1] + hInv * nvy],
        r: E,
        t: 0
      });
    } else if (style === "squircle") {
      var alphaS = Math.PI - c.theta;
      var rEffS = dEff * Math.tan(c.theta * 0.5);
      var kBase = (4 / 3) * rEffS * Math.tan(alphaS * 0.25);
      var hS = Math.min(dEff * 0.92, kBase * (1 + 0.32 * smooth));
      newPts.push({
        a: S,
        l: S,
        r: [S[0] - hS * c.ux, S[1] - hS * c.uy],
        t: 0
      });
      newPts.push({
        a: E,
        l: [E[0] - hS * c.vx, E[1] - hS * c.vy],
        r: E,
        t: 0
      });
    } else {
      // Standard circular arc (round)
      var alpha = Math.PI - c.theta;
      var rEff = dEff * Math.tan(c.theta * 0.5);
      var h = (4 / 3) * rEff * Math.tan(alpha * 0.25);
      newPts.push({
        a: S,
        l: S,
        r: [S[0] - h * c.ux, S[1] - h * c.uy],
        t: 0
      });
      newPts.push({
        a: E,
        l: [E[0] - h * c.vx, E[1] - h * c.vy],
        r: E,
        t: 0
      });
    }
  }

  return { pts: newPts, roundedCount: roundedCount };
}

/* ---------- Live Round Corners Effect Helper ---------- */

function _crnApplyLiveEffect(pathItem, radiusPt) {
  var xml = '<LiveEffect name="Adobe Round Corners"><Dict data="R radius ' +
    (Math.round(radiusPt * 1000) / 1000) + ' "/></LiveEffect>';
  pathItem.applyEffect(xml);
}

/* ============================================================================
 * PUBLIC API (Artis_Corners_*)
 * ========================================================================== */

function Artis_Corners_inspect() {
  try {
    if (app.documents.length === 0) return _err("No open document.");
    var doc = app.activeDocument;
    if (!doc.selection || doc.selection.length === 0) {
      return _err("Select one or more vector paths first.");
    }

    var paths = [];
    _crnCollectPathItems(doc.selection, paths);
    if (paths.length === 0) {
      return _err("No editable vector paths in selection.");
    }

    var totalAnchors = 0;
    var selectedAnchors = 0;
    var reeditableCount = 0;
    var minX = 1e12, maxX = -1e12, minY = 1e12, maxY = -1e12;
    var sampleOpts = null;

    for (var i = 0; i < paths.length; i++) {
      var p = paths[i];
      totalAnchors += p.pathPoints.length;
      for (var j = 0; j < p.pathPoints.length; j++) {
        if (p.pathPoints[j].selected === PathPointSelection.ANCHORPOINT) {
          selectedAnchors++;
        }
      }
      var meta = _crnReadMeta(p);
      if (meta && meta.orig) {
        reeditableCount++;
        if (!sampleOpts && meta.opts) sampleOpts = meta.opts;
      }
      var gb = p.geometricBounds;
      if (gb[0] < minX) minX = gb[0];
      if (gb[1] > maxY) maxY = gb[1];
      if (gb[2] > maxX) maxX = gb[2];
      if (gb[3] < minY) minY = gb[3];
    }

    var wPt = Math.max(0, maxX - minX);
    var hPt = Math.max(0, maxY - minY);

    return _ok(
      paths.length + " path(s), " + totalAnchors + " pts" +
      (selectedAnchors > 0 ? (" (" + selectedAnchors + " selected)") : ""),
      [],
      {
        paths: paths.length,
        anchors: totalAnchors,
        selectedAnchors: selectedAnchors,
        reeditable: reeditableCount,
        widthPt: Math.round(wPt * 100) / 100,
        heightPt: Math.round(hPt * 100) / 100,
        sampleOpts: sampleOpts
      }
    );
  } catch (e) {
    return _err("Inspect error: " + e.message);
  }
}

function Artis_Corners_apply(opts) {
  try {
    if (app.documents.length === 0) return _err("No open document.");
    var doc = app.activeDocument;
    if (!doc.selection || doc.selection.length === 0) {
      return _err("Select one or more vector paths first.");
    }

    var o = opts || {};
    var paths = [];
    _crnCollectPathItems(doc.selection, paths);
    if (paths.length === 0) {
      return _err("No editable vector paths in selection.");
    }

    var applyMode = o.applyMode || "edit";
    var unit = o.unit || "mm";

    // Live Round Corners Effect mode
    if (applyMode === "live") {
      var rLive = (unit === "%") ? 10 : _crnToPt(o.radius, unit);
      if (rLive <= 0) return _err("Enter a positive radius for Live Effect.");
      var liveCount = 0;
      for (var li = 0; li < paths.length; li++) {
        _crnApplyLiveEffect(paths[li], rLive);
        liveCount++;
      }
      return _ok("Applied Live Round Corners to " + liveCount + " path(s).");
    }

    var modifiedPaths = 0;
    var totalCorners = 0;
    var warnings = [];

    for (var i = 0; i < paths.length; i++) {
      var p = paths[i];
      var targetPath = p;

      if (applyMode === "duplicate") {
        targetPath = p.duplicate(p, ElementPlacement.PLACEBEFORE);
        p.selected = false;
        targetPath.selected = true;
      }

      // Capture selected anchor flags before restoring original snapshot
      var selFlags = null;
      if (o.target === "selected") {
        selFlags = [];
        var anySel = false;
        for (var s = 0; s < targetPath.pathPoints.length; s++) {
          var isSel = (targetPath.pathPoints[s].selected === PathPointSelection.ANCHORPOINT);
          selFlags.push(isSel);
          if (isSel) anySel = true;
        }
        if (!anySel) {
          continue;
        }
      }

      // Re-editable workflow: use stored original sharp vertices if available
      // (only when not in "selected" anchor mode, since anchor indices differ)
      var meta = _crnReadMeta(targetPath);
      var baseSnap = null;
      if (o.target !== "selected" && meta && meta.orig && meta.orig.pts && meta.orig.pts.length >= 3) {
        var origB = _crnBounds(meta.orig.pts);
        var currGb = targetPath.geometricBounds;
        var currW = Math.abs(currGb[2] - currGb[0]);
        var currH = Math.abs(currGb[1] - currGb[3]);
        var currCx = (currGb[0] + currGb[2]) * 0.5;
        var currCy = (currGb[1] + currGb[3]) * 0.5;
        var sizeChanged = (origB.w > 1 && Math.abs(currW - origB.w) / origB.w > 0.08) ||
                          (origB.h > 1 && Math.abs(currH - origB.h) / origB.h > 0.08);
        if (!sizeChanged) {
          var dx = currCx - origB.cx;
          var dy = currCy - origB.cy;
          if (Math.abs(dx) > 0.25 || Math.abs(dy) > 0.25) {
            var shiftedPts = [];
            for (var sp = 0; sp < meta.orig.pts.length; sp++) {
              var pt0 = meta.orig.pts[sp];
              shiftedPts.push({
                a: [pt0.a[0] + dx, pt0.a[1] + dy],
                l: [pt0.l[0] + dx, pt0.l[1] + dy],
                r: [pt0.r[0] + dx, pt0.r[1] + dy],
                t: pt0.t
              });
            }
            baseSnap = { closed: meta.orig.closed, pts: shiftedPts };
          } else {
            baseSnap = meta.orig;
          }
        }
      }
      if (!baseSnap) {
        baseSnap = _crnSnapshotPath(targetPath);
      }

      var built = _crnBuildPath(baseSnap, selFlags, o);
      if (built.roundedCount > 0) {
        _crnApplyPointsToPath(targetPath, built.pts, baseSnap.closed);
        if (o.target !== "selected") {
          _crnWriteMeta(targetPath, {
            orig: baseSnap,
            opts: {
              style: o.style,
              unit: o.unit,
              method: o.method,
              linked: !!o.linked,
              radius: o.radius,
              tl: o.tl, tr: o.tr, br: o.br, bl: o.bl,
              smoothness: o.smoothness,
              target: o.target,
              minAngle: o.minAngle,
              maxAngle: o.maxAngle
            }
          });
        }
        modifiedPaths++;
        totalCorners += built.roundedCount;
      }
    }

    if (modifiedPaths === 0) {
      if (o.target === "selected") {
        return _err("No sharp selected anchor points found. Use Direct Selection (A) to pick corner anchors.");
      }
      return _err("No eligible sharp corners found (check radius, target filter, or angle range).");
    }

    return _ok(
      "Styled " + totalCorners + " corner(s) on " + modifiedPaths + " path(s).",
      warnings,
      { paths: modifiedPaths, corners: totalCorners }
    );
  } catch (e) {
    return _err("Corners error: " + e.message);
  }
}

function Artis_Corners_reset() {
  try {
    if (app.documents.length === 0) return _err("No open document.");
    var doc = app.activeDocument;
    if (!doc.selection || doc.selection.length === 0) {
      return _err("Select one or more vector paths first.");
    }

    var paths = [];
    _crnCollectPathItems(doc.selection, paths);
    if (paths.length === 0) {
      return _err("No editable vector paths in selection.");
    }

    var restored = 0;
    var flattened = 0;

    for (var i = 0; i < paths.length; i++) {
      var p = paths[i];
      var meta = _crnReadMeta(p);
      if (meta && meta.orig && meta.orig.pts && meta.orig.pts.length >= 3) {
        _crnApplyPointsToPath(p, meta.orig.pts, meta.orig.closed);
        _crnClearMeta(p);
        restored++;
      } else {
        // Fallback: remove handles on all points to sharpen curves
        for (var j = 0; j < p.pathPoints.length; j++) {
          var pp = p.pathPoints[j];
          pp.leftDirection = pp.anchor;
          pp.rightDirection = pp.anchor;
          pp.pointType = PointType.CORNER;
        }
        flattened++;
      }
    }

    if (restored > 0) {
      return _ok("Restored original sharp corners on " + restored + " path(s)" + (flattened ? (" + sharpened " + flattened) : "") + ".");
    }
    return _ok("Sharpened handles on " + flattened + " path(s).");
  } catch (e) {
    return _err("Reset error: " + e.message);
  }
}
