/* Automated static QA audit across the entire Artis repository:
 * - Syntax check for every client/*.js and host/*.jsx
 * - Strict ES3 ExtendScript checks on all host/*.jsx
 * - Zero duplicate global functions/vars across host/*.jsx
 * - 100% client -> host function binding integrity
 * - 100% DOM ID & feature toggle integrity
 * - Valid client/forma-presets.json and CSXS/manifest.xml
 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const errors = [];
const warnings = [];

const jsxFiles = fs.readdirSync(path.join(root, "host")).filter(f => f.endsWith(".jsx")).sort();
const jsFiles = fs.readdirSync(path.join(root, "client")).filter(f => f.endsWith(".js")).sort();
const htmlFiles = fs.readdirSync(path.join(root, "client")).filter(f => f.endsWith(".html")).sort();
const htmlByFile = new Map(htmlFiles.map(f => [f, fs.readFileSync(path.join(root, "client", f), "utf8")]));
const htmlAll = Array.from(htmlByFile.values()).join("\n");

// 1. Node syntax check for all client JS & host JSX (plus CEP mixed-context UMD check)
for (const f of jsFiles) {
  const fullPath = path.join(root, "client", f);
  try {
    execFileSync(process.execPath, ["--check", fullPath], { stdio: "pipe" });
  } catch (e) {
    errors.push(`Syntax error in client/${f}: ${e.stderr ? e.stderr.toString() : e.message}`);
  }
  const src = fs.readFileSync(fullPath, "utf8");
  if (/module\.exports\s*=[\s\S]{0,80}\}\s*else\s*\{/.test(src)) {
    errors.push(`CEP mixed-context UMD bug in client/${f}: never use 'else' after module.exports; always also attach to root/window.`);
  }
}
for (const f of jsxFiles) {
  let src = fs.readFileSync(path.join(root, "host", f), "utf8");
  if (f === "index.jsx") src = src.replace(/^\/\/@include.*$/gm, "");
  try {
    execFileSync(process.execPath, ["--check"], { input: src, stdio: ["pipe", "pipe", "pipe"] });
  } catch (e) {
    errors.push(`Syntax error in host/${f}: ${e.stderr ? e.stderr.toString() : e.message}`);
  }
}

// 2. Strict ES3 check on all host/*.jsx
const es3Checks = [
  ["let", /\blet\s+[a-zA-Z_$]/],
  ["const", /\bconst\s+[a-zA-Z_$]/],
  ["arrow", /=>/],
  ["backtick", /`/],
  ["trailing-comma", /,\s*[\}\]]/],
  ["String.trim()", /\.trim\s*\(/],
  ["Array.forEach", /\.forEach\s*\(/],
  ["Array.map", /\.map\s*\(/],
  ["Array.filter", /\.filter\s*\(/],
  ["Object.keys", /Object\.keys\s*\(/],
  ["JSON.*", /\bJSON\.(parse|stringify)\b/],
  ["Date.now()", /Date\.now\s*\(/],
  ["ES6 string method", /\.(startsWith|endsWith|includes)\s*\(/],
  ["Invalid ImageColorSpace enum", /ImageColorSpace\.(GRAYSCALE|INDEXED|SEPARATION|DEVICEN|MULTICHANNEL)\b/]
];

const hostFuncs = new Map();
const hostVars = new Map();

for (const f of jsxFiles) {
  const src = fs.readFileSync(path.join(root, "host", f), "utf8");
  const lines = src.split("\n");
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("//") && !trimmed.startsWith("*")) {
      for (const [label, re] of es3Checks) {
        if (re.test(line)) {
          errors.push(`ES3 violation [${label}] in host/${f}:${idx + 1}: ${trimmed.slice(0, 100)}`);
        }
      }
    }
    const fm = line.match(/^function\s+([a-zA-Z0-9_$]+)\s*\(/);
    if (fm) {
      if (hostFuncs.has(fm[1])) errors.push(`Duplicate host function ${fm[1]}: ${hostFuncs.get(fm[1])} and host/${f}:${idx + 1}`);
      hostFuncs.set(fm[1], `host/${f}:${idx + 1}`);
    }
    const vm = line.match(/^var\s+([a-zA-Z0-9_$]+)/);
    if (vm) {
      if (hostVars.has(vm[1])) errors.push(`Duplicate global host var ${vm[1]}: ${hostVars.get(vm[1])} and host/${f}:${idx + 1}`);
      hostVars.set(vm[1], `host/${f}:${idx + 1}`);
    }
  });
}

// 3. Client -> Host function integrity
const calledHost = new Set();
for (const f of jsFiles) {
  const src = fs.readFileSync(path.join(root, "client", f), "utf8");
  let m;
  const re1 = /evalHost(?:Bg)?\s*\(\s*["']([a-zA-Z0-9_$]+)["']/g;
  while ((m = re1.exec(src))) {
    const fn = m[1].startsWith("Artis_") ? m[1] : ("WB_" + m[1]);
    calledHost.add(fn);
    if (!hostFuncs.has(fn)) errors.push(`Missing host function ${fn} called via evalHost in client/${f}`);
  }
  const re2 = /evalScript\s*\(\s*["']([a-zA-Z0-9_$]+)\s*\(/g;
  while ((m = re2.exec(src))) {
    calledHost.add(m[1]);
    if (!hostFuncs.has(m[1])) errors.push(`Missing host function ${m[1]} called via evalScript in client/${f}`);
  }
}
let dm;
const actRe = /data-action="([^"]+)"/g;
while ((dm = actRe.exec(htmlAll))) {
  const fn = dm[1].startsWith("Artis_") ? dm[1] : ("WB_" + dm[1]);
  calledHost.add(fn);
  if (!hostFuncs.has(fn)) errors.push(`Missing host function ${fn} in data-action of client HTML`);
}
for (const [fn, loc] of hostFuncs) {
  if ((fn.startsWith("WB_") || fn.startsWith("Artis_")) && !calledHost.has(fn)) {
    warnings.push(`Unused public host function: ${fn} (${loc})`);
  }
}

// 4. DOM ID & Feature Toggle integrity (across all client/*.html windows)
const htmlIds = new Set();
for (const [hf, content] of htmlByFile) {
  const perFileIds = new Set();
  const idRe = /\bid="([^"]+)"/g;
  while ((dm = idRe.exec(content))) {
    if (perFileIds.has(dm[1])) errors.push(`Duplicate HTML id="#${dm[1]}" in client/${hf}`);
    perFileIds.add(dm[1]);
    htmlIds.add(dm[1]);
  }
}
for (const f of jsFiles) {
  const src = fs.readFileSync(path.join(root, "client", f), "utf8");
  let m;
  const geRe = /getElementById\s*\(\s*["']([^"']+)["']\s*\)/g;
  while ((m = geRe.exec(src))) {
    if (!htmlIds.has(m[1])) errors.push(`Missing DOM id="#${m[1]}" referenced in client/${f}`);
  }
}

const appSrc = fs.readFileSync(path.join(root, "client/app.js"), "utf8");
const featBlock = appSrc.match(/var ARTIS_FEATURES\s*=\s*\{([\s\S]*?)\};/);
const definedFeats = new Set();
if (featBlock) {
  let fm;
  const fkRe = /([a-zA-Z0-9_$]+)\s*:/g;
  while ((fm = fkRe.exec(featBlock[1]))) definedFeats.add(fm[1]);
}
const dfRe = /data-feature="([^"]+)"/g;
while ((dm = dfRe.exec(htmlAll))) {
  if (!definedFeats.has(dm[1])) errors.push(`Undeclared data-feature="${dm[1]}" in client HTML`);
}

// 5. Validate JSON & manifest
try {
  const presets = JSON.parse(fs.readFileSync(path.join(root, "client/forma-presets.json"), "utf8"));
  if (!Array.isArray(presets.sheets) || presets.sheets.length === 0) {
    errors.push("client/forma-presets.json missing sheets array");
  }
} catch (e) {
  errors.push("Invalid client/forma-presets.json: " + e.message);
}

const manifest = fs.readFileSync(path.join(root, "CSXS/manifest.xml"), "utf8");
if (!manifest.includes("./client/index.html") || !manifest.includes("./client/popup.html") || !manifest.includes("./host/index.jsx")) {
  errors.push("CSXS/manifest.xml missing MainPath (index.html / popup.html) or ScriptPath");
}

if (warnings.length) {
  console.log("WARNINGS:\n  - " + warnings.join("\n  - "));
}
if (errors.length) {
  console.error("STATIC AUDIT FAILED:\n  - " + errors.join("\n  - "));
  process.exit(1);
}

console.log(`PASS: ${jsFiles.length} client JS + ${jsxFiles.length} host JSX syntax & ES3 checks`);
console.log(`PASS: ${calledHost.size} host bindings, ${htmlIds.size} unique DOM IDs, ${definedFeats.size} feature toggles`);
console.log("\nALL STATIC AUDIT CHECKS PASSED.");
