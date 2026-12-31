/* Automated Node.js unit test suite for client/tabs-math.js */
const assert = require("assert");
const M = require("../client/tabs-math.js");

function near(a, b, tol = 0.05) {
  assert(Math.abs(a - b) <= tol, `Expected ${a} ≈ ${b} (±${tol})`);
}

// 1. Unit conversions round-trip cleanly
for (const u of ["mm", "cm", "in", "pt", "px"]) {
  const pt = M.toPt(25.4, u);
  near(M.fromPt(pt, u), 25.4, 0.01);
}
near(M.toPt(25.4, "mm"), 72, 0.01);
near(M.toPt(2.54, "cm"), 72, 0.01);
near(M.toPt(1, "in"), 72, 0.001);
console.log("PASS: Unit conversions (mm, cm, in, pt, px)");

// 2. Even to Right (start = 0)
const e3 = M.generateStops({
  mode: "even_end",
  count: 3,
  widthPt: 300,
  startPt: 0,
  endPt: 0,
  align: "left",
  alignPattern: "last_right",
  leader: ".",
  leaderScope: "last"
});
assert.strictEqual(e3.length, 3);
near(e3[0].posPt, 100); assert.strictEqual(e3[0].align, "left"); assert.strictEqual(e3[0].leader, "");
near(e3[1].posPt, 200); assert.strictEqual(e3[1].align, "left"); assert.strictEqual(e3[1].leader, "");
near(e3[2].posPt, 300); assert.strictEqual(e3[2].align, "right"); assert.strictEqual(e3[2].leader, ".");

// Even to Right with start > 0 and end inset > 0
const eStart = M.generateStops({
  mode: "even_end",
  count: 3,
  widthPt: 300,
  startPt: 40,
  endPt: 20,
  align: "center",
  alignPattern: "center_last_right"
});
assert.strictEqual(eStart.length, 3);
near(eStart[0].posPt, 40);  assert.strictEqual(eStart[0].align, "center");
near(eStart[1].posPt, 160); assert.strictEqual(eStart[1].align, "center");
near(eStart[2].posPt, 280); assert.strictEqual(eStart[2].align, "right");
console.log("PASS: Even-to-Right distribution, patterns & leader scoping");

// 3. Equal Columns (count + 1 equal columns)
const cols = M.generateStops({
  mode: "even_cols",
  count: 3,
  widthPt: 400,
  startPt: 0,
  endPt: 0,
  align: "left"
});
assert.strictEqual(cols.length, 3);
near(cols[0].posPt, 100);
near(cols[1].posPt, 200);
near(cols[2].posPt, 300);
console.log("PASS: Equal Columns distribution");

// 4. Fixed Step mode (with start=0 and start>0)
const fix0 = M.generateStops({
  mode: "fixed",
  count: 4,
  stepPt: 50,
  startPt: 0,
  alignPattern: "alternating_lr"
});
assert.strictEqual(fix0.length, 4);
near(fix0[0].posPt, 50);  assert.strictEqual(fix0[0].align, "left");
near(fix0[1].posPt, 100); assert.strictEqual(fix0[1].align, "right");
near(fix0[2].posPt, 150); assert.strictEqual(fix0[2].align, "left");
near(fix0[3].posPt, 200); assert.strictEqual(fix0[3].align, "right");

const fixOffset = M.generateStops({ mode: "fixed", count: 3, stepPt: 30, startPt: 25 });
near(fixOffset[0].posPt, 25);
near(fixOffset[1].posPt, 55);
near(fixOffset[2].posPt, 85);
console.log("PASS: Fixed Step mode & alternating alignment");

// 5. Shift, Scale, Merge & Dedupe invariants
const shiftedUp = M.shiftStops(cols, 15);
near(shiftedUp[0].posPt, 115);
near(shiftedUp[2].posPt, 315);

const shiftedClamp = M.shiftStops([{ posPt: 5, align: "left" }], -50);
assert.strictEqual(shiftedClamp.length, 1);
assert(shiftedClamp[0].posPt >= 0.5, "Clamped shift must remain positive");

const scaled = M.scaleStopsToWidth(cols, 300, 600);
near(scaled[0].posPt, 200);
near(scaled[2].posPt, 600);

const merged = M.mergeStops(
  [{ posPt: 100, align: "left" }, { posPt: 200, align: "center" }],
  [{ posPt: 100.1, align: "right" }, { posPt: 50, align: "decimal", decimalChar: "," }]
);
assert.strictEqual(merged.length, 3);
near(merged[0].posPt, 50);    assert.strictEqual(merged[0].decimalChar, ",");
near(merged[1].posPt, 100.1); assert.strictEqual(merged[1].align, "right"); // incoming overrides duplicate within 0.25pt
near(merged[2].posPt, 200);   assert.strictEqual(merged[2].align, "center");
console.log("PASS: Shift, proportional scale, merge & deduplication");

// 6. All built-in presets produce valid ascending stops within width
for (const key of ["price_list", "toc_dots", "table_3col", "table_4col", "invoice_4col", "bilingual_2col"]) {
  const ps = M.buildPreset(key, 300);
  assert(ps.length >= 1, `Preset ${key} returned empty stops`);
  for (let i = 0; i < ps.length; i++) {
    assert(ps[i].posPt > 0 && ps[i].posPt <= 300.01, `Preset ${key} stop out of width: ${ps[i].posPt}`);
    if (i > 0) assert(ps[i].posPt > ps[i - 1].posPt, `Preset ${key} stops not ascending`);
  }
}
console.log("PASS: All 6 built-in tab presets valid");

console.log("\nALL TAB STOPS MATH TESTS PASSED.");
