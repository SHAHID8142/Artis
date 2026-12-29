/* Automated unit tests for client/image-inspector.js (PSD, PNG, JPEG, TIFF LE/BE, WebP, BMP, GIF, PDF) */
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const insp = require("../client/image-inspector.js");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "artis-insp-"));

function write(name, buf) {
  const p = path.join(tmp, name);
  fs.writeFileSync(p, buf);
  return p;
}

try {
  // 1. PSD/PSB color modes
  const psdRgb = Buffer.alloc(26); psdRgb.write("8BPS", 0); psdRgb.writeUInt16BE(3, 24);
  const psdCmyk = Buffer.alloc(26); psdCmyk.write("8BPS", 0); psdCmyk.writeUInt16BE(4, 24);
  const psdGray = Buffer.alloc(26); psdGray.write("8BPS", 0); psdGray.writeUInt16BE(1, 24);
  const psdLab = Buffer.alloc(26); psdLab.write("8BPS", 0); psdLab.writeUInt16BE(9, 24);
  assert.strictEqual(insp.inspectImageColorSpace(write("rgb.psd", psdRgb)), "rgb");
  assert.strictEqual(insp.inspectImageColorSpace(write("cmyk.psd", psdCmyk)), "cmyk");
  assert.strictEqual(insp.inspectImageColorSpace(write("gray.psd", psdGray)), "grayscale");
  assert.strictEqual(insp.inspectImageColorSpace(write("lab.psd", psdLab)), "lab");
  console.log("PASS: PSD header color modes (RGB, CMYK, Grayscale, Lab)");

  // 2. PNG color types
  const pngRgb = Buffer.alloc(30);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(pngRgb);
  pngRgb.write("IHDR", 12);
  pngRgb[25] = 6;
  const pngGray = Buffer.from(pngRgb); pngGray[25] = 0;
  const pngIdx = Buffer.from(pngRgb); pngIdx[25] = 3;
  assert.strictEqual(insp.inspectImageColorSpace(write("rgb.png", pngRgb)), "rgb");
  assert.strictEqual(insp.inspectImageColorSpace(write("gray.png", pngGray)), "grayscale");
  assert.strictEqual(insp.inspectImageColorSpace(write("idx.png", pngIdx)), "indexed");
  console.log("PASS: PNG header color types (RGBA, Grayscale, Indexed)");

  // 3. JPEG SOF markers (RGB, CMYK, Grayscale)
  const jpgRgb = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x10, 0x00, 0x10, 0x03]);
  const jpgCmyk = Buffer.from(jpgRgb); jpgCmyk[17] = 4;
  const jpgGray = Buffer.from(jpgRgb); jpgGray[17] = 1;
  assert.strictEqual(insp.inspectImageColorSpace(write("rgb.jpg", jpgRgb)), "rgb");
  assert.strictEqual(insp.inspectImageColorSpace(write("cmyk.jpg", jpgCmyk)), "cmyk");
  assert.strictEqual(insp.inspectImageColorSpace(write("gray.jpg", jpgGray)), "grayscale");
  console.log("PASS: JPEG SOF channel count (RGB, CMYK, Grayscale)");

  // 4. TIFF Little-Endian (II) & Big-Endian (MM) PhotometricInterpretation
  const tifCmyk = Buffer.alloc(32);
  tifCmyk.write("II", 0); tifCmyk.writeUInt16LE(42, 2); tifCmyk.writeUInt32LE(8, 4);
  tifCmyk.writeUInt16LE(1, 8); tifCmyk.writeUInt16LE(262, 10); tifCmyk.writeUInt16LE(3, 12);
  tifCmyk.writeUInt32LE(1, 14); tifCmyk.writeUInt16LE(5, 18);

  const tifRgb = Buffer.alloc(32);
  tifRgb.write("MM", 0); tifRgb.writeUInt16BE(42, 2); tifRgb.writeUInt32BE(8, 4);
  tifRgb.writeUInt16BE(1, 8); tifRgb.writeUInt16BE(262, 10); tifRgb.writeUInt16BE(3, 12);
  tifRgb.writeUInt32BE(1, 14); tifRgb.writeUInt16BE(2, 18);

  assert.strictEqual(insp.inspectImageColorSpace(write("cmyk.tif", tifCmyk)), "cmyk");
  assert.strictEqual(insp.inspectImageColorSpace(write("rgb.tif", tifRgb)), "rgb");
  console.log("PASS: TIFF LE/BE PhotometricInterpretation (CMYK, RGB)");

  // 5. WebP, BMP, GIF & PDF page counts
  const webp = Buffer.alloc(16); webp.write("RIFF", 0); webp.write("WEBP", 8);
  const bmp = Buffer.alloc(16); bmp.write("BM", 0);
  const gif = Buffer.alloc(16); gif.write("GIF89a", 0);
  assert.strictEqual(insp.inspectImageColorSpace(write("a.webp", webp)), "rgb");
  assert.strictEqual(insp.inspectImageColorSpace(write("a.bmp", bmp)), "rgb");
  assert.strictEqual(insp.inspectImageColorSpace(write("a.gif", gif)), "indexed");

  const pdf1 = write("one.pdf", Buffer.from("%PDF-1.4\n1 0 obj << /Type /Pages /Count 1 >> endobj\n%%EOF"));
  const pdf5 = write("five.pdf", Buffer.from("%PDF-1.4\n1 0 obj << /Type /Pages /Count 5 >> endobj\n%%EOF"));
  assert.strictEqual(insp.getPdfPageCount(pdf1), 1);
  assert.strictEqual(insp.getPdfPageCount(pdf5), 5);

  const batch = insp.inspectBatch([pdf1, pdf5, path.join(tmp, "cmyk.psd")]);
  assert.strictEqual(batch[insp.normalizeKey(pdf5)].pdfPages, 5);
  assert.strictEqual(batch[insp.normalizeKey(path.join(tmp, "cmyk.psd"))].colorSpace, "cmyk");
  console.log("PASS: WebP, BMP, GIF, PDF page counts & inspectBatch");

  console.log("\nALL IMAGE & PDF HEADER INSPECTOR TESTS PASSED.");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
