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
  try { pathItem.selected = true; } catch (e) {}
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

/* ---------- Sharp-Corner Reconstructor (Un-Round / Unify Any Rounded Path) ---------- */

function _crnIntersectLines(l1, l2) {
  var det = l1.dx * l2.dy - l1.dy * l2.dx;
  if (Math.abs(det) < 0.015) return null;
  var rx = l2.p[0] - l1.p[0];
  var ry = l2.p[1] - l1.p[1];
  var t = (rx * l2.dy - ry * l2.dx) / det;
  return [l1.p[0] + t * l1.dx, l1.p[1] + t * l1.dy];
}

function _crnSameLine(l1, l2) {
  var dot = Math.abs(l1.dx * l2.dx + l1.dy * l2.dy);
  if (dot < 0.998) return false;
  var rx = l2.p[0] - l1.p[0];
  var ry = l2.p[1] - l1.p[1];
  var perp = Math.abs(rx * l1.dy - ry * l1.dx);
  return perp < 0.75;
}

function _crnReconstructSharp(snap) {
  if (!snap || !snap.closed || !snap.pts || snap.pts.length < 4) return null;
  var pts = snap.pts;
  var n = pts.length;
  var b = _crnBounds(pts);
  var maxDim = Math.max(b.w, b.h);
  if (maxDim < 1) return null;

  var edges = [];
  var hasCurve = false;

  // Classify each segment as straight or curved
  var segStraight = [];
  for (var i = 0; i < n; i++) {
    var p1 = pts[i];
    var p2 = pts[(i + 1) % n];
    var len = _crnDist(p1.a, p2.a);
    var isStr = _crnNear(p1.r, p1.a) && _crnNear(p2.l, p2.a);
    if (!isStr) hasCurve = true;
    segStraight.push(isStr && len > 0.25);
  }

  // Case 1: Path has curved corners (native Rounded Rectangles, Live Corners, Squircles, Inverted, Pills)
  if (hasCurve) {
    for (var j = 0; j < n; j++) {
      var a = pts[j];
      var c = pts[(j + 1) % n];
      if (segStraight[j]) {
        var d = _crnDist(a.a, c.a);
        var line = { p: a.a, dx: (c.a[0] - a.a[0]) / d, dy: (c.a[1] - a.a[1]) / d };
        if (edges.length === 0 || !_crnSameLine(edges[edges.length - 1], line)) {
          edges.push(line);
        }
      } else {
        // Check if vertex a is a smooth tangent apex joining two curved segments (e.g. full Pill)
        var prevIdx = (j - 1 + n) % n;
        if (!segStraight[prevIdx]) {
          var hl = _crnDist(a.a, a.l);
          var hr = _crnDist(a.a, a.r);
          if (hl > 0.1 && hr > 0.1) {
            var lx = (a.a[0] - a.l[0]) / hl, ly = (a.a[1] - a.l[1]) / hl;
            var rx = (a.r[0] - a.a[0]) / hr, ry = (a.r[1] - a.a[1]) / hr;
            if (lx * rx + ly * ry > 0.98) {
              var tLine = { p: a.a, dx: rx, dy: ry };
              if (edges.length === 0 || !_crnSameLine(edges[edges.length - 1], tLine)) {
                edges.push(tLine);
              }
            }
          }
        }
      }
    }

    // Merge wrap-around collinear edge
    if (edges.length > 2 && _crnSameLine(edges[0], edges[edges.length - 1])) {
      edges.pop();
    }

    if (edges.length >= 3) {
      var sharpPts = [];
      var margin = maxDim * 0.65 + 24;
      var valid = true;
      for (var k = 0; k < edges.length; k++) {
        var inter = _crnIntersectLines(edges[k], edges[(k + 1) % edges.length]);
        if (!inter ||
            inter[0] < b.left - margin || inter[0] > b.right + margin ||
            inter[1] < b.bottom - margin || inter[1] > b.top + margin) {
          valid = false;
          break;
        }
        sharpPts.push({ a: inter, l: inter, r: inter, t: 0 });
      }
      if (valid && sharpPts.length >= 3) {
        return { closed: true, pts: sharpPts };
      }
    }
    return null;
  }

  // Case 2: External chamfered or notched rectangle (all straight, n > 4, segments on all 4 bbox edges)
  if (!hasCurve && (n === 8 || n === 12)) {
    var eps = 0.75;
    var topLen = 0, botLen = 0, leftLen = 0, rightLen = 0, otherMax = 0;
    for (var m = 0; m < n; m++) {
      var u = pts[m].a;
      var v = pts[(m + 1) % n].a;
      var segL = _crnDist(u, v);
      if (Math.abs(u[1] - b.top) < eps && Math.abs(v[1] - b.top) < eps) topLen += segL;
      else if (Math.abs(u[1] - b.bottom) < eps && Math.abs(v[1] - b.bottom) < eps) botLen += segL;
      else if (Math.abs(u[0] - b.left) < eps && Math.abs(v[0] - b.left) < eps) leftLen += segL;
      else if (Math.abs(u[0] - b.right) < eps && Math.abs(v[0] - b.right) < eps) rightLen += segL;
      else if (segL > otherMax) otherMax = segL;
    }
    var minSide = Math.min(topLen, botLen, leftLen, rightLen);
    if (minSide > 1 && (n === 12 || minSide > otherMax * 1.12)) {
      var tl = [b.left, b.top];
      var tr = [b.right, b.top];
      var br = [b.right, b.bottom];
      var bl = [b.left, b.bottom];
      return {
        closed: true,
        pts: [
          { a: tl, l: tl, r: tl, t: 0 },
          { a: tr, l: tr, r: tr, t: 0 },
          { a: br, l: br, r: br, t: 0 },
          { a: bl, l: bl, r: bl, t: 0 }
        ]
      };
    }
  }

  return null;
}

/* ---------- Core Corner Geometry Builder ---------- */

function _crnBuildPath(baseSnap, selectedFlags, o, opticalFactor) {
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
  var scaleMode = o.scaleMode || ((o.unit === "%") ? "percent" : "fixed");
  var unit = (scaleMode === "percent") ? "%" : (o.unit || "mm");
  var optMul = (scaleMode === "smart" && opticalFactor > 0) ? opticalFactor : 1;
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
    if (unit === "%" || scaleMode === "percent") {
      var pct = Math.max(0, Math.min(100, rawVal));
      dWant = (pct / 100) * Math.min(L1, L2) * 0.5;
    } else {
      var rPt = _crnToPt(rawVal, unit) * optMul;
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
    if (!doc.selection || doc.selection.typename === "TextRange" || doc.selection.length === 0) {
      return _err("Select one or more vector paths first (exit text editing).");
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
    if (!doc.selection || doc.selection.typename === "TextRange" || doc.selection.length === 0) {
      return _err("Select one or more vector paths first (exit text editing).");
    }

    var o = opts || {};
    var paths = [];
    _crnCollectPathItems(doc.selection, paths);
    if (paths.length === 0) {
      return _err("No editable vector paths in selection.");
    }

    var applyMode = o.applyMode || "edit";
    var scaleMode = o.scaleMode || ((o.unit === "%") ? "percent" : "fixed");
    var unit = (scaleMode === "percent") ? "%" : (o.unit || "mm");
    if (o.linked !== false && !(parseFloat(o.radius) > 0)) {
      return _err("Enter a positive corner radius (> 0) or click Sharpen/Reset.");
    }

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

    // For Smart (Optical sqrt) multi-shape scaling, compute geometric mean short side across selection
    var refShortPt = 0;
    if (scaleMode === "smart" && paths.length > 1) {
      var logSum = 0;
      var logCount = 0;
      for (var gi = 0; gi < paths.length; gi++) {
        try {
          var gbb = paths[gi].geometricBounds;
          var sw = Math.min(Math.abs(gbb[2] - gbb[0]), Math.abs(gbb[1] - gbb[3]));
          if (sw > 0.5) {
            logSum += Math.log(sw);
            logCount++;
          }
        } catch (eg) {}
      }
      if (logCount > 0) refShortPt = Math.exp(logSum / logCount);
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
        var rawSnap = _crnSnapshotPath(targetPath);
        if (o.target !== "selected") {
          var reconstructed = _crnReconstructSharp(rawSnap);
          baseSnap = reconstructed ? reconstructed : rawSnap;
        } else {
          baseSnap = rawSnap;
        }
      }

      // If all requested radii are 0, sharpen/restore the base polygon cleanly
      var allZero = o.linked
        ? (!o.radius || o.radius <= 0)
        : ((!o.tl || o.tl <= 0) && (!o.tr || o.tr <= 0) && (!o.br || o.br <= 0) && (!o.bl || o.bl <= 0));
      if (allZero && o.target !== "selected") {
        _crnApplyPointsToPath(targetPath, baseSnap.pts, baseSnap.closed);
        _crnClearMeta(targetPath);
        modifiedPaths++;
        totalCorners += baseSnap.pts.length;
        continue;
      }

      var optFactor = 1;
      if (scaleMode === "smart" && refShortPt > 0.5) {
        var bSnap = _crnBounds(baseSnap.pts);
        var thisShort = Math.min(bSnap.w, bSnap.h);
        if (thisShort > 0.5) {
          optFactor = Math.sqrt(thisShort / refShortPt);
        }
      }

      var built = _crnBuildPath(baseSnap, selFlags, o, optFactor);
      if (built.roundedCount > 0) {
        _crnApplyPointsToPath(targetPath, built.pts, baseSnap.closed);
        if (o.target !== "selected") {
          _crnWriteMeta(targetPath, {
            orig: baseSnap,
            opts: {
              style: o.style,
              scaleMode: scaleMode,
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
    if (!doc.selection || doc.selection.typename === "TextRange" || doc.selection.length === 0) {
      return _err("Select one or more vector paths first (exit text editing).");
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
        var reconstructedReset = _crnReconstructSharp(_crnSnapshotPath(p));
        if (reconstructedReset) {
          _crnApplyPointsToPath(p, reconstructedReset.pts, reconstructedReset.closed);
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
    }

    if (restored > 0) {
      return _ok("Restored original sharp corners on " + restored + " path(s)" + (flattened ? (" + sharpened " + flattened) : "") + ".");
    }
    return _ok("Sharpened handles on " + flattened + " path(s).");
  } catch (e) {
    return _err("Reset error: " + e.message);
  }
}
