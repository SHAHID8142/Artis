/* ============================================================================
 * ARTIS FORMA SETTING — PRO BOOK CTP MAKER ENGINE (Strict ES3 ExtendScript)
 * Production Offset CTP Book Workflow:
 *   - Built-in Pre-Plate Check (Missing links w/ names, Multi-color/rich-black
 *     body text, White Overprint trap, RGB images/vectors, >300% TAC, <300 PPI,
 *     Hairlines, Mixed Artboards) + click-to-locate + 1-click Fix Safe
 *   - Bulletproof Active .ai (open doc picker, recursive sublayers + locked
 *     layers/items, 0.5pt interior clip guard) AND External Multi-Page PDF
 *   - Minimal Press-Room Marks with Unified Mark Distance (d):
 *       * 4-Corner (or custom) bold OUTLINED vertical C/M/Y/K boxes
 *       * Single-row bottom strip: Press Notes (Left) | Short Cut+(+) (Mid) |
 *         Bold Forma 1A/1B (Right) — saves ~35 pt of gripper space
 *       * Fixed Center (+) at sheet junction
 *   - Zero-Tolerance Pre-Save Pipeline (verified before every save):
 *       1. Unlink / Embed ALL PlacedItems (0 links remaining)
 *       2. Set 300 PPI Raster Effects + Expand Appearance (expandStyle)
 *       3. Outline ALL Live Fonts (artwork + Forma labels + Press Notes: 0 live text)
 *       4. Color Pass: 1C Gray (pure K-only) OR RGB->CMYK (with Pure K100
 *          Overprint for black body text, keeping originals untouched unless
 *          user explicitly enables Master Link conversion)
 *
 * Namespace: Artis_Forma_*
 * ========================================================================== */

var _artisFormaRun = {};
var _artisFormaCheckCache = {};

/* ----------------------------------------------------------------------------
 * 1. CORE COLOR, FONT, OUTLINE & MARK HELPERS
 * -------------------------------------------------------------------------- */

function _formaDocUnit(doc) {
  try {
    var ru = doc.rulerUnits;
    if (ru === RulerUnits.Inches) return "in";
    if (ru === RulerUnits.Centimeters) return "cm";
    if (ru === RulerUnits.Points) return "pt";
    if (ru === RulerUnits.Pixels) return "px";
    return "mm";
  } catch (e) {
    return "mm";
  }
}

function _formaTrimStr(s) {
  return String(s || "").replace(/^\s+|\s+$/g, "");
}

function _formaFindDocByName(name) {
  if (!name) return null;
  for (var i = 0; i < app.documents.length; i++) {
    if (app.documents[i].name === name) return app.documents[i];
  }
  return null;
}

function _formaIsTemplateDoc(doc) {
  if (!doc) return false;
  try {
    var cnt = doc.artboards.length;
    if (cnt !== 4 && cnt !== 8 && cnt !== 16) return false;
    if (doc.artboards[0].name.indexOf("[R") !== -1) return true;
    try {
      var ml = doc.layers.getByName("Printing & Color Marks");
      if (ml) return true;
    } catch (eM) {}
  } catch (e) {}
  return false;
}

function _formaIsGeneratedFormaDoc(doc) {
  if (!doc) return false;
  if (_formaIsTemplateDoc(doc)) return true;
  try {
    if (doc.artboards.length === 2 && doc.layers.getByName("Printing & Color Marks")) return true;
  } catch (e) {}
  return false;
}

function _formaGetDocFolderPath(doc) {
  try {
    if (doc && doc.path && doc.path.exists) return doc.path.fsName;
  } catch (e) {}
  return "";
}

function _formaGetRegColor(doc) {
  try {
    for (var i = 0; i < doc.spots.length; i++) {
      if (doc.spots[i].colorType === ColorModel.REGISTRATION) {
        var sc = new SpotColor();
        sc.spot = doc.spots[i];
        sc.tint = 100;
        return sc;
      }
    }
  } catch (e1) {}
  try {
    return doc.swatches.getByName("[Registration]").color;
  } catch (e2) {}
  return _makeCmyk(100, 100, 100, 100);
}

function _formaResolveMarksColor(doc, colorMode, marksInk, channels) {
  if (marksInk === "k100") return _makeCmyk(0, 0, 0, 100);
  if (marksInk === "registration") return _formaGetRegColor(doc);
  if (colorMode === "k1") return _makeCmyk(0, 0, 0, 100);
  if (colorMode === "custom" && channels) {
    var cOn = !!channels.c, mOn = !!channels.m, yOn = !!channels.y, kOn = !!channels.k;
    if ((cOn || mOn || yOn || kOn) && !(cOn && mOn && yOn && kOn)) {
      return _makeCmyk(cOn ? 100 : 0, mOn ? 100 : 0, yOn ? 100 : 0, kOn ? 100 : 0);
    }
  }
  return _formaGetRegColor(doc);
}

function _formaPickFont(isBold) {
  var names = isBold
    ? ["Arial-BoldMT", "Helvetica-Bold", "MyriadPro-Bold", "ArialMT"]
    : ["ArialMT", "Helvetica", "MyriadPro-Regular"];
  for (var i = 0; i < names.length; i++) {
    try { return app.textFonts.getByName(names[i]); } catch (e) {}
  }
  return null;
}

function _formaApplySafeTextStyle(tf, fontSize, fillColor, isBold) {
  var selectedFont = _formaPickFont(isBold);
  try {
    tf.textRange.characterAttributes.size = fontSize;
    tf.textRange.characterAttributes.fillColor = fillColor;
    if (selectedFont) tf.textRange.characterAttributes.textFont = selectedFont;
  } catch (e) {
    try {
      for (var i = 0; i < tf.characters.length; i++) {
        var ca = tf.characters[i].characterAttributes;
        ca.size = fontSize;
        ca.fillColor = fillColor;
        if (selectedFont) ca.textFont = selectedFont;
      }
    } catch (e2) {}
  }
}

function _formaOutlineTextFrame(tf, outlinedName) {
  if (!tf) return null;
  try {
    var outGrp = tf.createOutline();
    if (outGrp && outlinedName) outGrp.name = outlinedName;
    return outGrp;
  } catch (e) {
    return null;
  }
}

function _formaDrawLine(layer, x1, y1, x2, y2, color, weight) {
  var p = layer.pathItems.add();
  p.setEntirePath([[x1, y1], [x2, y2]]);
  p.filled = false;
  p.stroked = true;
  p.strokeColor = color;
  p.strokeWidth = weight || 0.5;
  return p;
}

function _formaDrawPlusMark(layer, cx, cy, regColor, arm, wt) {
  var a = arm || 5.5;
  var t = wt || 0.9;
  _formaDrawLine(layer, cx - a, cy, cx + a, cy, regColor, t);
  _formaDrawLine(layer, cx, cy - a, cx, cy + a, regColor, t);
}

/* Bold, 90-degree rotated, IMMEDIATELY OUTLINED C/M/Y/K vertical color boxes */
function _formaDrawVerticalColorBoxes(layer, leftX, bottomY, regColor, colorItems, parentGroup) {
  if (!colorItems || colorItems.length === 0) return;
  var boxSize = 11;
  var gap = 1.5;
  var white = _makeCmyk(0, 0, 0, 0);
  var target = parentGroup || layer;

  for (var i = 0; i < colorItems.length; i++) {
    var boxTopY = bottomY + boxSize + i * (boxSize + gap);
    var boxCx = leftX + boxSize * 0.5;
    var boxCy = boxTopY - boxSize * 0.5;

    var rect = target.pathItems.rectangle(boxTopY, leftX, boxSize, boxSize);
    rect.filled = true;
    rect.fillColor = colorItems[i].fillColorObj
      ? colorItems[i].fillColorObj
      : _makeCmyk(colorItems[i].c, colorItems[i].m, colorItems[i].y, colorItems[i].k);
    rect.stroked = true;
    rect.strokeColor = regColor;
    rect.strokeWidth = 0.6;

    var tf = target.textFrames.add();
    tf.contents = colorItems[i].label;
    _formaApplySafeTextStyle(tf, 8.5, white, true);
    tf.rotate(90);
    // Convert immediately to vector outlines so bold C/M/Y/K letters NEVER depend on fonts
    var outlined = _formaOutlineTextFrame(tf, "BoxChar_" + colorItems[i].label);
    if (outlined) {
      var ob = outlined.geometricBounds;
      var ocx = (ob[0] + ob[2]) * 0.5;
      var ocy = (ob[1] + ob[3]) * 0.5;
      outlined.translate(boxCx - ocx, boxCy - ocy);
    } else {
      tf.position = [
        leftX + (boxSize - tf.width) * 0.5 - 0.4,
        boxTopY - (boxSize - tf.height) * 0.5
      ];
    }
  }
}

function _formaDrawColorBoxesForSheet(layer, groupName, sheetBox, pos, markOffsetPt, regColor, colorItems) {
  try {
    var oldGrp = layer.groupItems.getByName(groupName);
    if (oldGrp) oldGrp.remove();
  } catch (eRm) {}
  if (!colorItems || colorItems.length === 0) return;
  var grp = layer.groupItems.add();
  grp.name = groupName;

  var boxSize = 11;
  var d = (typeof markOffsetPt === "number" && markOffsetPt >= 2) ? markOffsetPt : 11.34;
  var startX = sheetBox.x;
  var startY = sheetBox.y;
  var endX = startX + sheetBox.w;
  var endY = startY - sheetBox.h;
  var stackH = colorItems.length * boxSize + Math.max(0, colorItems.length - 1) * 1.5;

  // Exact symmetric Mark Distance (d) outward from left & right page edges
  var leftBarX = startX - d - boxSize;
  var rightBarX = endX + d;
  var p = pos || "4corners";

  if (p === "4corners" || p === "bottom_lr" || p === "bottom_left") {
    _formaDrawVerticalColorBoxes(layer, leftBarX, endY + 4, regColor, colorItems, grp);
  }
  if (p === "4corners" || p === "top_left") {
    _formaDrawVerticalColorBoxes(layer, leftBarX, startY - stackH - 4, regColor, colorItems, grp);
  }
  if (p === "4corners" || p === "bottom_lr" || p === "bottom_right") {
    _formaDrawVerticalColorBoxes(layer, rightBarX, endY + 4, regColor, colorItems, grp);
  }
  if (p === "4corners") {
    _formaDrawVerticalColorBoxes(layer, rightBarX, startY - stackH - 4, regColor, colorItems, grp);
  }
}

function _formaBuildSelectedColorItems(colorMode, channels) {
  if (colorMode === "k1") {
    return [{ label: "K", c: 0, m: 0, y: 0, k: 100 }];
  }
  if (colorMode === "custom" && channels) {
    var out = [];
    if (channels.c) out.push({ label: "C", c: 100, m: 0, y: 0, k: 0 });
    if (channels.m) out.push({ label: "M", c: 0, m: 100, y: 0, k: 0 });
    if (channels.y) out.push({ label: "Y", c: 0, m: 0, y: 100, k: 0 });
    if (channels.k) out.push({ label: "K", c: 0, m: 0, y: 0, k: 100 });
    return out.length ? out : [{ label: "K", c: 0, m: 0, y: 0, k: 100 }];
  }
  return [
    { label: "C", c: 100, m: 0, y: 0, k: 0 },
    { label: "M", c: 0, m: 100, y: 0, k: 0 },
    { label: "Y", c: 0, m: 0, y: 100, k: 0 },
    { label: "K", c: 0, m: 0, y: 0, k: 100 }
  ];
}

function _formaPlaceBottomNoteText(layer, itemName, textStr, startX, sheetW, stripTopY, regColor) {
  if (!textStr) return null;
  var tf = layer.textFrames.add();
  tf.name = itemName;
  tf.contents = textStr;
  var maxW = Math.max(40, (sheetW * 0.5) - 24);
  var sz = 7.5;
  _formaApplySafeTextStyle(tf, sz, regColor, false);
  while (tf.width > maxW && sz > 5.0) {
    sz = Math.round((sz - 0.5) * 10) / 10;
    _formaApplySafeTextStyle(tf, sz, regColor, false);
  }
  tf.left = startX;
  tf.top = stripTopY - Math.max(0, (10 - tf.height) * 0.5);
  return tf;
}

function _formaPlaceBottomFormaLabel(layer, itemName, textStr, endX, stripTopY, regColor) {
  var tf = layer.textFrames.add();
  tf.name = itemName;
  tf.contents = textStr;
  _formaApplySafeTextStyle(tf, 8.5, regColor, true);
  tf.left = endX - tf.width;
  tf.top = stripTopY - Math.max(0, (10 - tf.height) * 0.5);
  return tf;
}

function _formaDrawSheetMarks(doc, layer, sheetBox, sideTag, formaLabel, labelItemName, infoItemName, infoLine, markOpts, colorItems, regColor) {
  var startX = sheetBox.x;
  var startY = sheetBox.y;
  var sheetW = sheetBox.w;
  var sheetH = sheetBox.h;
  var endX = startX + sheetW;
  var endY = startY - sheetH;
  var midX = startX + (sheetW * 0.5);
  var midY = startY - (sheetH * 0.5);

  // Unified Mark Distance (applies uniformly to Left, Right, Top & Bottom marks/text — NOT Center +)
  var d = (typeof markOpts.markOffsetPt === "number" && markOpts.markOffsetPt >= 2) ? markOpts.markOffsetPt : 11.34;
  var stripTopY = endY - d;
  var stripMidY = stripTopY - 5.2;

  // 1. Interior Center (+) mark — always locked at exact sheet center
  if (markOpts.centerPlus !== false) {
    _formaDrawPlusMark(layer, midX, midY, regColor, 6.5, 1.0);
  }

  // 2. Minimal Single-Row Bottom-Center Gripper / Middle Mark (short cut tick + inline +)
  if (markOpts.bottomMid !== false) {
    var tickTop = Math.min(endY - 1.5, stripTopY + 3.5);
    if (tickTop > stripTopY) {
      _formaDrawLine(layer, midX, tickTop, midX, stripTopY, regColor, 0.5);
    }
    _formaDrawPlusMark(layer, midX, stripMidY, regColor, 4.8, 0.85);
  }

  // 3. Minimal Single-Row Bottom-Left Press Notes (exact Mark Distance below artwork)
  if (infoLine) {
    _formaPlaceBottomNoteText(layer, infoItemName, infoLine, startX, sheetW, stripTopY, regColor);
  }

  // 4. Minimal Single-Row Bottom-Right Bold Forma Number (Forma 1A / Forma 1B)
  if (markOpts.formaLabel !== false) {
    _formaPlaceBottomFormaLabel(layer, labelItemName, formaLabel, endX, stripTopY, regColor);
  }

  // 5. Optional Top & Left/Right Middle marks (exact Mark Distance outward)
  if (markOpts.topSideMid) {
    var mLen = 9;
    _formaDrawLine(layer, midX, startY + d, midX, startY + d + mLen, regColor, 0.5);
    _formaDrawPlusMark(layer, midX, startY + d + mLen + 5, regColor, 4.5, 0.8);
    _formaDrawLine(layer, startX - d, midY, startX - d - mLen, midY, regColor, 0.5);
    _formaDrawLine(layer, endX + d, midY, endX + d + mLen, midY, regColor, 0.5);
  }

  // 6. Optional Outer L-Bracket corner cuts (exact Mark Distance outward)
  if (markOpts.outerCuts) {
    var len = 9;
    _regCornerBracket(layer, startX - d, startY + d, -1, 1, len, regColor, 0.35);
    _regCornerBracket(layer, endX + d, startY + d, 1, 1, len, regColor, 0.35);
    _regCornerBracket(layer, startX - d, endY - d, -1, -1, len, regColor, 0.35);
    _regCornerBracket(layer, endX + d, endY - d, 1, -1, len, regColor, 0.35);
  }

  // 7. Vertical Bold Outlined Color Boxes (4 Corners default, exact Mark Distance outward)
  if (markOpts.colorBoxes !== false && colorItems && colorItems.length > 0) {
    _formaDrawColorBoxesForSheet(layer, "ColorBoxes_" + sideTag, sheetBox, markOpts.colorPos || "4corners", d, regColor, colorItems);
  }
}

/* ----------------------------------------------------------------------------
 * 2. PRE-PLATE CHECK ENGINE (Missing Links, Multi-Color Text, White Overprint,
 *    RGB Images/Vectors, >300% TAC, <300 PPI, Hairlines, Mixed Artboards)
 * -------------------------------------------------------------------------- */

function _formaIsWhiteColor(col) {
  if (!col) return false;
  var t = col.typename;
  if (t === "CMYKColor") {
    return (col.cyan <= 0.1 && col.magenta <= 0.1 && col.yellow <= 0.1 && col.black <= 0.1);
  }
  if (t === "RGBColor") {
    return (col.red >= 254 && col.green >= 254 && col.blue >= 254);
  }
  if (t === "GrayColor") {
    return (col.gray <= 0.1);
  }
  return false;
}

function _formaCountActiveInks(col) {
  if (!col || col.typename === "NoColor") return 0;
  var t = col.typename;
  if (t === "CMYKColor") {
    var n = 0;
    if (col.cyan > 1) n++;
    if (col.magenta > 1) n++;
    if (col.yellow > 1) n++;
    if (col.black > 1) n++;
    return n;
  }
  if (t === "RGBColor") {
    // Any non-white RGB color converts to multi-plate CMYK unless explicitly mapped to K
    if (col.red >= 254 && col.green >= 254 && col.blue >= 254) return 0;
    return 4;
  }
  if (t === "GrayColor") return (col.gray > 0.5) ? 1 : 0;
  if (t === "SpotColor") return 1;
  return 0;
}

function _formaColorTac(col) {
  if (!col) return 0;
  if (col.typename === "CMYKColor") {
    return col.cyan + col.magenta + col.yellow + col.black;
  }
  return 0;
}

function _formaIsDarkNeutral(col) {
  if (!col) return false;
  var t = col.typename;
  if (t === "RGBColor") {
    return (col.red <= 30 && col.green <= 30 && col.blue <= 30 &&
            Math.abs(col.red - col.green) <= 10 && Math.abs(col.green - col.blue) <= 10);
  }
  if (t === "CMYKColor") {
    if (col.black >= 60 && (col.cyan > 1 || col.magenta > 1 || col.yellow > 1)) return true;
    var r = (1 - col.cyan / 100) * (1 - col.black / 100);
    var g = (1 - col.magenta / 100) * (1 - col.black / 100);
    var b = (1 - col.yellow / 100) * (1 - col.black / 100);
    var lum = 0.299 * r + 0.587 * g + 0.114 * b;
    var maxCh = Math.max(r, Math.max(g, b));
    var minCh = Math.min(r, Math.min(g, b));
    return (lum <= 0.18 && (maxCh - minCh) <= 0.08);
  }
  return false;
}

function _formaScanPreplateContainer(container, buckets) {
  if (!container) return;
  if (container.typename === "Layer") {
    if (!container.visible || container.template) return;
    if (container.name === "ARTIS_MARGINS" || container.name === "ARTIS_MARKS" || container.name === "ARTIS_PROOF") return;
  }

  var items = container.pageItems;
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (!it || it.hidden) continue;
    var t = it.typename;

    if (t === "GroupItem") {
      _formaScanPreplateContainer(it, buckets);
    } else if (t === "CompoundPathItem") {
      for (var cp = 0; cp < it.pathItems.length; cp++) {
        _formaScanPreplatePath(it.pathItems[cp], buckets);
      }
    } else if (t === "PathItem") {
      _formaScanPreplatePath(it, buckets);
    } else if (t === "TextFrame") {
      _formaScanPreplateText(it, buckets);
    } else if (t === "PlacedItem") {
      try {
        var f = null;
        try { f = it.file; } catch (ef) { f = null; }
        if (!f || !f.exists) {
          buckets.missingLinks.push(it);
          var mn = (f && f.name) ? f.name : (it.name || "Unnamed Link");
          if (!buckets.missingNameMap[mn]) {
            buckets.missingNameMap[mn] = true;
            buckets.missingNames.push(mn);
          }
        } else {
          // Check Low PPI on linked raster images
          if (!/\.(pdf|ai|eps|svg)$/i.test(f.name)) {
            try {
              var ppiP = _getRasterItemPPI(buckets.doc, it);
              if (ppiP > 0 && ppiP < 280) buckets.lowPpi.push(it);
            } catch (ePpiP) {}
            if (/\.(jpe?g|png|webp|bmp|gif|tif|tiff|psd)$/i.test(f.name)) {
              buckets.linkedImagePaths.push({ item: it, path: f.fsName, name: f.name });
            }
          }
        }
      } catch (ePl) {}
    } else if (t === "RasterItem") {
      try {
        var rcs = _artisGetRasterColorSpace(it);
        if (rcs === "rgb") {
          buckets.rgbImages.push(it);
          var rn = it.name || "Embedded RGB Image";
          if (buckets.rgbImageNames.length < 8) buckets.rgbImageNames.push(rn);
        }
        var ppiR = _getRasterItemPPI ? _getRasterItemPPI(buckets.doc, it) : 0;
        if (ppiR > 0 && ppiR < 280) buckets.lowPpi.push(it);
      } catch (eRas) {}
    }
  }

  // Recurse into sublayers!
  if (container.layers && container.layers.length > 0) {
    for (var sl = 0; sl < container.layers.length; sl++) {
      _formaScanPreplateContainer(container.layers[sl], buckets);
    }
  }
}

function _formaScanPreplatePath(p, buckets) {
  if (!p || p.guides || p.clipping || p.hidden) return;
  try {
    if (p.filled && p.fillColor) {
      var fc = p.fillColor;
      if (_formaIsWhiteColor(fc) && p.fillOverprint) {
        buckets.whiteOverprint.push(p);
      }
      if (fc.typename === "RGBColor") {
        buckets.rgbVectors.push(p);
      } else if (fc.typename === "GradientColor" && fc.gradient) {
        var stops = fc.gradient.gradientStops;
        for (var gs = 0; gs < stops.length; gs++) {
          if (stops[gs].color && stops[gs].color.typename === "RGBColor") {
            buckets.rgbVectors.push(p);
            break;
          }
          if (_formaColorTac(stops[gs].color) > 300) {
            buckets.highTac.push(p);
            break;
          }
        }
      } else if (_formaColorTac(fc) > 300) {
        buckets.highTac.push(p);
      }
    }
    if (p.stroked && p.strokeColor) {
      var sc = p.strokeColor;
      if (_formaIsWhiteColor(sc) && p.strokeOverprint) {
        buckets.whiteOverprint.push(p);
      }
      if (sc.typename === "RGBColor") {
        buckets.rgbVectors.push(p);
      } else if (_formaColorTac(sc) > 300) {
        buckets.highTac.push(p);
      }
      if (p.strokeWidth > 0 && p.strokeWidth < 0.24) {
        buckets.hairlines.push(p);
      }
    }
  } catch (e) {}
}

function _formaScanPreplateText(tf, buckets) {
  if (!tf || tf.hidden) return;
  try {
    var ranges = tf.textRanges;
    if (!ranges || ranges.length === 0) return;
    var flaggedMulti = false;
    var flaggedRgb = false;
    var flaggedWhiteOp = false;
    var flaggedTac = false;

    // Sample up to 60 text ranges per frame for speed on heavy book pages
    var step = Math.max(1, Math.floor(ranges.length / 60));
    for (var i = 0; i < ranges.length; i += step) {
      var ca = ranges[i].characterAttributes;
      if (!ca) continue;
      var sz = ca.size || 12;
      var fc = ca.fillColor;
      if (fc && fc.typename !== "NoColor") {
        if (!flaggedWhiteOp && _formaIsWhiteColor(fc) && ca.overprintFill) {
          flaggedWhiteOp = true;
          buckets.whiteOverprint.push(tf);
        }
        if (!flaggedRgb && fc.typename === "RGBColor") {
          flaggedRgb = true;
          buckets.rgbVectors.push(tf);
        }
        var inks = _formaCountActiveInks(fc);
        // Flag multi-color / rich-black small text (<= 14 pt using 2+ plates) OR >280% TAC rich text of any size
        if (!flaggedMulti && ((sz <= 14.5 && inks >= 2) || (_formaColorTac(fc) > 280))) {
          flaggedMulti = true;
          buckets.multiColorText.push(tf);
        }
        if (!flaggedTac && _formaColorTac(fc) > 300) {
          flaggedTac = true;
          buckets.highTac.push(tf);
        }
      }
    }
  } catch (e) {}
}

function Artis_Forma_preplateCheck(docName, linkedColorMap) {
  try {
    var doc = docName ? _formaFindDocByName(docName) : _requireDoc();
    if (!doc) return _err("Open an .ai document first.");
    if (_formaIsTemplateDoc(doc)) {
      return _ok("Setup template active — pick a source .ai document to run Pre-Plate Check.", [], {
        isTemplate: true, issues: [], totalIssues: 0
      });
    }

    var buckets = {
      doc: doc,
      missingLinks: [],
      missingNames: [],
      missingNameMap: {},
      multiColorText: [],
      whiteOverprint: [],
      rgbImages: [],
      rgbImageNames: [],
      rgbVectors: [],
      highTac: [],
      lowPpi: [],
      hairlines: [],
      linkedImagePaths: []
    };

    for (var l = 0; l < doc.layers.length; l++) {
      _formaScanPreplateContainer(doc.layers[l], buckets);
    }

    // Match linked image color spaces passed from fast Node.js binary header inspector
    var lMap = linkedColorMap || {};
    for (var li = 0; li < buckets.linkedImagePaths.length; li++) {
      var rec = buckets.linkedImagePaths[li];
      var key = String(rec.path || "").replace(/\\/g, "/").toLowerCase();
      var info = lMap[key];
      if (info && info.colorSpace === "rgb") {
        buckets.rgbImages.push(rec.item);
        if (buckets.rgbImageNames.length < 8) buckets.rgbImageNames.push(rec.name);
      }
    }

    // Check mixed artboard sizes
    var mixedCount = 0;
    if (doc.artboards.length > 1) {
      var ab0 = doc.artboards[0].artboardRect;
      var w0 = Math.abs(ab0[2] - ab0[0]);
      var h0 = Math.abs(ab0[1] - ab0[3]);
      for (var a = 1; a < doc.artboards.length; a++) {
        var r = doc.artboards[a].artboardRect;
        if (Math.abs(Math.abs(r[2] - r[0]) - w0) > 2 || Math.abs(Math.abs(r[1] - r[3]) - h0) > 2) {
          mixedCount++;
        }
      }
    }

    var isRgbDoc = (doc.documentColorSpace !== DocumentColorSpace.CMYK);

    // Cache live references for click-to-select & Fix Safe
    _artisFormaCheckCache[doc.name] = buckets;

    var issues = [];
    if (buckets.missingLinks.length > 0) {
      issues.push({
        key: "missingLinks", severity: "err",
        label: buckets.missingLinks.length + " Missing Link" + (buckets.missingLinks.length === 1 ? "" : "s"),
        detail: "Missing original file(s): " + buckets.missingNames.slice(0, 6).join(", ") + (buckets.missingNames.length > 6 ? "…" : ""),
        canSelect: true, canFix: false
      });
    }
    if (buckets.whiteOverprint.length > 0) {
      issues.push({
        key: "whiteOverprint", severity: "err",
        label: buckets.whiteOverprint.length + " White Overprint",
        detail: "White artwork with Overprint ON will disappear on CTP plates!",
        canSelect: true, canFix: true
      });
    }
    if (buckets.multiColorText.length > 0) {
      issues.push({
        key: "multiColorText", severity: "warn",
        label: buckets.multiColorText.length + " Multi-Color Text",
        detail: "Small/body text using 2+ ink channels (registration blur risk on press).",
        canSelect: true, canFix: true
      });
    }
    if (isRgbDoc) {
      issues.push({
        key: "rgbMode", severity: "warn",
        label: "RGB Doc Mode",
        detail: "Document color mode is RGB instead of CMYK.",
        canSelect: false, canFix: true
      });
    }
    if (buckets.rgbImages.length > 0) {
      issues.push({
        key: "rgbImages", severity: "warn",
        label: buckets.rgbImages.length + " RGB Image" + (buckets.rgbImages.length === 1 ? "" : "s"),
        detail: "RGB image(s): " + buckets.rgbImageNames.join(", "),
        canSelect: true, canFix: false
      });
    }
    if (buckets.rgbVectors.length > 0) {
      issues.push({
        key: "rgbVectors", severity: "warn",
        label: buckets.rgbVectors.length + " RGB Vector" + (buckets.rgbVectors.length === 1 ? "" : "s"),
        detail: "Vector shapes or text filled/stroked in RGB color.",
        canSelect: true, canFix: true
      });
    }
    if (buckets.highTac.length > 0) {
      issues.push({
        key: "highTac", severity: "warn",
        label: buckets.highTac.length + " >300% Ink (TAC)",
        detail: "Heavy 4-color ink >300% can smudge / cause set-off on press.",
        canSelect: true, canFix: false
      });
    }
    if (buckets.lowPpi.length > 0) {
      issues.push({
        key: "lowPpi", severity: "warn",
        label: buckets.lowPpi.length + " Low PPI (<280)",
        detail: "Low-resolution images may print soft/pixelated.",
        canSelect: true, canFix: false
      });
    }
    if (buckets.hairlines.length > 0) {
      issues.push({
        key: "hairlines", severity: "warn",
        label: buckets.hairlines.length + " Hairline (<0.25pt)",
        detail: "Strokes thinner than 0.25 pt can drop off aluminum CTP plates.",
        canSelect: true, canFix: true
      });
    }
    if (mixedCount > 0) {
      issues.push({
        key: "mixedArtboards", severity: "warn",
        label: mixedCount + " Mixed Page Size" + (mixedCount === 1 ? "" : "s"),
        detail: "Artboard dimensions differ from Page 1.",
        canSelect: false, canFix: false
      });
    }

    var fixableCount = 0;
    for (var fi = 0; fi < issues.length; fi++) {
      if (issues[fi].canFix) fixableCount++;
    }

    var linkedPaths = [];
    var seenP = {};
    for (var lp = 0; lp < buckets.linkedImagePaths.length; lp++) {
      var fp = buckets.linkedImagePaths[lp].path;
      if (!seenP[fp]) { seenP[fp] = true; linkedPaths.push(fp); }
    }

    return _ok(
      issues.length === 0 ? "Pre-Plate Check: Clean (0 issues)." : ("Found " + issues.length + " pre-plate warning(s)."),
      [],
      {
        docName: doc.name,
        issues: issues,
        totalIssues: issues.length,
        fixableCount: fixableCount,
        missingNames: buckets.missingNames,
        linkedPaths: linkedPaths
      }
    );
  } catch (e) {
    return _err("Pre-Plate Check failed: " + e.message);
  }
}

function Artis_Forma_selectCheckIssue(docName, issueKey) {
  try {
    var doc = docName ? _formaFindDocByName(docName) : _requireDoc();
    if (!doc) return _err("Source document is no longer open.");
    var buckets = _artisFormaCheckCache[doc.name];
    if (!buckets || !buckets[issueKey] || buckets[issueKey].length === 0) {
      return _err("No items cached for that warning — click Check again.");
    }
    app.activeDocument = doc;
    doc.selection = null;
    var list = buckets[issueKey];
    var selCount = 0;
    for (var i = 0; i < list.length; i++) {
      try {
        if (list[i] && list[i].typename) {
          if (list[i].locked) list[i].locked = false;
          list[i].selected = true;
          selCount++;
        }
      } catch (eS) {}
    }
    if (selCount > 0 && typeof _artisCenterViewOnSelection === "function") {
      try { _artisCenterViewOnSelection(doc); } catch (eZ) {}
    }
    _refocusDoc(doc);
    return _ok("Selected " + selCount + " item(s) in " + doc.name + ".");
  } catch (e) {
    return _err("Could not locate items: " + e.message);
  }
}

function _formaConvertRgbColorSmart(col) {
  if (!col || col.typename !== "RGBColor") return null;
  // Pure dark neutral RGB black -> clean K100 (never 4-plate muddy rich black!)
  if (_formaIsDarkNeutral(col)) {
    return _makeCmyk(0, 0, 0, 100);
  }
  return _toCmykColor(col);
}

function Artis_Forma_fixCheckSafe(docName) {
  try {
    var doc = docName ? _formaFindDocByName(docName) : _requireDoc();
    if (!doc) return _err("Source document is no longer open.");
    app.activeDocument = doc;
    var buckets = _artisFormaCheckCache[doc.name];
    if (!buckets) return _err("Run Pre-Plate Check first.");

    var fixed = 0;
    // 1. Switch RGB doc to CMYK
    if (doc.documentColorSpace !== DocumentColorSpace.CMYK) {
      try { app.executeMenuCommand("doc-color-cmyk"); fixed++; } catch (eM) {}
    }

    // 2. Turn OFF White Overprint traps
    for (var w = 0; w < buckets.whiteOverprint.length; w++) {
      var wi = buckets.whiteOverprint[w];
      try {
        if (wi.typename === "PathItem") {
          if (wi.filled && _formaIsWhiteColor(wi.fillColor) && wi.fillOverprint) { wi.fillOverprint = false; fixed++; }
          if (wi.stroked && _formaIsWhiteColor(wi.strokeColor) && wi.strokeOverprint) { wi.strokeOverprint = false; fixed++; }
        } else if (wi.typename === "TextFrame") {
          var trs = wi.textRanges;
          for (var wt = 0; wt < trs.length; wt++) {
            if (_formaIsWhiteColor(trs[wt].characterAttributes.fillColor) && trs[wt].characterAttributes.overprintFill) {
              trs[wt].characterAttributes.overprintFill = false;
              fixed++;
            }
          }
        }
      } catch (eW) {}
    }

    // 3. Fix Multi-Color / Rich-Black Small Text -> Pure K100 Overprint
    var k100 = _makeCmyk(0, 0, 0, 100);
    for (var m = 0; m < buckets.multiColorText.length; m++) {
      var mt = buckets.multiColorText[m];
      try {
        if (mt.locked) continue;
        var mr = mt.textRanges;
        for (var r = 0; r < mr.length; r++) {
          var ca = mr[r].characterAttributes;
          if (!ca || !ca.fillColor || ca.fillColor.typename === "NoColor") continue;
          if (_formaIsDarkNeutral(ca.fillColor) || _formaColorTac(ca.fillColor) > 280) {
            ca.fillColor = k100;
            ca.overprintFill = true;
            fixed++;
          } else if (ca.fillColor.typename === "RGBColor") {
            var cmykT = _formaConvertRgbColorSmart(ca.fillColor);
            if (cmykT) { ca.fillColor = cmykT; fixed++; }
          }
        }
      } catch (eMt) {}
    }

    // 4. Convert RGB vectors to CMYK
    for (var v = 0; v < buckets.rgbVectors.length; v++) {
      var vi = buckets.rgbVectors[v];
      try {
        if (vi.locked) continue;
        if (vi.typename === "PathItem") {
          if (vi.filled && vi.fillColor && vi.fillColor.typename === "RGBColor") {
            var nf = _formaConvertRgbColorSmart(vi.fillColor);
            if (nf) { vi.fillColor = nf; fixed++; }
          } else if (vi.filled && vi.fillColor && vi.fillColor.typename === "GradientColor") {
            var gs = vi.fillColor.gradient.gradientStops;
            for (var gi = 0; gi < gs.length; gi++) {
              if (gs[gi].color && gs[gi].color.typename === "RGBColor") {
                var ng = _formaConvertRgbColorSmart(gs[gi].color);
                if (ng) { gs[gi].color = ng; fixed++; }
              }
            }
          }
          if (vi.stroked && vi.strokeColor && vi.strokeColor.typename === "RGBColor") {
            var ns = _formaConvertRgbColorSmart(vi.strokeColor);
            if (ns) { vi.strokeColor = ns; fixed++; }
          }
        }
      } catch (eV) {}
    }

    // 5. Fix Hairlines < 0.25 pt -> 0.25 pt
    for (var h = 0; h < buckets.hairlines.length; h++) {
      try {
        if (buckets.hairlines[h] && !buckets.hairlines[h].locked && buckets.hairlines[h].strokeWidth < 0.25) {
          buckets.hairlines[h].strokeWidth = 0.25;
          fixed++;
        }
      } catch (eH) {}
    }

    _refocusDoc(doc);
    return _ok("Auto-fixed " + fixed + " pre-plate issue(s).", [], { fixed: fixed });
  } catch (e) {
    return _err("Fix Safe failed: " + e.message);
  }
}

/* ----------------------------------------------------------------------------
 * 3. COLOR CONVERSION & ZERO-TOLERANCE PRE-SAVE PIPELINE HELPERS
 * -------------------------------------------------------------------------- */

function _formaColorToKOnly(col) {
  if (!col || col.typename === "NoColor") return null;
  var t = col.typename;
  var kPct = 0;
  if (t === "GrayColor") {
    kPct = col.gray;
  } else if (t === "RGBColor") {
    kPct = (1 - (0.299 * col.red + 0.587 * col.green + 0.114 * col.blue) / 255) * 100;
  } else if (t === "CMYKColor") {
    if (col.cyan <= 0.05 && col.magenta <= 0.05 && col.yellow <= 0.05) {
      kPct = col.black;
    } else {
      var k0 = col.black / 100;
      var r = (1 - col.cyan / 100) * (1 - k0);
      var g = (1 - col.magenta / 100) * (1 - k0);
      var b = (1 - col.yellow / 100) * (1 - k0);
      kPct = (1 - (0.299 * r + 0.587 * g + 0.114 * b)) * 100;
    }
  } else if (t === "SpotColor" && col.spot) {
    try { if (col.spot.colorType === ColorModel.REGISTRATION) return col; } catch (eR) {}
    var baseK = _formaColorToKOnly(col.spot.color);
    var tint = (typeof col.tint === "number") ? (col.tint / 100) : 1;
    kPct = baseK ? (baseK.black * tint) : (100 * tint);
  } else {
    return null;
  }
  if (kPct < 0) kPct = 0;
  if (kPct > 100) kPct = 100;
  return _makeCmyk(0, 0, 0, Math.round(kPct * 10) / 10);
}

function _formaUnlockTree(container) {
  if (!container) return;
  try { if (container.locked) container.locked = false; } catch (e0) {}
  if (container.pageItems) {
    for (var i = 0; i < container.pageItems.length; i++) {
      var it = container.pageItems[i];
      try { if (it.locked) it.locked = false; } catch (e1) {}
      if (it.typename === "GroupItem") _formaUnlockTree(it);
    }
  }
  if (container.layers) {
    for (var l = 0; l < container.layers.length; l++) _formaUnlockTree(container.layers[l]);
  }
}

function _formaCollectTypeRecursive(container, typeName, outList) {
  if (!container) return;
  var items = container.pageItems;
  if (items) {
    for (var i = items.length - 1; i >= 0; i--) {
      var it = items[i];
      if (!it) continue;
      if (it.typename === typeName) {
        outList.push(it);
      } else if (it.typename === "GroupItem") {
        _formaCollectTypeRecursive(it, typeName, outList);
      }
    }
  }
  if (container.layers) {
    for (var l = 0; l < container.layers.length; l++) {
      _formaCollectTypeRecursive(container.layers[l], typeName, outList);
    }
  }
}

function _formaBreakSymbolsInLayer(layer) {
  _formaUnlockTree(layer);
  for (var pass = 0; pass < 3; pass++) {
    var syms = [];
    _formaCollectTypeRecursive(layer, "SymbolItem", syms);
    if (syms.length === 0) break;
    var brokeAny = false;
    for (var i = 0; i < syms.length; i++) {
      try {
        syms[i].breakLink();
        brokeAny = true;
      } catch (eSym) {}
    }
    if (!brokeAny) break;
  }
}

function _formaEmbedAllInLayer(layer) {
  _formaUnlockTree(layer);
  for (var pass = 0; pass < 3; pass++) {
    var placed = [];
    _formaCollectTypeRecursive(layer, "PlacedItem", placed);
    if (placed.length === 0) break;
    var embeddedAny = false;
    for (var i = 0; i < placed.length; i++) {
      try {
        placed[i].embed();
        embeddedAny = true;
      } catch (eEmb) {}
    }
    if (!embeddedAny) break;
  }
}

function _formaOutlineAllTextInLayer(layer) {
  _formaUnlockTree(layer);
  for (var pass = 0; pass < 3; pass++) {
    var frames = [];
    _formaCollectTypeRecursive(layer, "TextFrame", frames);
    if (frames.length === 0) break;
    var actedAny = false;
    for (var i = 0; i < frames.length; i++) {
      try {
        var rawTxt = "";
        try { rawTxt = String(frames[i].contents || "").replace(/\s+/g, ""); } catch (eTxt) {}
        if (rawTxt.length === 0) {
          frames[i].remove();
          actedAny = true;
          continue;
        }
        if (frames[i].hidden) frames[i].hidden = false;
        frames[i].createOutline();
        actedAny = true;
      } catch (eOut) {}
    }
    if (!actedAny) break;
  }
}

function _formaPurgeUnusedResources(doc) {
  try {
    for (var s = doc.symbols.length - 1; s >= 0; s--) {
      try { doc.symbols[s].remove(); } catch (eSym) {}
    }
  } catch (eS0) {}
  try {
    for (var sw = doc.swatches.length - 1; sw >= 0; sw--) {
      var item = doc.swatches[sw];
      if (!item) continue;
      var nm = String(item.name || "");
      if (nm === "[None]" || nm === "[Registration]" || nm === "White" || nm === "Black") continue;
      try {
        if (item.color && item.color.typename === "SpotColor" && item.color.spot &&
            item.color.spot.colorType === ColorModel.REGISTRATION) continue;
      } catch (eReg) {}
      try { item.remove(); } catch (eSw) {}
    }
  } catch (eSw0) {}
}

function _formaRecolorMarksItem(item, newColor) {
  if (!item || item.hidden) return;
  if (item.name === "ColorBoxes_A" || item.name === "ColorBoxes_B") return;
  var t = item.typename;
  if (t === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) _formaRecolorMarksItem(item.pageItems[i], newColor);
  } else if (t === "CompoundPathItem") {
    for (var j = 0; j < item.pathItems.length; j++) _formaRecolorMarksItem(item.pathItems[j], newColor);
  } else if (t === "PathItem") {
    try { if (item.stroked) item.strokeColor = newColor; } catch (e1) {}
    try { if (item.filled) item.fillColor = newColor; } catch (e2) {}
  } else if (t === "TextFrame") {
    try { item.textRange.characterAttributes.fillColor = newColor; } catch (e3) {}
  }
}

function _formaRecolorSheetMarksInk(doc, newColor) {
  var marksLyr = null;
  try { marksLyr = doc.layers.getByName("Printing & Color Marks"); } catch (eM) { return; }
  var wasLocked = marksLyr.locked;
  marksLyr.locked = false;
  try {
    for (var i = 0; i < marksLyr.pageItems.length; i++) {
      _formaRecolorMarksItem(marksLyr.pageItems[i], newColor);
    }
  } finally {
    marksLyr.locked = wasLocked;
  }
}

function _formaExpandAppearanceOnLayer(doc, targetLayer) {
  var lockStates = [];
  for (var i = 0; i < doc.layers.length; i++) {
    lockStates.push(doc.layers[i].locked);
    doc.layers[i].locked = (doc.layers[i] !== targetLayer);
  }
  try {
    // Ensure 300 PPI Document Raster Effects so Drop Shadows / Feathers stay sharp for CTP
    try {
      if (doc.rasterEffectSettings && doc.rasterEffectSettings.resolution < 300) {
        doc.rasterEffectSettings.resolution = 300;
      }
    } catch (eRes) {}
    _formaUnlockTree(targetLayer);
    doc.selection = null;
    app.activeDocument = doc;
    doc.activeLayer = targetLayer;
    app.executeMenuCommand("selectall");
    if (doc.selection && doc.selection.length > 0) {
      app.executeMenuCommand("expandStyle");
    }
    doc.selection = null;
  } catch (eExp) {} finally {
    for (var j = 0; j < doc.layers.length; j++) {
      try { doc.layers[j].locked = lockStates[j]; } catch (eR) {}
    }
  }
}

function _formaConvertItemToKOnly(item, rasterList) {
  if (!item || item.hidden) return;
  var t = item.typename;
  if (t === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) _formaConvertItemToKOnly(item.pageItems[i], rasterList);
  } else if (t === "CompoundPathItem") {
    for (var j = 0; j < item.pathItems.length; j++) _formaConvertItemToKOnly(item.pathItems[j], rasterList);
  } else if (t === "PathItem") {
    if (item.clipping || item.guides) return;
    try {
      if (item.filled && item.fillColor) {
        if (item.fillColor.typename === "GradientColor" && item.fillColor.gradient) {
          var stops = item.fillColor.gradient.gradientStops;
          for (var gs = 0; gs < stops.length; gs++) {
            var gk = _formaColorToKOnly(stops[gs].color);
            if (gk) stops[gs].color = gk;
          }
        } else {
          var fk = _formaColorToKOnly(item.fillColor);
          if (fk) item.fillColor = fk;
        }
      }
    } catch (ef) {}
    try {
      if (item.stroked && item.strokeColor) {
        var sk = _formaColorToKOnly(item.strokeColor);
        if (sk) item.strokeColor = sk;
      }
    } catch (es) {}
  } else if (t === "TextFrame") {
    try {
      var ranges = item.textRanges;
      for (var k = 0; k < ranges.length; k++) {
        var ca = ranges[k].characterAttributes;
        if (ca.fillColor && ca.fillColor.typename !== "NoColor") {
          var tfk = _formaColorToKOnly(ca.fillColor);
          if (tfk) ca.fillColor = tfk;
        }
        if (ca.strokeColor && ca.strokeColor.typename !== "NoColor") {
          var tsk = _formaColorToKOnly(ca.strokeColor);
          if (tsk) ca.strokeColor = tsk;
        }
      }
    } catch (et) {}
  } else if (t === "RasterItem" || t === "PlacedItem" || t === "MeshItem" || t === "PluginItem") {
    if (rasterList) rasterList.push(item);
  }
}

function _formaConvertLayerToGrayscale(doc, layer) {
  var rasters = [];
  for (var i = 0; i < layer.pageItems.length; i++) {
    _formaConvertItemToKOnly(layer.pageItems[i], rasters);
  }
  if (rasters.length > 0) {
    try {
      doc.selection = null;
      for (var r = 0; r < rasters.length; r++) {
        try { rasters[r].selected = true; } catch (eSel) {}
      }
      if (doc.selection && doc.selection.length > 0) {
        app.executeMenuCommand("Colors7");
      }
      doc.selection = null;
    } catch (eGray) {}
  }
}

function _formaConvertItemRgbToCmyk(item, rgbRasters) {
  if (!item || item.hidden) return;
  var t = item.typename;
  if (t === "GroupItem") {
    for (var i = 0; i < item.pageItems.length; i++) _formaConvertItemRgbToCmyk(item.pageItems[i], rgbRasters);
  } else if (t === "CompoundPathItem") {
    for (var j = 0; j < item.pathItems.length; j++) _formaConvertItemRgbToCmyk(item.pathItems[j], rgbRasters);
  } else if (t === "PathItem") {
    if (item.clipping || item.guides) return;
    try {
      if (item.filled && item.fillColor) {
        if (item.fillColor.typename === "RGBColor") {
          var isBlk = _formaIsDarkNeutral(item.fillColor);
          var nf = _formaConvertRgbColorSmart(item.fillColor);
          if (nf) {
            item.fillColor = nf;
            if (isBlk) { try { item.fillOverprint = true; } catch (eOp) {} }
          }
        } else if (item.fillColor.typename === "GradientColor" && item.fillColor.gradient) {
          var gs = item.fillColor.gradient.gradientStops;
          for (var gi = 0; gi < gs.length; gi++) {
            if (gs[gi].color && gs[gi].color.typename === "RGBColor") {
              var ng = _formaConvertRgbColorSmart(gs[gi].color);
              if (ng) gs[gi].color = ng;
            }
          }
        }
      }
      if (item.stroked && item.strokeColor && item.strokeColor.typename === "RGBColor") {
        var ns = _formaConvertRgbColorSmart(item.strokeColor);
        if (ns) item.strokeColor = ns;
      }
    } catch (ep) {}
  } else if (t === "TextFrame") {
    try {
      var tr = item.textRanges;
      for (var k = 0; k < tr.length; k++) {
        var ca = tr[k].characterAttributes;
        if (ca.fillColor && ca.fillColor.typename === "RGBColor") {
          var tb = _formaIsDarkNeutral(ca.fillColor);
          var ntf = _formaConvertRgbColorSmart(ca.fillColor);
          if (ntf) {
            ca.fillColor = ntf;
            if (tb) { try { ca.overprintFill = true; } catch (eOpT) {} }
          }
        }
      }
    } catch (et) {}
  } else if (t === "RasterItem") {
    try {
      if (_artisGetRasterColorSpace(item) === "rgb" && rgbRasters) {
        rgbRasters.push(item);
      }
    } catch (er) {}
  } else if (t === "MeshItem" || t === "PluginItem") {
    if (rgbRasters) rgbRasters.push(item);
  }
}

function _formaConvertLayerRgbToCmyk(doc, layer) {
  var rgbRasters = [];
  for (var i = 0; i < layer.pageItems.length; i++) {
    _formaConvertItemRgbToCmyk(layer.pageItems[i], rgbRasters);
  }
  if (rgbRasters.length > 0) {
    try {
      doc.selection = null;
      for (var r = 0; r < rgbRasters.length; r++) {
        try { rgbRasters[r].selected = true; } catch (eSel) {}
      }
      if (doc.selection && doc.selection.length > 0) {
        app.executeMenuCommand("Colors3");
      }
      doc.selection = null;
    } catch (eCmyk) {}
  }
}

/* ----------------------------------------------------------------------------
 * 4. INSPECT OPEN .AI DOCUMENTS & FOLDER PICKER
 * -------------------------------------------------------------------------- */

function Artis_Forma_inspectSource(requestedDocName) {
  try {
    if (app.documents.length === 0) {
      return _err("Open a document first (or pick a PDF file).");
    }

    var openDocs = [];
    var templateDocName = "";
    for (var d = 0; d < app.documents.length; d++) {
      var candidate = app.documents[d];
      if (_formaIsTemplateDoc(candidate)) {
        if (!templateDocName) templateDocName = candidate.name;
      } else if (!_formaIsGeneratedFormaDoc(candidate)) {
        openDocs.push({
          name: candidate.name,
          pageCount: candidate.artboards.length,
          folder: _formaGetDocFolderPath(candidate)
        });
      }
    }

    var doc = null;
    if (requestedDocName) doc = _formaFindDocByName(requestedDocName);
    if (!doc && !_formaIsGeneratedFormaDoc(app.activeDocument)) doc = app.activeDocument;
    if (!doc && openDocs.length > 0) doc = _formaFindDocByName(openDocs[0].name);

    if (!doc) {
      return _ok(
        "Forma template open (" + templateDocName + "). Open your source .ai file or pick a PDF.",
        [],
        {
          isSetupDoc: true,
          docName: templateDocName,
          templateDocName: templateDocName,
          openDocs: openDocs
        }
      );
    }

    var count = doc.artboards.length;
    var ab0 = doc.artboards[0].artboardRect;
    var w0 = ab0[2] - ab0[0];
    var h0 = ab0[1] - ab0[3];

    var samplePlates = { hasC: false, hasM: false, hasY: false, hasK: false, hasRaster: false, spots: [], spotMap: {} };
    var scanLimit = Math.min(count, 4);
    try {
      for (var si = 0; si < scanLimit; si++) {
        var sRect = doc.artboards[si].artboardRect;
        for (var sl = 0; sl < doc.layers.length; sl++) {
          var lyr = doc.layers[sl];
          if (!lyr || !lyr.visible) continue;
          if (lyr.name === "ARTIS_MARKS" || lyr.name === "ARTIS_MARGINS" || lyr.name === "ARTIS_PROOF") continue;
          _regScanLayerPlates(lyr, sRect, samplePlates);
        }
      }
    } catch (eScan) {}

    return _ok(
      "Loaded " + doc.name + " (" + count + " artboards).",
      [],
      {
        docName: doc.name,
        docFolder: _formaGetDocFolderPath(doc),
        docUnit: _formaDocUnit(doc),
        pageCount: count,
        isSetupDoc: false,
        templateDocName: templateDocName,
        openDocs: openDocs,
        trimWMm: Math.round((w0 * 25.4 / 72) * 100) / 100,
        trimHMm: Math.round((h0 * 25.4 / 72) * 100) / 100,
        detectedPlates: (samplePlates.hasC || samplePlates.hasM || samplePlates.hasY || samplePlates.hasK)
          ? { c: !!samplePlates.hasC, m: !!samplePlates.hasM, y: !!samplePlates.hasY, k: !!samplePlates.hasK }
          : null
      }
    );
  } catch (e) {
    return _err("Inspect error: " + e.message);
  }
}

function Artis_Forma_pickFolder() {
  try {
    var folder = Folder.selectDialog("Select folder to save Forma files");
    if (!folder) return _ok("Cancelled", [], { cancelled: true, path: "" });
    return _ok("Selected folder.", [], { cancelled: false, path: folder.fsName });
  } catch (e) {
    return _err("Folder picker error: " + e.message);
  }
}

/* ----------------------------------------------------------------------------
 * 5. STEP 1: SETUP BOOK CTP ARTBOARDS & MINIMAL MARKS
 * -------------------------------------------------------------------------- */

function Artis_Forma_setupBookCtp(payload) {
  try {
    var p = payload || {};
    var plan = p.plan;
    if (!plan || !plan.orderedSlots || plan.orderedSlots.length === 0) {
      return _err("Invalid Forma setup plan.");
    }

    var markOpts = p.marks || {};
    if (typeof markOpts.markOffsetPt !== "number" && typeof plan.markOffsetPt === "number") {
      markOpts.markOffsetPt = plan.markOffsetPt;
    }
    var colorOpts = p.colorOpts || { mode: "cmyk", channels: { c: true, m: true, y: true, k: true } };
    var slots = plan.orderedSlots;

    var doc = app.documents.add(DocumentColorSpace.CMYK, plan.abW, plan.abH);
    try {
      if (doc.rasterEffectSettings) doc.rasterEffectSettings.resolution = 300;
    } catch (eDres) {}

    var pdfLayer = doc.activeLayer;
    pdfLayer.name = "PDF Content";

    var guideLayer = doc.layers.add();
    guideLayer.name = "Page Numbers";

    var marksLayer = doc.layers.add();
    marksLayer.name = "Printing & Color Marks";

    var cyan = _makeCmyk(100, 0, 0, 0);

    for (var i = 0; i < slots.length; i++) {
      var sl = slots[i];
      var ab;
      var rc = [sl.x, sl.y, sl.x + sl.w, sl.y - sl.h];
      if (i === 0) {
        ab = doc.artboards[0];
        ab.artboardRect = rc;
      } else {
        ab = doc.artboards.add(rc);
      }
      ab.name = "Page " + sl.slotPage + " [R" + sl.rot + "]";

      var tf = guideLayer.textFrames.add();
      tf.contents = String(sl.slotPage);
      var fSz = Math.max(8, Math.round(Math.min(sl.w, sl.h) * 0.18));
      _formaApplySafeTextStyle(tf, fSz, cyan, false);
      if (sl.rot !== 0) tf.rotate(sl.rot);
      tf.position = [
        sl.x + (sl.w * 0.5) - (tf.width * 0.5),
        sl.y - (sl.h * 0.5) + (tf.height / 3)
      ];
    }

    if (markOpts.enabled !== false) {
      var regColor = _formaResolveMarksColor(doc, colorOpts.mode, markOpts.marksInk || "auto", colorOpts.channels);
      var colorItems = _formaBuildSelectedColorItems(colorOpts.mode, colorOpts.channels);
      var pressInfo = _formaTrimStr(markOpts.pressInfo);
      var jobPrefix = _formaTrimStr(markOpts.jobName);
      var startF = Math.max(1, parseInt(plan.startFormaNum, 10) || 1);
      var f1End = Math.min(plan.endPage || plan.pagesPerForma, (plan.startPage || 1) + plan.pagesPerForma - 1);
      var infoText = "";
      if (pressInfo && jobPrefix) infoText = jobPrefix + " · " + pressInfo;
      else if (pressInfo) infoText = pressInfo;
      else if (jobPrefix) infoText = jobPrefix + " · Pgs " + (plan.startPage || 1) + "-" + f1End;

      _formaDrawSheetMarks(doc, marksLayer, plan.sheetA, "A", "Forma " + startF + "A", "Label_Forma_A", "Info_Forma_A", infoText, markOpts, colorItems, regColor);
      _formaDrawSheetMarks(doc, marksLayer, plan.sheetB, "B", "Forma " + startF + "B", "Label_Forma_B", "Info_Forma_B", infoText, markOpts, colorItems, regColor);
      if (markOpts.collation && plan.spineCollation) {
        _formaDrawSpineCollationMark(marksLayer, plan.spineCollation, startF, regColor);
      }
    }

    doc.activeLayer = pdfLayer;
    try { app.executeMenuCommand("fitall"); } catch (eFit) {}
    _refocusDoc(doc);

    return _ok(
      "Step 1 ready: created " + slots.length + " artboards (" + plan.layout + ") + marks.",
      [],
      { docName: doc.name, artboards: slots.length, layout: plan.layout }
    );
  } catch (e) {
    return _err("Step 1 Setup failed: " + e.message);
  }
}

/* ----------------------------------------------------------------------------
 * 6. STEP 2: BULLETPROOF ACTIVE .AI / PDF PLACEMENT + ZERO-TOLERANCE PRE-SAVE
 * -------------------------------------------------------------------------- */

function _formaClearLayer(layer) {
  for (var i = layer.pageItems.length - 1; i >= 0; i--) {
    try { layer.pageItems[i].remove(); } catch (e) {}
  }
}

function _formaRemoveNamedItem(layer, name) {
  try {
    var it = layer.pageItems.getByName(name);
    if (it) it.remove();
  } catch (e) {}
}

function _formaDrawSpineCollationMark(marksLyr, colInfo, displayFormaNum, regColor) {
  if (!marksLyr || !colInfo) return;
  var wasLocked = marksLyr.locked;
  marksLyr.locked = false;
  try {
    _formaRemoveNamedItem(marksLyr, "Collation_Mark");
    var grp = marksLyr.groupItems.add();
    grp.name = "Collation_Mark";
    var stepIdx = Math.max(0, (parseInt(displayFormaNum, 10) || 1) - 1);
    var tickLen = 10;
    var tickThk = 3.5;
    var stepGap = 12;

    if (colInfo.axis === "V") {
      var spanH = Math.abs(colInfo.spanTopY - colInfo.spanBotY);
      var usable = Math.max(24, spanH - 36);
      var maxSteps = Math.max(1, Math.floor(usable / stepGap));
      var topY = colInfo.spanTopY - 18 - ((stepIdx % maxSteps) * stepGap);
      var rV = grp.pathItems.rectangle(topY, colInfo.creaseX - tickThk * 0.5, tickThk, tickLen);
      rV.filled = true;
      rV.fillColor = regColor;
      rV.stroked = false;
    } else {
      var spanW = Math.abs(colInfo.spanRightX - colInfo.spanLeftX);
      var usableH = Math.max(24, spanW - 36);
      var maxStepsH = Math.max(1, Math.floor(usableH / stepGap));
      var leftX = colInfo.spanLeftX + 18 + ((stepIdx % maxStepsH) * stepGap);
      var rH = grp.pathItems.rectangle(colInfo.creaseY + tickThk * 0.5, leftX, tickLen, tickThk);
      rH.filled = true;
      rH.fillColor = regColor;
      rH.stroked = false;
    }
  } catch (eCol) {} finally {
    marksLyr.locked = wasLocked;
  }
}

/* Snapshot all 4/8/16 slot rects & rotations from the open Step 1 template BEFORE
 * any 2-Sheet artboard collapse, and derive true Sheet A / Sheet B boxes directly
 * from the template's actual artboard positions (honors manual tweaks!). */
function _formaSnapshotTemplateGeometry(templateDoc, fallbackPlan, markOffsetPt, colorPos, outerCuts, topSideMid) {
  var abCount = templateDoc.artboards.length;
  var slots = [];
  var cxList = [];

  for (var i = 0; i < abCount; i++) {
    var ab = templateDoc.artboards[i];
    var rc = ab.artboardRect;
    var rot = 0;
    if (ab.name.indexOf("[R-90]") !== -1) rot = -90;
    else if (ab.name.indexOf("[R90]") !== -1) rot = 90;
    else if (ab.name.indexOf("[R180]") !== -1) rot = 180;
    var copyRc = [rc[0], rc[1], rc[2], rc[3]];
    slots.push({ rect: copyRc, rot: rot, name: ab.name });
    cxList.push({ idx: i, cx: (rc[0] + rc[2]) * 0.5 });
  }

  // Partition artboards into Sheet A (left) and Sheet B (right) by finding the largest horizontal center gap
  cxList.sort(function (a, b) { return a.cx - b.cx; });
  var splitAt = Math.floor(abCount / 2);
  var bestGap = -1;
  for (var g = 1; g < cxList.length; g++) {
    var gap = cxList[g].cx - cxList[g - 1].cx;
    if (gap > bestGap) {
      bestGap = gap;
      splitAt = g;
    }
  }

  function boxFromIndices(arr) {
    var minX = 1e9, maxX = -1e9, maxY = -1e9, minY = 1e9;
    for (var k = 0; k < arr.length; k++) {
      var r = slots[arr[k].idx].rect;
      if (r[0] < minX) minX = r[0];
      if (r[2] > maxX) maxX = r[2];
      if (r[1] > maxY) maxY = r[1];
      if (r[3] < minY) minY = r[3];
    }
    return { x: minX, y: maxY, w: maxX - minX, h: maxY - minY };
  }

  var sheetA = boxFromIndices(cxList.slice(0, splitAt));
  var sheetB = boxFromIndices(cxList.slice(splitAt));

  var d = (typeof markOffsetPt === "number" && markOffsetPt >= 2) ? markOffsetPt : 11.34;
  var boxW = 11;
  var pos = colorPos || "4corners";
  var hasLeftBox = (pos === "4corners" || pos === "bottom_lr" || pos === "bottom_left" || pos === "top_left");
  var hasRightBox = (pos === "4corners" || pos === "bottom_lr" || pos === "bottom_right");
  var sideExtra = (outerCuts || topSideMid) ? (d + 12) : 0;
  var padLeft = Math.max(6, hasLeftBox ? (d + boxW + 4) : 6, sideExtra + 4);
  var padRight = Math.max(6, hasRightBox ? (d + boxW + 4) : 6, sideExtra + 4);
  var padTop = Math.max(8, (outerCuts || topSideMid) ? (d + 18) : (d + 4));
  var padBot = Math.max(18, d + 16);

  var actualGap = Math.max(8, sheetB.x - (sheetA.x + sheetA.w));
  var maxInnerPad = Math.max(4, (actualGap - 4) * 0.5);
  var padRightA = Math.min(padRight, maxInnerPad);
  var padLeftB = Math.min(padLeft, maxInnerPad);

  sheetA.artboardRect = [sheetA.x - padLeft, sheetA.y + padTop, sheetA.x + sheetA.w + padRightA, sheetA.y - sheetA.h - padBot];
  sheetB.artboardRect = [sheetB.x - padLeftB, sheetB.y + padTop, sheetB.x + sheetB.w + padRight, sheetB.y - sheetB.h - padBot];

  // Dynamic spine collation from slot 1 & slot N of open template
  var spineCollation = (fallbackPlan && fallbackPlan.spineCollation) ? fallbackPlan.spineCollation : null;
  if (slots.length >= 4) {
    var rFirst = slots[0].rect;
    var rLast = slots[slots.length - 1].rect;
    if (Math.abs(rFirst[1] - rLast[1]) < 2) {
      var lx = (rFirst[0] < rLast[0]) ? rFirst : rLast;
      var rx = (rFirst[0] < rLast[0]) ? rLast : rFirst;
      spineCollation = { axis: "V", creaseX: (lx[2] + rx[0]) * 0.5, spanTopY: lx[1], spanBotY: lx[3] };
    } else if (Math.abs(rFirst[0] - rLast[0]) < 2) {
      var tx = (rFirst[1] > rLast[1]) ? rFirst : rLast;
      var bx = (rFirst[1] > rLast[1]) ? rLast : rFirst;
      spineCollation = { axis: "H", creaseY: (tx[3] + bx[1]) * 0.5, spanLeftX: tx[0], spanRightX: tx[2] };
    }
  }

  return { slots: slots, sheetA: sheetA, sheetB: sheetB, spineCollation: spineCollation };
}

function _formaApplyTwoSheetArtboards(doc, ctx, displayFormaNum) {
  if (!doc || !ctx || !ctx.sheetA || !ctx.sheetB) return;
  var rcA = ctx.sheetA.artboardRect;
  var rcB = ctx.sheetB.artboardRect;
  if (!rcA || !rcB) return;

  try {
    if (doc.artboards.length !== 2) {
      for (var k = doc.artboards.length - 1; k >= 2; k--) {
        try { doc.artboards[k].remove(); } catch (eRm) {}
      }
      while (doc.artboards.length < 2) {
        doc.artboards.add(rcB);
      }
      doc.artboards[0].artboardRect = rcA;
      doc.artboards[1].artboardRect = rcB;
    }
    doc.artboards[0].name = "Forma " + displayFormaNum + "A";
    doc.artboards[1].name = "Forma " + displayFormaNum + "B";
  } catch (eAb) {}
}

function _formaRefreshSheetTextLabels(doc, ctx, formaNum, fFirst, fLast, regColor) {
  var marksLyr = null;
  try { marksLyr = doc.layers.getByName("Printing & Color Marks"); } catch (eM) { return; }
  var wasLocked = marksLyr.locked;
  marksLyr.locked = false;

  try {
    var d = ctx.markOffsetPt || 11.34;
    var infoText = "";
    var cleanJob = _formaTrimStr(ctx.jobName);
    var cleanInfo = _formaTrimStr(ctx.pressInfo);
    if (cleanJob && cleanInfo) infoText = cleanJob + " · Pgs " + fFirst + "-" + fLast + " · " + cleanInfo;
    else if (cleanInfo) infoText = "Pgs " + fFirst + "-" + fLast + " · " + cleanInfo;
    else if (cleanJob) infoText = cleanJob + " · Pgs " + fFirst + "-" + fLast;

    var sides = [
      { tag: "A", box: ctx.sheetA, lbl: "Label_Forma_A", info: "Info_Forma_A", txt: "Forma " + formaNum + "A" },
      { tag: "B", box: ctx.sheetB, lbl: "Label_Forma_B", info: "Info_Forma_B", txt: "Forma " + formaNum + "B" }
    ];

    for (var s = 0; s < sides.length; s++) {
      var sd = sides[s];
      // Remove any previous live OR outlined label/info from Forma N-1
      _formaRemoveNamedItem(marksLyr, sd.lbl);
      _formaRemoveNamedItem(marksLyr, sd.lbl + "_OUT");
      _formaRemoveNamedItem(marksLyr, sd.info);
      _formaRemoveNamedItem(marksLyr, sd.info + "_OUT");

      if (!sd.box) continue;
      var stripTopY = (sd.box.y - sd.box.h) - d;
      if (ctx.formaLabel !== false) {
        _formaPlaceBottomFormaLabel(marksLyr, sd.lbl, sd.txt, sd.box.x + sd.box.w, stripTopY, regColor);
      }
      if (infoText) {
        _formaPlaceBottomNoteText(marksLyr, sd.info, infoText, sd.box.x, sd.box.w, stripTopY, regColor);
      }
    }
  } finally {
    marksLyr.locked = wasLocked;
  }
}

function _formaOutlineSheetTextLabels(doc) {
  var marksLyr = null;
  try { marksLyr = doc.layers.getByName("Printing & Color Marks"); } catch (eM) { return; }
  var wasLocked = marksLyr.locked;
  marksLyr.locked = false;
  try {
    var pairs = [
      ["Label_Forma_A", "Label_Forma_A_OUT"],
      ["Label_Forma_B", "Label_Forma_B_OUT"],
      ["Info_Forma_A", "Info_Forma_A_OUT"],
      ["Info_Forma_B", "Info_Forma_B_OUT"]
    ];
    for (var i = 0; i < pairs.length; i++) {
      try {
        var tf = marksLyr.textFrames.getByName(pairs[i][0]);
        if (tf) _formaOutlineTextFrame(tf, pairs[i][1]);
      } catch (e1) {}
    }
    // Catch any stray remaining text frame on Marks layer
    _formaOutlineAllTextInLayer(marksLyr);
  } finally {
    marksLyr.locked = wasLocked;
  }
}

/* Recursively collect items intersecting srcAb across all visible layers AND nested sublayers!
 * Uses strict 0.5 pt interior margin so touching artboards never bleed onto neighbor pages.
 * Temporarily unlocks locked layers/items and records them so source doc is left 100% unchanged. */
function _formaCollectAiLayerRecursive(lyr, srcAb, outItems, restoreLocks) {
  if (!lyr || !lyr.visible || lyr.template) return;
  if (lyr.name === "ARTIS_MARGINS" || lyr.name === "ARTIS_MARKS" || lyr.name === "ARTIS_PROOF" || lyr.name === "Page Numbers") return;

  if (lyr.locked) {
    try {
      lyr.locked = false;
      restoreLocks.push(lyr);
    } catch (eUL) {}
  }

  // Bottom-to-top stacking order: direct pageItems (bottom->top), then sublayers (bottom->top, sitting above)
  for (var p = lyr.pageItems.length - 1; p >= 0; p--) {
    var it = lyr.pageItems[p];
    try {
      if (!it || it.guides || it.hidden) continue;
      var b = it.geometricBounds;
      if (b[2] > srcAb[0] + 0.5 && b[0] < srcAb[2] - 0.5 && b[1] > srcAb[3] + 0.5 && b[3] < srcAb[1] - 0.5) {
        if (it.locked) {
          it.locked = false;
          restoreLocks.push(it);
        }
        outItems.push(it);
      }
    } catch (eChk) {}
  }

  if (lyr.layers && lyr.layers.length > 0) {
    for (var sl = lyr.layers.length - 1; sl >= 0; sl--) {
      _formaCollectAiLayerRecursive(lyr.layers[sl], srcAb, outItems, restoreLocks);
    }
  }
}

/* Build spatial artboard item buckets ONCE per Active .ai session (O(N) instead of O(N * pages)!).
 * Preserves exact bottom-to-top stacking order across all visible layers & nested sublayers. */
function _formaWalkIndexLayer(lyr, abRects, buckets) {
  if (!lyr || !lyr.visible || lyr.template) return;
  if (lyr.name === "ARTIS_MARGINS" || lyr.name === "ARTIS_MARKS" || lyr.name === "ARTIS_PROOF" || lyr.name === "Page Numbers") return;

  for (var p = lyr.pageItems.length - 1; p >= 0; p--) {
    var it = lyr.pageItems[p];
    try {
      if (!it || it.guides || it.hidden) continue;
      var b = it.geometricBounds;
      for (var a = 0; a < abRects.length; a++) {
        var ab = abRects[a];
        if (b[2] > ab[0] + 0.5 && b[0] < ab[2] - 0.5 && b[1] > ab[3] + 0.5 && b[3] < ab[1] - 0.5) {
          buckets[a].push(it);
        }
      }
    } catch (eChk) {}
  }

  if (lyr.layers && lyr.layers.length > 0) {
    for (var sl = lyr.layers.length - 1; sl >= 0; sl--) {
      _formaWalkIndexLayer(lyr.layers[sl], abRects, buckets);
    }
  }
}

function _formaBuildAiPageIndex(srcDoc) {
  var abRects = [];
  var buckets = [];
  for (var a = 0; a < srcDoc.artboards.length; a++) {
    var rc = srcDoc.artboards[a].artboardRect;
    abRects.push([rc[0], rc[1], rc[2], rc[3]]);
    buckets.push([]);
  }
  for (var l = srcDoc.layers.length - 1; l >= 0; l--) {
    _formaWalkIndexLayer(srcDoc.layers[l], abRects, buckets);
  }
  return { abRects: abRects, buckets: buckets };
}

function _formaUnlockAncestorChain(item, restoreLocks, seenMap) {
  var cur = item;
  while (cur && cur.typename !== "Document") {
    try {
      if (cur.locked) {
        cur.locked = false;
        restoreLocks.push(cur);
      }
      cur = cur.parent;
    } catch (eU) { break; }
  }
}

function _formaCopyAiArtboardToSlot(srcDoc, pageNum, targetDoc, targetLayer, abRect, rotAngle, resizeCfg, ctx) {
  var srcIdx = pageNum - 1;
  if (srcIdx < 0 || srcIdx >= srcDoc.artboards.length) return false;
  var srcAb = (ctx && ctx.aiArtboardRects && ctx.aiArtboardRects[srcIdx])
    ? ctx.aiArtboardRects[srcIdx]
    : srcDoc.artboards[srcIdx].artboardRect;
  var restoreLocks = [];
  var itemsToCopy = [];

  try {
    if (ctx && ctx.aiPageBuckets && ctx.aiPageBuckets[srcIdx]) {
      itemsToCopy = ctx.aiPageBuckets[srcIdx];
      for (var u = 0; u < itemsToCopy.length; u++) {
        _formaUnlockAncestorChain(itemsToCopy[u], restoreLocks, null);
      }
    } else {
      for (var l = srcDoc.layers.length - 1; l >= 0; l--) {
        _formaCollectAiLayerRecursive(srcDoc.layers[l], srcAb, itemsToCopy, restoreLocks);
      }
    }
    if (itemsToCopy.length === 0) return false;

    app.activeDocument = targetDoc;
    targetDoc.activeLayer = targetLayer;
    var grp = targetLayer.groupItems.add();
    var copied = 0;
    var shiftMeasured = !!(ctx && ctx.aiShiftMeasured);
    var shiftX = shiftMeasured ? ctx.aiShiftX : 0;
    var shiftY = shiftMeasured ? ctx.aiShiftY : 0;

    // Duplicate onto targetLayer FIRST (Illustrator throws 'MRAP' if duplicating directly into a GroupItem across docs!),
    // measure exact Illustrator cross-document canvas offset ONCE per session, then move into grp in exact z-order!
    for (var i = 0; i < itemsToCopy.length; i++) {
      try {
        var srcBounds = !shiftMeasured ? itemsToCopy[i].geometricBounds : null;
        var dup = itemsToCopy[i].duplicate(targetLayer, ElementPlacement.PLACEATBEGINNING);
        if (!shiftMeasured && srcBounds) {
          var dupBounds = dup.geometricBounds;
          shiftX = dupBounds[0] - srcBounds[0];
          shiftY = dupBounds[1] - srcBounds[1];
          shiftMeasured = true;
          if (ctx) {
            ctx.aiShiftMeasured = true;
            ctx.aiShiftX = shiftX;
            ctx.aiShiftY = shiftY;
          }
        }
        dup.move(grp, ElementPlacement.PLACEATBEGINNING);
        copied++;
      } catch (eDup) {}
    }

    if (copied === 0) {
      grp.remove();
      return false;
    }

    // Place trim clipping path at exact shifted srcAb coordinates so 0.00 pt offset ever occurs!
    var srcW = srcAb[2] - srcAb[0];
    var srcH = srcAb[1] - srcAb[3];
    var clipRect = grp.pathItems.rectangle(
      srcAb[1] + shiftY,
      srcAb[0] + shiftX,
      srcW,
      srcH
    );
    clipRect.filled = false;
    clipRect.stroked = false;
    clipRect.clipping = true;
    clipRect.move(grp, ElementPlacement.PLACEATBEGINNING);
    grp.clipped = true;

    // Auto-Resize BEFORE rotation (in natural upright page coordinates) so 0/180/-90/+90 all scale cleanly!
    if (resizeCfg && resizeCfg.enabled && resizeCfg.targetW > 1 && resizeCfg.targetH > 1 && srcW > 1 && srcH > 1) {
      if (Math.abs(srcW - resizeCfg.targetW) > 0.5 || Math.abs(srcH - resizeCfg.targetH) > 0.5) {
        if (resizeCfg.lockAspect) {
          var uniPct = Math.min(resizeCfg.targetW / srcW, resizeCfg.targetH / srcH) * 100;
          grp.resize(uniPct, uniPct, true, true, true, true, uniPct, Transformation.CENTER);
        } else {
          var sxPct = (resizeCfg.targetW / srcW) * 100;
          var syPct = (resizeCfg.targetH / srcH) * 100;
          grp.resize(sxPct, syPct, true, true, true, true, (sxPct + syPct) * 0.5, Transformation.CENTER);
        }
      }
    }

    if (rotAngle !== 0) {
      grp.rotate(rotAngle, true, true, true, true, Transformation.CENTER);
    }
    // Always position from clipRect.geometricBounds center -> abRect center (zero bleed/overflow drift!)
    var cb = clipRect.geometricBounds;
    var abCx = (abRect[0] + abRect[2]) * 0.5;
    var abCy = (abRect[1] + abRect[3]) * 0.5;
    var cbCx = (cb[0] + cb[2]) * 0.5;
    var cbCy = (cb[1] + cb[3]) * 0.5;
    grp.translate(abCx - cbCx, abCy - cbCy);
    return true;
  } finally {
    // Always restore every source document lock so master .ai is 100% untouched!
    for (var r = restoreLocks.length - 1; r >= 0; r--) {
      try { restoreLocks[r].locked = true; } catch (eRelock) {}
    }
  }
}

function Artis_Forma_preparePlacement(opts) {
  try {
    var o = opts || {};
    var templateDoc = o.templateDocName ? _formaFindDocByName(o.templateDocName) : null;
    if (!templateDoc && app.documents.length > 0 && _formaIsTemplateDoc(app.activeDocument)) {
      templateDoc = app.activeDocument;
    }
    if (!templateDoc) {
      // Search all open docs for a valid Forma Setup template
      for (var d = 0; d < app.documents.length; d++) {
        if (_formaIsTemplateDoc(app.documents[d])) {
          templateDoc = app.documents[d];
          break;
        }
      }
    }
    if (!templateDoc || !_formaIsTemplateDoc(templateDoc)) {
      return _err("No Forma Setup template is open. Click '1. Setup Artboards' first (your source .ai file was safely protected).");
    }

    var abCount = templateDoc.artboards.length;
    app.activeDocument = templateDoc;

    if (o.removePageNumbers !== false) {
      try {
        var guideLyr = templateDoc.layers.getByName("Page Numbers");
        guideLyr.visible = true;
        guideLyr.locked = false;
        guideLyr.remove();
      } catch (eG) {}
    }

    var pdfLayer;
    try {
      pdfLayer = templateDoc.layers.getByName("PDF Content");
    } catch (eL) {
      pdfLayer = templateDoc.layers.add();
      pdfLayer.name = "PDF Content";
      try { pdfLayer.move(templateDoc, ElementPlacement.PLACEATEND); } catch (eM) {}
    }
    pdfLayer.visible = true;
    pdfLayer.locked = false;
    templateDoc.activeLayer = pdfLayer;

    var saveFormat = o.saveFormat || "ai";
    var saveDirPath = o.saveFolder || "";
    if (saveFormat !== "open") {
      if (!saveDirPath) return _err("Select a save folder first.");
      var outFolder = new Folder(saveDirPath);
      if (!outFolder.exists) outFolder.create();
    }

    var markOffPt = (o.marks && typeof o.marks.markOffsetPt === "number") ? o.marks.markOffsetPt : 11.34;
    var colorPos = (o.marks && o.marks.colorPos) ? o.marks.colorPos : "4corners";
    var outerCuts = !!(o.marks && o.marks.outerCuts);
    var topSideMid = !!(o.marks && o.marks.topSideMid);

    // Snapshot all 4/8/16 slot rects & rotations from the live open template BEFORE any 2-Sheet collapse!
    var snap = _formaSnapshotTemplateGeometry(templateDoc, o.plan, markOffPt, colorPos, outerCuts, topSideMid);

    // Pre-index Active .ai artboard items ONCE (O(N) spatial buckets instead of rescanning 16x per Forma!)
    var aiPageBuckets = null;
    var aiArtboardRects = null;
    if ((o.sourceType || "pdf") === "ai" && o.sourceDocName) {
      var srcPre = _formaFindDocByName(o.sourceDocName);
      if (srcPre) {
        var idxData = _formaBuildAiPageIndex(srcPre);
        aiPageBuckets = idxData.buckets;
        aiArtboardRects = idxData.abRects;
      }
    }

    var token = "ctp_" + (new Date().getTime());
    _artisFormaRun[token] = {
      templateDoc: templateDoc,
      pdfLayer: pdfLayer,
      sourceType: o.sourceType || "pdf",
      sourceDocName: o.sourceDocName || "",
      pdfPath: o.pdfPath || "",
      saveFolder: saveDirPath,
      saveFormat: saveFormat,
      jobName: o.jobName || "Forma",
      layoutTag: (abCount === 8) ? "2x2" : ((abCount === 4) ? "1x2" : "2x4"),
      pagesPerForma: abCount,
      slots: snap.slots,
      aiPageBuckets: aiPageBuckets,
      aiArtboardRects: aiArtboardRects,
      aiShiftMeasured: false,
      aiShiftX: 0,
      aiShiftY: 0,
      startedMs: (new Date().getTime()),
      unlinkAssets: (o.unlinkAssets !== false),
      outlineFonts: (o.outlineFonts !== false),
      expandAppearance: (o.expandAppearance !== false),
      twoSheetArtboards: (o.twoSheetArtboards !== false),
      autoResize: !!o.autoResize,
      lockAspect: (o.lockAspect !== false),
      targetPageW: (o.plan && typeof o.plan.origWPt === "number") ? o.plan.origWPt : 0,
      targetPageH: (o.plan && typeof o.plan.origHPt === "number") ? o.plan.origHPt : 0,
      rgbMode: o.rgbMode || "output_only",
      colorMode: (o.colorOpts && o.colorOpts.mode) ? o.colorOpts.mode : "cmyk",
      marksInk: (o.marks && o.marks.marksInk) ? o.marks.marksInk : "auto",
      formaLabel: (o.marks && o.marks.formaLabel !== false),
      colorBoxes: (o.marks && o.marks.colorBoxes !== false),
      collation: !!(o.marks && o.marks.collation),
      colorPos: colorPos,
      markOffsetPt: markOffPt,
      channels: (o.colorOpts && o.colorOpts.channels) ? o.colorOpts.channels : null,
      pressInfo: (o.marks && o.marks.pressInfo) ? _formaTrimStr(o.marks.pressInfo) : "",
      sheetA: snap.sheetA,
      sheetB: snap.sheetB,
      spineCollation: snap.spineCollation,
      totalPlaced: 0,
      savedFiles: [],
      plateLog: [],
      warnings: []
    };

    return _ok("Prepared template (" + abCount + " slots).", [], {
      token: token,
      pagesPerForma: abCount,
      layoutTag: _artisFormaRun[token].layoutTag
    });
  } catch (e) {
    return _err("Prepare placement failed: " + e.message);
  }
}

function Artis_Forma_runSingleForma(opts) {
  var prevAlert = app.userInteractionLevel;
  var prevCrop = null;
  var prevPage = null;
  try {
    var o = opts || {};
    var ctx = _artisFormaRun[o.token];
    if (!ctx || !ctx.templateDoc) return _err("Invalid placement session token.");

    var doc = ctx.templateDoc;
    var pdfLayer = ctx.pdfLayer;
    var formaNum = parseInt(o.formaNum, 10) || 1;
    var displayFormaNum = parseInt(o.displayFormaNum, 10) || formaNum;
    var totalFormas = parseInt(o.totalFormas, 10) || 1;
    var startPage = parseInt(o.startPage, 10) || 1;
    var endPage = parseInt(o.endPage, 10) || ctx.pagesPerForma;
    var clearAfterSave = !!o.clearAfterSave;

    app.activeDocument = doc;
    doc.activeLayer = pdfLayer;
    _formaClearLayer(pdfLayer);
    _formaPurgeUnusedResources(doc);

    var regColor = _formaResolveMarksColor(doc, ctx.colorMode, ctx.marksInk, ctx.channels);
    var basePage = startPage - 1 + (formaNum - 1) * ctx.pagesPerForma;
    var fFirst = basePage + 1;
    var fLast = Math.min(endPage, basePage + ctx.pagesPerForma);

    // Refresh clean editable Forma XA / XB, Press Notes & stepped Spine Collation for this Forma
    _formaRefreshSheetTextLabels(doc, ctx, displayFormaNum, fFirst, fLast, regColor);
    if (ctx.collation && ctx.spineCollation) {
      try {
        _formaDrawSpineCollationMark(doc.layers.getByName("Printing & Color Marks"), ctx.spineCollation, displayFormaNum, regColor);
      } catch (eColM) {}
    }

    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    var placedThisForma = 0;

    if (ctx.sourceType === "ai") {
      var srcDoc = _formaFindDocByName(ctx.sourceDocName);
      if (!srcDoc) return _err("Source .ai document no longer open: " + ctx.sourceDocName);
      for (var sAi = 1; sAi <= ctx.pagesPerForma; sAi++) {
        var targetPgAi = basePage + sAi;
        if (targetPgAi > endPage) continue;
        var slotInfoAi = ctx.slots[sAi - 1];
        var abRectAi = slotInfoAi.rect;
        var rotAi = slotInfoAi.rot;
        var slotW0 = Math.abs(abRectAi[2] - abRectAi[0]);
        var slotH0 = Math.abs(abRectAi[1] - abRectAi[3]);
        var natW = (rotAi === 90 || rotAi === -90) ? slotH0 : slotW0;
        var natH = (rotAi === 90 || rotAi === -90) ? slotW0 : slotH0;
        var resizeCfgAi = {
          enabled: ctx.autoResize,
          lockAspect: ctx.lockAspect,
          targetW: (ctx.targetPageW > 1) ? ctx.targetPageW : natW,
          targetH: (ctx.targetPageH > 1) ? ctx.targetPageH : natH
        };
        if (_formaCopyAiArtboardToSlot(srcDoc, targetPgAi, doc, pdfLayer, abRectAi, rotAi, resizeCfgAi, ctx)) {
          placedThisForma++;
        }
      }
    } else {
      var pdfFile = new File(ctx.pdfPath);
      if (!pdfFile.exists) return _err("PDF file not found: " + ctx.pdfPath);

      var pdfOptions = null;
      try { pdfOptions = app.preferences.PDFFileOptions; } catch (eP1) {
        try { pdfOptions = app.preferences.pdfFileOptions; } catch (eP2) {}
      }
      if (pdfOptions) {
        prevCrop = pdfOptions.pDFCropToBox;
        prevPage = pdfOptions.pageToOpen;
        pdfOptions.pDFCropToBox = PDFBoxType.PDFTRIMBOX;
      }

      for (var slot = 1; slot <= ctx.pagesPerForma; slot++) {
        var targetPdfPage = basePage + slot;
        if (targetPdfPage > endPage) continue;

        var slotInfo = ctx.slots[slot - 1];
        var abRect = slotInfo.rect;
        var rotAngle = slotInfo.rot;

        if (pdfOptions) pdfOptions.pageToOpen = targetPdfPage;

        var placedItem = pdfLayer.placedItems.add();
        placedItem.file = pdfFile;

        var abW = abRect[2] - abRect[0];
        var abH = abRect[1] - abRect[3];

        // Auto-Resize BEFORE rotation (in natural upright PDF coordinates) so 0/180/-90/+90 all scale cleanly!
        if (ctx.autoResize) {
          var tgtW = (ctx.targetPageW > 1) ? ctx.targetPageW : ((rotAngle === 90 || rotAngle === -90) ? abH : abW);
          var tgtH = (ctx.targetPageH > 1) ? ctx.targetPageH : ((rotAngle === 90 || rotAngle === -90) ? abW : abH);
          var pw = placedItem.width;
          var ph = placedItem.height;
          if (pw > 1 && ph > 1 && (Math.abs(pw - tgtW) > 0.5 || Math.abs(ph - tgtH) > 0.5)) {
            if (ctx.lockAspect) {
              var scaleUni = Math.min(tgtW / pw, tgtH / ph) * 100;
              placedItem.resize(scaleUni, scaleUni, true, true, true, true, scaleUni, Transformation.CENTER);
            } else {
              var scaleX = (tgtW / pw) * 100;
              var scaleY = (tgtH / ph) * 100;
              placedItem.resize(scaleX, scaleY, true, true, true, true, (scaleX + scaleY) * 0.5, Transformation.CENTER);
            }
          }
        }

        if (rotAngle !== 0) {
          placedItem.rotate(rotAngle, true, true, true, true, Transformation.CENTER);
        }

        placedItem.left = abRect[0] + (abW - placedItem.width) * 0.5;
        placedItem.top = abRect[1] - (abH - placedItem.height) * 0.5;
        placedThisForma++;
      }
    }

    /* ----------------------------------------------------------------------
     * PRESS-READY PRE-SAVE PIPELINE (Exact Safe Order!)
     *   1. Unlink / Embed ALL PlacedItems + Break SymbolItem links
     *   2. Expand Appearance (expandStyle at 300 PPI) FIRST (preserves text multi-strokes/warps!)
     *   3. Outline ALL Live TextFrames SECOND (recursively inside all groups)
     *   4. Color Pass THIRD (1C Grayscale OR RGB->CMYK w/ K100 Overprint Black Text)
     *   5. Auto Color Boxes update (CMYK + Spot/Pantone inks!)
     *   6. Outline Forma Labels & Press Notes LAST
     *   7. Collapse 4/8/16 slot artboards -> 2 clean full-sheet artboards (Forma NA & NB) before save!
     * -------------------------------------------------------------------- */
    if (placedThisForma > 0) {
      if (ctx.unlinkAssets || ctx.colorMode === "k1") {
        _formaEmbedAllInLayer(pdfLayer);
        _formaBreakSymbolsInLayer(pdfLayer);
        try {
          for (var sClr = doc.symbols.length - 1; sClr >= 0; sClr--) {
            try { doc.symbols[sClr].remove(); } catch (eSc) {}
          }
        } catch (eSc0) {}
      }
      if (ctx.expandAppearance) {
        _formaExpandAppearanceOnLayer(doc, pdfLayer);
      }
      if (ctx.outlineFonts) {
        _formaOutlineAllTextInLayer(pdfLayer);
      }
      if (ctx.colorMode === "k1") {
        _formaConvertLayerToGrayscale(doc, pdfLayer);
      } else if (ctx.rgbMode !== "off") {
        _formaConvertLayerRgbToCmyk(doc, pdfLayer);
      }
    }

    // Auto Color Plate Boxes + Smart K-Only Plate-Saving Ink Switch!
    if (ctx.colorMode === "auto" && placedThisForma > 0 && ctx.sheetA && ctx.sheetB) {
      try {
        var scanRect = [
          ctx.sheetA.x - 10,
          ctx.sheetA.y + 10,
          ctx.sheetB.x + ctx.sheetB.w + 10,
          ctx.sheetA.y - ctx.sheetA.h - 10
        ];
        var det = { hasC: false, hasM: false, hasY: false, hasK: false, hasRaster: false, spots: [], spotMap: {} };
        _regScanLayerPlates(pdfLayer, scanRect, det);
        var autoItems = [];
        var isPureKOnly = (!det.hasRaster && !det.hasC && !det.hasM && !det.hasY && (!det.spots || det.spots.length === 0) && det.hasK);

        if (det.hasRaster) {
          autoItems = _formaBuildSelectedColorItems("cmyk", null);
        } else {
          if (det.hasC) autoItems.push({ label: "C", c: 100, m: 0, y: 0, k: 0 });
          if (det.hasM) autoItems.push({ label: "M", c: 0, m: 100, y: 0, k: 0 });
          if (det.hasY) autoItems.push({ label: "Y", c: 0, m: 0, y: 100, k: 0 });
          if (det.hasK) autoItems.push({ label: "K", c: 0, m: 0, y: 0, k: 100 });
        }
        // Append detected Spot / Pantone plates with real SpotColor swatches!
        if (det.spots && det.spots.length > 0) {
          var maxSp = Math.min(4, det.spots.length);
          for (var spI = 0; spI < maxSp; spI++) {
            try {
              var spInfo = det.spots[spI];
              var spObj = doc.spots.getByName(spInfo.name);
              var spCol = new SpotColor();
              spCol.spot = spObj;
              spCol.tint = 100;
              autoItems.push({ label: "S" + (spI + 1), c: 0, m: 0, y: 0, k: 100, fillColorObj: spCol });
            } catch (eSp) {}
          }
        }
        if (!autoItems.length) autoItems = _formaBuildSelectedColorItems("cmyk", null);

        // Plate-Saving Smart Ink: if this Forma is pure K-only and marksInk is "auto", switch ALL marks
        // to pure K100 so CTP burns 1 Black plate instead of wasting 4 plates! Switch back to [Reg] on color Formas.
        var activeMarksInk = regColor;
        if (ctx.marksInk === "auto") {
          activeMarksInk = isPureKOnly ? _makeCmyk(0, 0, 0, 100) : _formaGetRegColor(doc);
          _formaRecolorSheetMarksInk(doc, activeMarksInk);
        }

        if (ctx.colorBoxes) {
          var marksLyr = doc.layers.getByName("Printing & Color Marks");
          _formaDrawColorBoxesForSheet(marksLyr, "ColorBoxes_A", ctx.sheetA, ctx.colorPos, ctx.markOffsetPt, activeMarksInk, autoItems);
          _formaDrawColorBoxesForSheet(marksLyr, "ColorBoxes_B", ctx.sheetB, ctx.colorPos, ctx.markOffsetPt, activeMarksInk, autoItems);
        }

        var tagArr = [];
        for (var ti = 0; ti < autoItems.length; ti++) tagArr.push(autoItems[ti].label);
        ctx.plateLog.push("F" + displayFormaNum + ":" + tagArr.join(""));
      } catch (eAutoCol) {}
    }

    // Outline Forma XA / XB & Press Notes right before saving so ZERO live text exists anywhere!
    if (ctx.outlineFonts) {
      _formaOutlineSheetTextLabels(doc);
    }

    // Collapse 4/8/16 slot artboards into 2 clean full-sheet artboards (Forma NA & Forma NB) for printing & CTP!
    if (ctx.twoSheetArtboards) {
      _formaApplyTwoSheetArtboards(doc, ctx, displayFormaNum);
    }

    // Zero-Tolerance Final Verification Gate before saving!
    var remainingLinks = doc.placedItems.length;
    var remainingLiveText = doc.textFrames.length;
    var formaWarnings = [];
    if (ctx.unlinkAssets && remainingLinks > 0) {
      var wL = "Forma " + displayFormaNum + ": " + remainingLinks + " link(s) could not be embedded (check missing links!).";
      formaWarnings.push(wL);
      ctx.warnings.push(wL);
    }
    if (ctx.outlineFonts && remainingLiveText > 0) {
      var wT = "Forma " + displayFormaNum + ": " + remainingLiveText + " text frame(s) remained live.";
      formaWarnings.push(wT);
      ctx.warnings.push(wT);
    }

    ctx.totalPlaced += placedThisForma;

    // Save Forma output file(s)
    var safePrefix = String(ctx.jobName || "").replace(/[^a-zA-Z0-9_\-]/g, "_").replace(/^_+|_+$/g, "");
    var baseName = (!safePrefix || safePrefix === "Forma")
      ? ("Forma_" + displayFormaNum + "_" + ctx.layoutTag)
      : (safePrefix + "_Forma_" + displayFormaNum + "_" + ctx.layoutTag);
    var savedPath = "";

    if (ctx.saveFormat === "ai" || ctx.saveFormat === "both") {
      var aiFile = new File(ctx.saveFolder + "/" + baseName + ".ai");
      var aiOpts = new IllustratorSaveOptions();
      aiOpts.embedICCProfile = true;
      aiOpts.pdfCompatible = true;
      aiOpts.compressed = true;
      doc.saveAs(aiFile, aiOpts);
      savedPath = aiFile.fsName;
      ctx.savedFiles.push(savedPath);
    }
    if (ctx.saveFormat === "pdf" || ctx.saveFormat === "both") {
      var outPdf = new File(ctx.saveFolder + "/" + baseName + ".pdf");
      var pOpts = new PDFSaveOptions();
      pOpts.preserveEditability = false;
      pOpts.optimization = true;
      doc.saveAs(outPdf, pOpts);
      savedPath = outPdf.fsName;
      ctx.savedFiles.push(savedPath);
    }

    if (clearAfterSave && ctx.saveFormat !== "open") {
      _formaClearLayer(pdfLayer);
    }

    return _ok(
      "Forma " + displayFormaNum + " (" + formaNum + "/" + totalFormas + ", " + placedThisForma + " pages).",
      formaWarnings,
      {
        formaNum: formaNum,
        displayFormaNum: displayFormaNum,
        placed: placedThisForma,
        savedPath: savedPath,
        artboards: doc.artboards.length,
        remainingLinks: remainingLinks,
        remainingLiveText: remainingLiveText
      }
    );
  } catch (e) {
    return _err("Forma placement error: " + e.message);
  } finally {
    app.userInteractionLevel = prevAlert;
    try {
      var po = app.preferences.PDFFileOptions;
      if (prevCrop !== null) po.pDFCropToBox = prevCrop;
      if (prevPage !== null) po.pageToOpen = prevPage;
    } catch (eRest) {}
  }
}

function Artis_Forma_finishPlacement(token, cancelled) {
  try {
    var ctx = token ? _artisFormaRun[token] : null;
    if (!ctx) return _ok(cancelled ? "Forma run cancelled." : "Done.");
    var doc = ctx.templateDoc;
    var totalPlaced = ctx.totalPlaced;
    var savedCount = ctx.savedFiles.length;
    var saveFolder = ctx.saveFolder;
    var warns = ctx.warnings || [];
    var plateLog = ctx.plateLog || [];
    var elapsedSec = ctx.startedMs ? Math.max(0.1, Math.round(((new Date().getTime()) - ctx.startedMs) / 100) / 10) : 0;
    delete _artisFormaRun[token];

    if (doc) {
      try {
        app.activeDocument = doc;
        app.executeMenuCommand("fitall");
        _refocusDoc(doc);
      } catch (eFit) {}
    }

    if (cancelled) {
      return _ok("Cancelled after " + totalPlaced + " page(s).", warns, { folder: saveFolder });
    }
    var verifiedTag = (warns.length === 0) ? " · 0 links, 0 fonts" : "";
    var timeTag = elapsedSec > 0 ? (" in " + elapsedSec + "s") : "";
    var plateTag = plateLog.length > 0 ? (" (" + plateLog.slice(0, 4).join(", ") + (plateLog.length > 4 ? "…" : "") + ")") : "";
    var msg = (ctx.saveFormat === "open")
      ? ("Placed " + totalPlaced + "p" + timeTag + verifiedTag + plateTag)
      : ("Saved " + savedCount + " Forma(s) (" + totalPlaced + "p)" + timeTag + verifiedTag + plateTag);
    return _ok(msg, warns, {
      folder: saveFolder,
      savedCount: savedCount,
      totalPlaced: totalPlaced,
      elapsedSec: elapsedSec,
      plateLog: plateLog
    });
  } catch (e) {
    return _ok("Forma session finished.");
  }
}
