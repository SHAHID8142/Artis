const assert = require("assert");
const math = require("../client/paste-math.js");

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log("  PASS:", name);
}

console.log("Running Smart Paste Math tests...");

test("1. Unit conversions round-trip accurately", () => {
  assert.strictEqual(math.fromPt(math.toPt(25.4, "mm"), "in"), 1);
  assert.strictEqual(math.fromPt(math.toPt(2, "in"), "pt"), 144);
  assert.strictEqual(math.fromPt(math.toPt(1.5, "cm"), "mm"), 15);
});

test("2. parsePageRange handles open ends, commas, reversed ranges, and allowEmpty", () => {
  assert.deepStrictEqual(math.parsePageRange("2-4, 7, 9-", 10, false), [1, 2, 3, 6, 8, 9]);
  assert.deepStrictEqual(math.parsePageRange("-3, 8-6", 10, false), [0, 1, 2, 5, 6, 7]);
  assert.deepStrictEqual(math.parsePageRange("", 4, false), [0, 1, 2, 3]);
  assert.deepStrictEqual(math.parsePageRange("", 4, true), []);
});

test("3. resolveTargetIndices supports All, Odd, Even, StartPage parity shift, and SkipActive", () => {
  // 6 artboards (0..5), startPage=1 -> Odd: 0,2,4 | Even: 1,3,5
  assert.deepStrictEqual(math.resolveTargetIndices({ scope: "odd" }, 6, 0), [0, 2, 4]);
  assert.deepStrictEqual(math.resolveTargetIndices({ scope: "odd", skipActive: true }, 6, 0), [2, 4]);
  assert.deepStrictEqual(math.resolveTargetIndices({ scope: "even" }, 6, 0), [1, 3, 5]);
  // startPage=2 (AB1 is Book Page 2 -> Even!) -> Odd pages are AB 2,4,6 -> indices [1, 3, 5]
  assert.deepStrictEqual(math.resolveTargetIndices({ scope: "odd", startPage: 2 }, 6, 0), [1, 3, 5]);
});

test("4. resolveTargetIndices supports Range + Parity + Exclude + Step + Name Filter", () => {
  const abs = [
    { name: "Cover Front" },
    { name: "Inner 2" },
    { name: "Inner 3" },
    { name: "Inner 4" },
    { name: "Inner 5" },
    { name: "Spine" },
    { name: "Inner 7" },
    { name: "Cover Back" }
  ];
  // Exclude "Cover, Spine" by name + exclude page 4 explicitly -> leaves [1, 2, 4, 6]
  assert.deepStrictEqual(
    math.resolveTargetIndices({
      scope: "all",
      exclude: "4",
      nameFilterMode: "exclude",
      nameFilter: "cover, spine"
    }, 8, 0, abs),
    [1, 2, 4, 6]
  );

  // Range 2-8, Even only -> 2,4,6,8 -> indices [1,3,5,7]; step=2 -> [1, 5]
  assert.deepStrictEqual(
    math.resolveTargetIndices({
      scope: "range",
      range: "2-8",
      rangeParity: "even",
      step: 2
    }, 8, 0),
    [1, 5]
  );
});

test("5. resolveTargetIndices supports Manual Pick and explicit sourceIndex skip", () => {
  assert.deepStrictEqual(
    math.resolveTargetIndices({
      scope: "pick",
      pickedIndices: [5, 1, 3, 1],
      skipActive: true,
      sourceIndex: 3
    }, 8, 0),
    [1, 5]
  );
});

test("6. formatPageToken formats English, Bangla, Arabic, Roman, and zero-padding", () => {
  assert.strictEqual(math.formatPageToken(7, "en", 2), "07");
  assert.strictEqual(math.formatPageToken(24, "bn", 3), "\u09E6\u09E8\u09EA");
  assert.strictEqual(math.formatPageToken(15, "ar", 2), "\u0661\u0665");
  assert.strictEqual(math.formatPageToken(14, "roman_lower", 1), "xiv");
  assert.strictEqual(math.formatPageToken(9, "roman_upper", 1), "IX");
});

test("7. computeTargetPlacement pins Bottom-Right & Center accurately across mixed-size artboards", () => {
  // Source AB: 300x400 at [0, 0, 300, -400]; footer box 50x20 at 20pt from right & 30pt from bottom:
  // bR = 280, bL = 230; bB = -370, bT = -350
  const srcAb = [0, 0, 300, -400];
  const srcBox = [230, -350, 280, -370];
  // Dest AB: wider & taller 500x600 at [600, 0, 1100, -600]
  const dstAb = [600, 0, 1100, -600];
  // Assume initial clone landed top-left relative ([830, -350, 880, -370])
  const curBox = [830, -350, 880, -370];
  const p = math.computeTargetPlacement(srcBox, srcAb, dstAb, curBox, { pinAnchor: "bottom_right" });
  // Expected: right edge at 1100 - 20 = 1080 -> targetLeft = 1030; bottom at -600 + 30 = -570 -> targetTop = -550
  assert.strictEqual(p.targetLeft, 1030);
  assert.strictEqual(p.targetTop, -550);
  assert.strictEqual(p.dx, 200);
  assert.strictEqual(p.dy, -200);
});

test("8. computeTargetPlacement mirrors outer-edge X across Facing Pages even when {#} text grows wider", () => {
  // Odd Page 1 (300x400 at [0, 0, 300, -400]): folio on outer right margin (30pt from right): [230, -360, 270, -375] (width=40)
  const srcAb = [0, 0, 300, -400];
  const srcBox = [230, -360, 270, -375];

  // Even Page 100 (at [350, 0, 650, -400]): text grew to width=55 ([580, -360, 635, -375])
  const evenAb = [350, 0, 650, -400];
  const curEven = [580, -360, 635, -375];
  const pEven = math.computeTargetPlacement(srcBox, srcAb, evenAb, curEven, {
    mirrorFacing: true,
    shouldMirrorPage: true,
    pinAnchor: "bottom_right"
  });
  // Mirrored onto Even page -> outer LEFT edge must be locked at 350 + 30 = 380!
  assert.strictEqual(pEven.targetLeft, 380);

  // Odd Page 101 (at [700, 0, 1000, -400]): same parity (shouldMirrorPage=false), text grew to width=55
  const oddAb = [700, 0, 1000, -400];
  const curOdd = [930, -360, 985, -375];
  const pOdd = math.computeTargetPlacement(srcBox, srcAb, oddAb, curOdd, {
    mirrorFacing: true,
    shouldMirrorPage: false,
    pinAnchor: "bottom_right"
  });
  // Unmirrored Odd page -> outer RIGHT edge locked at 1000 - 30 = 970 -> targetLeft = 970 - 55 = 915!
  assert.strictEqual(pOdd.targetLeft, 915);
});

console.log(`\nALL ${passed} PASTE-MATH TESTS PASSED.`);
