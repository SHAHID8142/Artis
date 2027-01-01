"use strict";

var assert = require("assert");
var path = require("path");
var fs = require("fs");
var MathEngine = require(path.join(__dirname, "..", "client", "forma-math.js"));
var Preview = require(path.join(__dirname, "..", "client", "forma-preview.js"));

var passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log("PASS:", name);
}

/* Helper: Verify digital re-fold & physical Front<->Back leaf backup */
function assertSignatureBackupAndOrder(formaSize, direction, foldVariant) {
  var u = MathEngine.unfoldSignature(formaSize, direction, foldVariant);
  var R = u.rows;
  var C = u.cols;
  assert.strictEqual(R * C * 2, formaSize, "Total faces must equal " + formaSize);

  // 1. Zero missing or duplicate pages
  var seenFront = {};
  var seenBack = {};
  for (var r = 0; r < R; r++) {
    for (var c = 0; c < C; c++) {
      var fp = u.front[r][c].p;
      var bp = u.back[r][c].p;
      assert(!seenFront[fp], "Duplicate front page " + fp);
      assert(!seenBack[bp], "Duplicate back page " + bp);
      seenFront[fp] = true;
      seenBack[bp] = true;
    }
  }
  for (var p = 1; p <= formaSize; p++) {
    assert(seenFront[p] || seenBack[p], "Missing page " + p);
    assert(!(seenFront[p] && seenBack[p]), "Page " + p + " on both sides");
  }

  // 2. Physical Front <-> Back leaf backup (1<->2, 3<->4, ..., (N-1)<->N)
  // When turning sheet left-to-right, Front(r, c) backs up Back(r, C - 1 - c)
  for (var rr = 0; rr < R; rr++) {
    for (var cc = 0; cc < C; cc++) {
      var fCell = u.front[rr][cc];
      var bCell = u.back[rr][C - 1 - cc];
      var expectedPartner = (fCell.p % 2 === 1) ? (fCell.p + 1) : (fCell.p - 1);
      assert.strictEqual(
        bCell.p,
        expectedPartner,
        formaSize + "p " + direction + " backup mismatch at (" + rr + "," + cc + "): " + fCell.p + " vs " + bCell.p
      );
      assert.strictEqual(
        fCell.r,
        bCell.r,
        formaSize + "p " + direction + " rotation mismatch at (" + rr + "," + cc + ")"
      );
    }
  }

  // 3. Digital re-fold upright proof: bottom row (or head-to-head opposite) folds upright (0 deg)
  var uprightCount = 0;
  for (var r2 = 0; r2 < R; r2++) {
    for (var c2 = 0; c2 < C; c2++) {
      if (u.front[r2][c2].r === 0) uprightCount++;
    }
  }
  if (R === 1) {
    assert.strictEqual(uprightCount, C, "4p must have all upright faces");
  } else {
    assert.strictEqual(uprightCount, (R * C) / 2, "Half of faces upright before head fold");
  }
}

/* 1. Test all signature sizes (4, 8, 12, 16, 24, 32) across LTR & RTL */
[4, 8, 12, 16, 24, 32].forEach(function (sz) {
  ["ltr", "rtl"].forEach(function (dir) {
    test("Unfolding backup & upright proof: " + sz + "p " + dir.toUpperCase(), function () {
      assertSignatureBackupAndOrder(sz, dir, "head_to_head");
      assertSignatureBackupAndOrder(sz, dir, "foot_to_foot");
    });
  });
});

/* 2. Test Perfect Binding + Spine Milling + Dynamic Collation Mark + Bleed Clipping */
test("16p Perfect Bound Double Demy: bleed clipping, gripper, dynamic collation", function () {
  var plan = MathEngine.computeImpositionPlan({
    totalSourcePages: 64,
    formaSize: 16,
    binding: "perfect",
    pressMode: "sheetwise",
    direction: "ltr",
    trimWMm: 140,
    trimHMm: 216,
    sheetWMm: 36 * 25.4,
    sheetHMm: 23 * 25.4,
    gripperMm: 12,
    bleedMm: 3,
    grindMm: 2,
    headTrimMm: 6,
    footTrimMm: 6,
    outerTrimMm: 6
  });

  assert.strictEqual(plan.totalFormas, 4);
  assert.strictEqual(plan.plateSets, 8);
  plan.formas.forEach(function (fm, idx) {
    assert(fm.fits, "Forma " + fm.formaNumber + " must fit Double Demy");
    assert(fm.collationMark, "Collation mark must be computed");
    assert.strictEqual(fm.collationMark.stepIndex, idx + 1);
    fm.frontSlots.concat(fm.backSlots).forEach(function (s) {
      assert.strictEqual(s.bleedPt.spine, 0, "Spine bleed must always clip to 0");
      assert(s.yPt - s.bleedPt.foot >= fm.gripperBotPt - 0.01, "Must never violate bottom gripper");
    });
  });
  // Verify stepped collation tick moves downward per forma
  assert(plan.formas[0].collationMark.tickYTopPt > plan.formas[1].collationMark.tickYTopPt);
  assert(plan.formas[1].collationMark.tickYTopPt > plan.formas[2].collationMark.tickYTopPt);
});

/* 3. Test Saddle Stitch + Creep Compensation */
test("Saddle Stitch 32p (8p signatures) + Creep Compensation", function () {
  var plan = MathEngine.computeImpositionPlan({
    totalSourcePages: 32,
    formaSize: 8,
    binding: "saddle",
    pressMode: "sheetwise",
    direction: "ltr",
    trimWMm: 140,
    trimHMm: 210,
    sheetWMm: 700,
    sheetHMm: 500,
    gripperMm: 10,
    bleedMm: 3,
    gsm: 130
  });

  assert.strictEqual(plan.totalFormas, 4);
  assert(plan.maxCreepMm > 0, "Creep must be > 0 for 32p saddle");
  // Outer forma (0) has 0 creep; inner forma (3) has max creep
  assert.strictEqual(plan.formas[0].frontSlots[0].creepShiftPt, 0);
  assert(plan.formas[3].frontSlots[0].creepShiftPt > 0);
  // Nested order: Forma 1 contains page 1 and page 32
  var f1Pages = plan.formas[0].frontSlots.concat(plan.formas[0].backSlots).map(function (s) { return s.page; });
  assert(f1Pages.indexOf(1) !== -1 && f1Pages.indexOf(32) !== -1, "Outer saddle forma must contain 1 & 32");
});

/* 4. Test Cut & Stack */
test("Cut & Stack 32p (8p sheets)", function () {
  var plan = MathEngine.computeImpositionPlan({
    totalSourcePages: 32,
    formaSize: 8,
    binding: "cutstack",
    pressMode: "sheetwise",
    direction: "ltr",
    trimWMm: 100,
    trimHMm: 150,
    sheetWMm: 700,
    sheetHMm: 500
  });
  assert.strictEqual(plan.totalFormas, 4);
  var allPages = [];
  plan.formas.forEach(function (fm) {
    fm.frontSlots.concat(fm.backSlots).forEach(function (s) {
      if (s.page !== null) allPages.push(s.page);
    });
  });
  allPages.sort(function (a, b) { return a - b; });
  assert.strictEqual(allPages.length, 32);
  for (var i = 0; i < 32; i++) assert.strictEqual(allPages[i], i + 1);
});

/* 5. Test Work & Turn and Work & Tumble (Double Gripper) */
test("Work & Turn and Work & Tumble press modes", function () {
  var wt = MathEngine.computeImpositionPlan({
    totalSourcePages: 8,
    formaSize: 8,
    binding: "perfect",
    pressMode: "workturn",
    trimWMm: 100,
    trimHMm: 140,
    sheetWMm: 900,
    sheetHMm: 600,
    gripperMm: 12
  });
  assert.strictEqual(wt.plateSets, 1);
  assert(wt.formas[0].centerCutXPt !== null, "W&T must compute centerCutXPt");

  var wtumble = MathEngine.computeImpositionPlan({
    totalSourcePages: 8,
    formaSize: 8,
    binding: "perfect",
    pressMode: "worktumble",
    trimWMm: 100,
    trimHMm: 140,
    sheetWMm: 600,
    sheetHMm: 900,
    gripperMm: 12
  });
  assert.strictEqual(wtumble.plateSets, 1);
  assert(wtumble.formas[0].gripperTopPt > 0, "Work & Tumble must enforce top gripper");
  assert.strictEqual(wtumble.formas[0].gripperTopPt, wtumble.formas[0].gripperBotPt);
});

/* 6. Test Smart Mixed-Signature Remainders (108p -> 6x16p + 1x8p W&T + 1x4p W&T) */
test("Smart Mixed-Signature Remainders for 108 pages", function () {
  var plan = MathEngine.computeImpositionPlan({
    totalSourcePages: 108,
    formaSize: 16,
    binding: "perfect",
    pressMode: "sheetwise",
    remainderMode: "mixed",
    trimWMm: 140,
    trimHMm: 216,
    sheetWMm: 36 * 25.4,
    sheetHMm: 23 * 25.4
  });
  assert.strictEqual(plan.totalFormas, 8);
  assert.strictEqual(plan.formas[6].signatureSize, 8);
  assert.strictEqual(plan.formas[6].pressMode, "workturn");
  assert.strictEqual(plan.formas[7].signatureSize, 4);
  assert.strictEqual(plan.formas[7].pressMode, "workturn");
  assert.strictEqual(plan.plateSets, 6 * 2 + 1 + 1);
});

/* 7. Test 16,383 pt Illustrator 2D Grid & Auto-Batching + 32p Heavy Stock Warning */
test("2D Grid stays within 16,000 pt canvas limit & 32p heavy-stock warning", function () {
  var plan = MathEngine.computeImpositionPlan({
    totalSourcePages: 1600,
    formaSize: 32,
    binding: "perfect",
    pressMode: "sheetwise",
    gsm: 150,
    trimWMm: 140,
    trimHMm: 216,
    sheetWMm: 1000,
    sheetHMm: 700
  });
  assert(plan.warnings.some(function (w) { return w.indexOf("gusseting") !== -1; }), "Must warn on 32p heavy stock");
  assert(plan.batches.length >= 2, "Large job must auto-batch");
  plan.batches.forEach(function (batch) {
    batch.forEach(function (ab) {
      assert(ab.xPt + ab.wPt <= MathEngine.MAX_AI_CANVAS_PT, "Artboard X exceeds canvas limit");
      assert(Math.abs(ab.yPt) + ab.hPt <= MathEngine.MAX_AI_CANVAS_PT, "Artboard Y exceeds canvas limit");
    });
  });
});

/* 8. Test Custom Rows x Cols, Custom Margins, Fit-to-Slot, and Manual Slot Overrides */
test("Custom Rows x Cols, explicit margins, Fit-to-Slot, and manual slot overrides", function () {
  var plan = MathEngine.computeImpositionPlan({
    totalSourcePages: 12,
    formaType: "custom",
    customRows: 3,
    customCols: 2,
    pageScaleMode: "fit",
    autoCenter: false,
    marginLeftMm: 15,
    marginTopMm: 12,
    marginRightMm: 15,
    marginBottomMm: 14,
    colGapMm: 4,
    rowGapMm: 4,
    trimWMm: 200,
    trimHMm: 300,
    sheetWMm: 450,
    sheetHMm: 640,
    slotOverrides: {
      "1:front:0:0": { page: 99, rotation: 90 },
      "1:back:0:1": { page: null, rotation: 270 }
    }
  });

  assert.strictEqual(plan.totalFormas, 1);
  var fm = plan.formas[0];
  assert.strictEqual(fm.rows, 3);
  assert.strictEqual(fm.cols, 2);
  assert(fm.fits, "Fit-to-Slot must fit inside usable sheet area");
  assert.strictEqual(fm.frontSlots[0].page, 99);
  assert.strictEqual(fm.frontSlots[0].rotation, 90);
  assert.strictEqual(fm.frontSlots[0].isOverridden, true);
  assert.strictEqual(fm.backSlots[1].page, null);
  assert.strictEqual(fm.backSlots[1].rotation, 270);
});

/* 9. Test Auto-Fit Sheet (5.65x8.65 in Magazine), Spine vs Pair Cut Gap, & Middle Marks */
test("Auto-Fit Sheet (5.65x8.65 in 64p magazine), Spine/Cut/Row gaps & middle marks", function () {
  var plan = MathEngine.computeImpositionPlan({
    totalSourcePages: 64,
    formaSize: 16,
    binding: "perfect",
    pressMode: "sheetwise",
    sheetMode: "auto",
    trimWMm: 5.65 * 25.4,
    trimHMm: 8.65 * 25.4,
    spineGutterMm: 0,
    cutGapMm: 6,
    rowGapMm: 6,
    outerMarginMm: 12.7, // 0.5 in
    gripperMm: 15.24     // 0.6 in
  });
  assert.strictEqual(plan.totalFormas, 4);
  assert.strictEqual(plan.plateSets, 8);
  var fm = plan.formas[0];
  assert.strictEqual(fm.fits, true);
  assert.strictEqual(fm.sheetMode, "auto");
  // Expected width: 4 * 5.65*72 + 1 * (6mm) + 2 * (12.7mm)
  var expFootW = 4 * 5.65 * 72 + MathEngine.mmToPt(6);
  var expSheetW = expFootW + MathEngine.mmToPt(12.7) * 2;
  var expFootH = 2 * 8.65 * 72 + MathEngine.mmToPt(6);
  var expSheetH = expFootH + MathEngine.mmToPt(15.24) + MathEngine.mmToPt(12.7);
  assert(Math.abs(fm.footprintWPt - expFootW) < 0.2, "Footprint W mismatch");
  assert(Math.abs(fm.sheetWPt - expSheetW) < 0.2, "Auto Sheet W mismatch");
  assert(Math.abs(fm.sheetHPt - expSheetH) < 0.2, "Auto Sheet H mismatch");
  assert.strictEqual(fm.midXMarks.length, 3, "16p (4 cols) must produce 3 column middle marks (spine, cut, spine)");
  assert.strictEqual(fm.midXMarks[0].kind, "spine");
  assert.strictEqual(fm.midXMarks[1].kind, "cut");
  assert.strictEqual(fm.midXMarks[2].kind, "spine");
  assert.strictEqual(fm.midYMarks.length, 1, "16p (2 rows) must produce 1 row middle mark");
  assert(fm.blockBoundsPt.left > 30 && fm.blockBoundsPt.bottom > 40, "Outer margin & gripper applied");
});

/* 10. Test Presets JSON, Folding Dummy PDF & Streaming PDF/EPS File Inspector */
test("forma-presets.json, Folding Dummy PDF & Streaming PDF/EPS Inspector", function () {
  var presets = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "client", "forma-presets.json"), "utf8"));
  assert(presets.sheets.length >= 12);
  var plan = MathEngine.computeImpositionPlan({ totalSourcePages: 16, formaSize: 16 });
  var pdf = Preview.generateFoldingDummyPdf(plan, { paper: "a4", formaIndex: 1 });
  assert(pdf.indexOf("%PDF-1.4") === 0, "Must start with %PDF-1.4");
  assert(pdf.indexOf("%%EOF") !== -1, "Must end with %%EOF");

  var os = require("os");
  var zlib = require("zlib");
  var FileInsp = require("../client/forma-file-inspector.js");
  var tmpPdf = path.join(os.tmpdir(), "artis_test_dummy.pdf");
  var tmpEps = path.join(os.tmpdir(), "artis_test_dummy.eps");
  try {
    fs.writeFileSync(tmpPdf, pdf, "latin1");
    var pInfo = FileInsp.inspectExternalFile(fs, zlib, tmpPdf);
    assert.strictEqual(pInfo.format, "pdf");
    assert.strictEqual(pInfo.pageCount, 2);
    assert(Math.abs(pInfo.trimWPt - 841.89) < 1, "PDF width mismatch");

    var epsMock = "%!PS-Adobe-3.0 EPSF-3.0\n%%HiResBoundingBox: 0 0 406.8 622.8\n%%Pages: 1\n%%DocumentProcessColors: Cyan Magenta Yellow Black\n%%EOF\n";
    fs.writeFileSync(tmpEps, epsMock, "latin1");
    var eInfo = FileInsp.inspectExternalFile(fs, zlib, tmpEps);
    assert.strictEqual(eInfo.format, "eps");
    assert.strictEqual(eInfo.pageCount, 1);
    assert(Math.abs(eInfo.trimWPt - 406.8) < 0.2, "EPS width mismatch");
    assert.strictEqual(eInfo.detectedPlates.k, true);
  } finally {
    try { fs.unlinkSync(tmpPdf); } catch (e1) {}
    try { fs.unlinkSync(tmpEps); } catch (e2) {}
  }
});

/* 11. Test Book CTP Maker 2x2 (8p -90/+90), 2x4 (16p 180/0), 1x2 (4p) LTR & RTL + Spacing */
test("Book CTP Maker layouts (2x2 8p, 2x4 16p, 1x2 4p) LTR/RTL backup pairs & spacing", function () {
  // 2x4 (16p) LTR exact Book_CTP_MAKER.jsx matrix + 52p magazine
  var p16 = MathEngine.buildBookCtpPlan({
    layout: "2x4", direction: "ltr",
    trimWMm: 5.65 * 25.4, trimHMm: 8.65 * 25.4,
    totalSourcePages: 52,
    spineGapMm: 0, midGapHMm: 6, rowGapVMm: 4
  });
  assert.strictEqual(p16.pagesPerForma, 16);
  assert.strictEqual(p16.totalFormas, 4);
  assert.strictEqual(p16.blanksOnLastForma, 12);
  assert.strictEqual(p16.orderedSlots.length, 16);
  // Check exact Sheet A bottom row [4, 13, 16, 1] & top row [5, 12, 9, 8]
  assert.deepStrictEqual(p16.sheetA.slots.map(function (s) { return s.slotPage; }), [5, 12, 9, 8, 4, 13, 16, 1]);
  assert.deepStrictEqual(p16.sheetB.slots.map(function (s) { return s.slotPage; }), [7, 10, 11, 6, 2, 15, 14, 3]);
  // Verify exact physical Front<->Back backup pairs on 2x4 and 2x2 (both LTR & RTL)
  ["1x2", "2x2", "2x4"].forEach(function (lay) {
    ["ltr", "rtl"].forEach(function (dir) {
      var g = MathEngine.getBookCtpGrids(lay, dir);
      for (var r = 0; r < g.rows; r++) {
        for (var c = 0; c < g.cols; c++) {
          var a = g.sheetA[r][c].p;
          var b = g.sheetB[r][g.cols - 1 - c].p;
          var pairA = Math.ceil(a / 2);
          var pairB = Math.ceil(b / 2);
          assert.strictEqual(pairA, pairB, lay + " " + dir + " backup mismatch: " + a + " vs " + b);
          assert.notStrictEqual(a, b);
        }
      }
    });
  });
  // Verify 2x2 landscape artboard dimensions (abW = origH, abH = origW)
  var p8 = MathEngine.buildBookCtpPlan({ layout: "2x2", trimWMm: 5.5 * 25.4, trimHMm: 8.5 * 25.4, totalSourcePages: 32 });
  assert.strictEqual(p8.landscapeSlots, true);
  assert(Math.abs(p8.abW - 8.5 * 72) < 0.2 && Math.abs(p8.abH - 5.5 * 72) < 0.2, "2x2 artboards must be landscape");
  assert.strictEqual(p8.totalFormas, 4);

  // Verify unified markOffsetPt + 4-corner A<->B collision auto-clearance + 2-Sheet artboards + Reprint Forma # + Collation
  var pWideOff = MathEngine.buildBookCtpPlan({
    layout: "2x4", trimWMm: 140, trimHMm: 216, totalSourcePages: 64,
    startPage: 33, endPage: 48,
    markOffsetMm: 18, colorPos: "4corners", sheetGapMm: 20
  });
  assert(pWideOff.markOffsetPt > 50, "markOffsetPt should reflect 18mm");
  assert.strictEqual(pWideOff.sheetGapAutoExpanded, true, "Tight A<->B gap must auto-expand for 4-corner marks");
  assert(pWideOff.sheetGapPt >= 2 * (pWideOff.markOffsetPt + 11) + 18 - 0.2, "Sheet A right marks must not touch Sheet B left marks");
  assert.strictEqual(pWideOff.startFormaNum, 3, "Pages 33-48 on 2x4 must auto-label as Forma 3");
  assert(pWideOff.spineCollation && pWideOff.spineCollation.axis === "V", "2x4 spine collation must be vertical between Pg 16 & Pg 1");
  assert(pWideOff.sheetA.artboardRect[2] < pWideOff.sheetB.artboardRect[0], "2-Sheet Artboard A and B must never overlap");
  assert(pWideOff.sheetA.artboardRect[0] < pWideOff.sheetA.x - pWideOff.markOffsetPt - 11, "Artboard A must enclose left 4-corner color boxes");
  assert(pWideOff.sheetA.artboardRect[3] < (pWideOff.sheetA.y - pWideOff.sheetA.h) - pWideOff.markOffsetPt - 12, "Artboard A must enclose bottom strip");

  // Verify 2x2 horizontal spine collation between Pg 8 and Pg 1
  var p2x2Col = MathEngine.buildBookCtpPlan({ layout: "2x2", trimWMm: 140, trimHMm: 216, totalSourcePages: 16 });
  assert(p2x2Col.spineCollation && p2x2Col.spineCollation.axis === "H", "2x2 spine collation must be horizontal between Pg 8 & Pg 1");
});

console.log("\nALL " + passed + " FORMA MATH TESTS PASSED.");
