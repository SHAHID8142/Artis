/* Automated unit tests for Artis Margins & Facing-Pages Math Engine */
const assert = require("assert");
const M = require("../client/margins-math.js");

function near(a, b, eps = 0.02) {
  assert(Math.abs(a - b) <= eps, `Expected ${a} ≈ ${b} (±${eps})`);
}

// 1. Unit conversions
near(M.toPt(25.4, "mm"), 72);
near(M.toPt(2.54, "cm"), 72);
near(M.toPt(1, "in"), 72);
near(M.toPt(36, "pt"), 36);
near(M.fromPt(72, "mm"), 25.4);
near(M.fromPt(72, "in"), 1);
console.log("PASS: Unit conversions (mm, cm, in, pt, px)");

// 2. Page range & scope targeting (Single, All, Range, Odd, Even, Start Page offset)
assert.deepStrictEqual(M.parsePageRange("1-3, 6, 8-9", 10), [0, 1, 2, 5, 7, 8]);
assert.deepStrictEqual(M.parsePageRange("5-3", 6), [2, 3, 4]);
assert.deepStrictEqual(M.parsePageRange("4-", 6), [3, 4, 5]);
assert.deepStrictEqual(M.resolveTargetIndices({ scope: "active" }, 8, 3), [3]);
assert.deepStrictEqual(M.resolveTargetIndices({ scope: "all" }, 4, 0), [0, 1, 2, 3]);
assert.deepStrictEqual(M.resolveTargetIndices({ scope: "odd", startPage: 1 }, 6, 0), [0, 2, 4]);
assert.deepStrictEqual(M.resolveTargetIndices({ scope: "even", startPage: 1 }, 6, 0), [1, 3, 5]);
// Start page = 2 flips parity: AB0 is page 2 (even), AB1 is page 3 (odd)
assert.deepStrictEqual(M.resolveTargetIndices({ scope: "odd", startPage: 2 }, 6, 0), [1, 3, 5]);
assert.deepStrictEqual(M.resolveTargetIndices({ scope: "even", startPage: 2 }, 6, 0), [0, 2, 4]);
// Range + parity filter (e.g. pages 2-8 even only)
assert.deepStrictEqual(
  M.resolveTargetIndices({ scope: "range", range: "2-8", rangeParity: "even", startPage: 1 }, 10, 0),
  [1, 3, 5, 7]
);
console.log("PASS: Single, All, Range, Odd/Even scopes & startPage parity");

// 3. Facing Pages LTR mirroring (Odd = right-hand page -> spine on LEFT; Even = left-hand -> spine on RIGHT)
const ltrOpts = { layoutMode: "facing", direction: "ltr", unit: "pt", top: 36, bottom: 48, inside: 60, outside: 30 };
const ltrOdd = M.resolvePageMarginsPt(ltrOpts, 1);
assert.strictEqual(ltrOdd.isOdd, true);
assert.strictEqual(ltrOdd.spineSide, "left");
assert.strictEqual(ltrOdd.left, 60);
assert.strictEqual(ltrOdd.right, 30);
assert.strictEqual(ltrOdd.top, 36);
assert.strictEqual(ltrOdd.bottom, 48);

const ltrEven = M.resolvePageMarginsPt(ltrOpts, 2);
assert.strictEqual(ltrEven.isOdd, false);
assert.strictEqual(ltrEven.spineSide, "right");
assert.strictEqual(ltrEven.left, 30);
assert.strictEqual(ltrEven.right, 60);
console.log("PASS: Facing Pages LTR Odd/Even spine mirroring");

// 4. Facing Pages RTL mirroring (Arabic/Urdu: Odd = left-hand page -> spine on RIGHT; Even = right-hand -> spine on LEFT)
const rtlOpts = { layoutMode: "facing", direction: "rtl", unit: "pt", top: 36, bottom: 48, inside: 60, outside: 30 };
const rtlOdd = M.resolvePageMarginsPt(rtlOpts, 1);
assert.strictEqual(rtlOdd.spineSide, "right");
assert.strictEqual(rtlOdd.left, 30);
assert.strictEqual(rtlOdd.right, 60);

const rtlEven = M.resolvePageMarginsPt(rtlOpts, 2);
assert.strictEqual(rtlEven.spineSide, "left");
assert.strictEqual(rtlEven.left, 60);
assert.strictEqual(rtlEven.right, 30);
console.log("PASS: Facing Pages RTL Odd/Even spine mirroring");

// 5. Custom Independent Odd & Even margins (all 8 values separate)
const customOpts = {
  layoutMode: "custom", unit: "pt",
  oddTop: 20, oddBottom: 30, oddLeft: 50, oddRight: 25,
  evenTop: 40, evenBottom: 35, evenLeft: 22, evenRight: 55
};
const cOdd = M.resolvePageMarginsPt(customOpts, 3);
assert.deepStrictEqual([cOdd.top, cOdd.bottom, cOdd.left, cOdd.right], [20, 30, 50, 25]);
const cEven = M.resolvePageMarginsPt(customOpts, 4);
assert.deepStrictEqual([cEven.top, cEven.bottom, cEven.left, cEven.right], [40, 35, 22, 55]);
console.log("PASS: Custom independent Odd & Even 8-side margins");

// 6. Full Artboard Plan: Columns, Rows, Gutters, Header/Footer, Bleed, Center Crosshairs
const plan = M.computeArtboardPlan(400, 600, {
  layoutMode: "facing", direction: "ltr", unit: "pt",
  top: 40, bottom: 60, inside: 50, outside: 30,
  cols: 3, colGutter: 10,
  rows: 2, rowGutter: 20,
  showHeaderFooter: true, headerOffset: 15, footerOffset: 20,
  showBleed: true, bleed: 9,
  showCenter: true, centerTo: "margins"
}, 1);
assert.strictEqual(plan.valid, true);
assert.strictEqual(plan.box.left, 50);
assert.strictEqual(plan.box.right, 370);
assert.strictEqual(plan.box.width, 320); // 400 - 50 - 30
assert.strictEqual(plan.box.height, 500); // 600 - 40 - 60
// 3 cols in 320pt with 2*10pt gutters => each col = 100pt -> lines at 150, 160, 260, 270
assert.deepStrictEqual(plan.colLines, [150, 160, 260, 270]);
// 2 rows in 500pt with 1*20pt gutter => each row = 240pt -> lines at 280, 300
assert.deepStrictEqual(plan.rowLines, [280, 300]);
assert.strictEqual(plan.headerY, 55);   // 40 + 15
assert.strictEqual(plan.footerY, 520);  // 540 - 20
assert.strictEqual(plan.centerX, 210);  // 50 + 320/2
assert.strictEqual(plan.centerY, 290);  // 40 + 500/2
assert.deepStrictEqual(plan.bleedBox, { left: -9, top: -9, right: 409, bottom: 609, width: 418, height: 618, bleedPt: 9 });
console.log("PASS: Columns, Rows, Gutters, Header/Footer, Center & Bleed plan");

// 7. Oversized margins safely rejected
const bad = M.computeArtboardPlan(100, 100, { layoutMode: "uniform", unit: "pt", top: 60, bottom: 50, left: 10, right: 10 }, 1);
assert.strictEqual(bad.valid, false);
console.log("PASS: Oversized margin guard");

// 8. Built-in presets convert cleanly to inches & mm
const pBook = M.getPresetInUnit("book_facing", "in");
assert.strictEqual(pBook.layoutMode, "facing");
near(pBook.inside, 20 / 25.4, 0.005);
near(pBook.outside, 14 / 25.4, 0.005);
console.log("PASS: Built-in editorial presets valid");

console.log("\nALL 8 MARGINS MATH TESTS PASSED.");
