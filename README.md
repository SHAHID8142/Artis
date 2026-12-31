# Artis — Adobe Illustrator Production & Prepress Suite (v2.1.0)

A compact, dockable CEP toolbar extension for **Adobe Illustrator** (CC 2014 / 18.0 through CC 2026+, **macOS & Windows**) built for daily design, print shops, packaging, book imposition, typesetting, and color prepress workflows.

## Highlights

- **Clutter-Free Single Toolbar + Smart Floating Studio Popup:** Daily quick actions stay in one sleek, responsive wrapping toolbar (`com.shahid.artis.panel`), while rich studios (**Tabs**, **Corners**, **Prep**, **Print**, **Marks / Registrations**, **Forma**, and **Color**) open on demand in a shared **modeless floating CEP window** (`com.shahid.artis.popup`) outside the toolbar — auto-sizing per tool, keeping canvas selection live while open, and toggling cleanly on click.
- **Automated Text Tab Stops Manager (`Tabs`):** Replaces manual `Type → Tabs` ruler dragging with an interactive live SVG ruler, `Even to Right` / `Equal Columns` / `Fixed Step` generators, automatic `\t` count detection, per-stop `Left / Center / Right / Decimal` alignment, native tab leaders (`.`, `. `, `-`, `_`, custom), batch `± Shift`, `Fit W`, non-destructive `Clear on Text`, and 6 built-in typesetting presets.
- **Responsive Wrapping, Section Micro-Labels & Drag-and-Drop:** Tool groups wrap naturally at any width (`220px`–`2400px`), display consistent minimal uppercase labels, and support drag-and-drop reordering (persisted in `localStorage`).
- **Keyboard Focus Passthrough (macOS & Windows):** Dynamic Windows `registerKeyEventsInterest` + safe host focus return ensures native Illustrator shortcuts (`Tab`, `V`, `A`, `P`, `Ctrl/Cmd+Z`) stay native while `<input>` typing, click-and-hold `▲`/`▼` numeric steppers, and `ArrowUp`/`ArrowDown` work smoothly.
- **Header Toast Bar + Warning Badges & Viewport-Safe Dropdowns:** Status toasts stay in the top bar with clickable **`Open`** folder buttons and non-destructive **`⚠ N`** warning badges, and custom dropdowns auto-flip or switch to a multi-column grid in short panels.
- **Color-Managed Photoshop BridgeTalk + Instant Node.js Binary Header Pre-Scan:** Reads PSD/JPEG/TIFF/PNG/PDF headers in `< 0.5 ms/file` so already-CMYK files skip Photoshop completely.

---

## Features

### Main Toolbar (Daily Essentials, Images, Export, Grid, Type & Studio Launchers)
- **Canvas & Select:** Find & Replace, Fit artboard to artwork, **Fit artwork to artboard (keep ratio, clipping-mask safe)**, Expand appearance, Select same fill / stroke / fill & stroke.
- **Guides & FX:** Center on artboard, Remove all guides, Toggle page tiling, Apply drop shadow, Offset path.
- **Images (Linked Asset Workflows):**
  - **RGB → CMYK Linked Assets:** Color-managed Photoshop conversion matching Illustrator's active CMYK ICC profile (**Relative Colorimetric + Black Point Compensation + Dither**, embedded ICC, lossless LZW/ZIP TIFF, layered `.psd` stays `_CMYK.psd`). Keeps all outputs **linked** in `CMYK Assets/` and preserves untouched raw RGB originals in `RGB Assets/` (prompts for folder if unsaved).
  - **Collect Links (`<filename>_Links/`):** Opens a **native Illustrator ScriptUI dialog** showing exact binary-header counts (`links`, `RGB`, `CMYK`, `embedded`, `missing`, `multi-page PDF`) with smart toggles for RGB→CMYK + `RGB Assets/` backup, unembedding, smart nearby missing-link recovery, temporary unlock/unhide of locked/hidden layers, optional auto-save, and `Links_Report.txt` (including **Live Fonts Used** and unused/orphan file detection).
- **Export:** Batch export all or active artboards to **PNG** (24-bit transparent), **SVG**, **PDF**, or **JPG** with prefix and `1x`–`12x` scale dropdown.
- **Size & Grid:** Match width/height (clipping-mask aware + Constrain Proportions lock), Reset toolbar order, Distribute H/V by gap, Swap positions, Grid duplicate (`Rows × Cols`), Add artboard margin guides.
- **Case & Text:** `UPPERCASE`, `lowercase`, `Title Case`, `Sentence case`, Split text by line, Merge text frames, Select same font, Remove empty text frames, plus the **Tabs** studio launcher.
- **Studio Launchers:** One-click floating popup launchers for **Corners**, **Prep**, **Print**, **Marks**, **Forma**, and **Color**.

### Floating Studio Popups (`com.shahid.artis.popup`)

#### 1. Tabs (Automated Text Tab Stops Manager)
- **Smart Inspection:** Automatically reads frame/column width, document units (`mm / in / cm / pt / px`), existing tab stops, and max `\t` count per line from selected Area Text, Point Text, Path Text, grouped frames, or active `TextRange` paragraphs (`Match N Tabs` 1-click button).
- **Auto-Generation & Presets:** Generate stops via `Even to Right`, `Equal Columns`, or `Fixed Step` with `Start` / `End Inset` margins, alignment patterns (`All Same`, `Last → Right`, `Mid C, Last R`, `Alt L / R`), leader patterns (`.`, `. `, `-`, `_`, custom on Last or All stops), plus 6 instant presets (*Price List*, *TOC Dots*, *3-Col C+R*, *4-Col Grid*, *Invoice*, *2-Col Split*).
- **Interactive Ruler & Per-Stop Table:** Live clickable SVG ruler + editable per-stop rows (`Position`, `L/C/R/D` segmented toggles, `Decimal char`, `Leader`, `−/+ Shift`, `Fit W`, `Sort`, `Replace` or `Merge`, and non-destructive `Clear on Text` that preserves fonts and styling).

#### 2. Corners (Minimal Icon-First Rounded Corners Control)
- **5 Geometric Styles:** `Round` (exact circular cubic Bézier), `Squircle` (iOS/Figma continuous smoothing with `Sm%`), `Inverted` (concave scoop), `Chamfer` (bevel), and `Notch` (inward step).
- **Flexible Control:** Linked master radius or individual `TL / TR / BL / BR` radii + 6 corner-mask icons (`Top`, `Bottom`, `Left`, `Right`, `Diag ↘`, `Diag ↙`), live unit auto-conversion (`mm`, `pt`, `px`, `in`, `cm`, `%`), 1-click **Pill (100%)**, `Enter` to apply, **Sample** eyedropper, and collapsible Target/Method/Mode/Angle filters.
- **Unify Already-Rounded Shapes:** Automatically reconstructs sharp base geometry (via stored re-editable metadata or edge/tangent intersection) so mixed rectangles with different existing radii/styles unify cleanly in one click while keeping selection intact.

#### 3. Prep
- **Cleanup:** Outline all text, Clean stray points & empty groups, Quick pre-flight check, Toggle Scale Strokes & Effects.
- **Artboards & Layers:** Create artboard from selection, Batch rename artboards, Delete empty layers, Sort layers A–Z, Group selection.

#### 4. Print (Modular Prepress Suite)
- **Profile:** *Offset / Digital Sheet*, *Stickers & Packaging*, *Large Format / Banner*, *DTF / Sublimation* presets auto-filling Bleed, Min PPI, and TAC %.
- **Client Proof:** Draws dimension lines/arrows (`mm`, `cm`, `in`, `ft`) + job info bar (including bleed) on `ARTIS_PROOF`, exports JPG/PNG to `/Proofs`, and auto-cleans.
- **Preflight + Auto-Fixer:** Single-pass scan (recursing sublayers, safe on broken links, skipping vector PPI) with per-issue **Select** (centers viewport on issue) and **Fix** / **Fix All**.
- **Safe Print Copy:** Non-destructive `_PRINT.pdf` (**PDF/X-4** / **PDF/X-1a** with profile bleed) or `_PRINT.ai` preserving sublayers & locked artwork, with Outline/Expand/Clean/Trim toggles.
- **Ink Audit:** Max TAC % & `K=0%` verification.

#### 5. Marks / Registrations (Press & Finishing Marks)
- **Shop Press Standard:** L-Bracket corner cuts (`┘ └ ┐ ┌`), manual `Cut X × Y` grid + `Cut Gap`, 4-corner rounded `[C][M][Y][K]` + Spot (`S1`, `S2`...) badges, `———— G ▼ P ————` gripper mark, Center `+`, dotted/dashed creasing marks (`1/2 V`, `1/2 H`, `Tri V`, `From Sel`), Bullseyes, Color Bars, Press Details slug, live SVG blueprint preview, 6 shop presets, and live unit switching (`mm`/`in`/`pt`/`cm`).
- **Auto Plates + Spot CMYK Breakdown:** Detects active process plates (including locked layers, sublayers, and rasters) so unused plates (e.g., `K=0%` in 3-color CMY jobs) are omitted, while Spot/Pantone inks get dedicated badges and `C M Y K` values in the press details slug.

#### 6. Forma (Signature Imposition)
- **Programmatic Fold-Simulation Engine:** `4p`, `8p`, `16p`, `32p`, and Custom `Rows × Cols` across LTR & RTL, Perfect Bound (with spine grind), Saddle Stitch (with creep compensation), Cut & Stack, Sheetwise, Work & Turn, Work & Tumble, and Smart Mixed Remainders.
- **Dual Input & Proofing:** Multi-artboard `.ai` (with sublayers) or external multi-page PDF (`TrimBox → CropBox → MediaBox`, `/Rotate`, 2-up spread splitting), interactive click-to-edit Front/Back/X-Ray SVG preview, zero-dependency **Folding Dummy PDF**, 2D `16,000 pt` artboard grid auto-batching, chunked progress + working **Cancel**, and JSON **Export/Import** for custom team presets.

#### 7. Color
- **CMYK Channels & 3-Color CMY:** `K→CMY (Preserve Black)` redistribution or `Strip / Zero` across vectors, text, gradients, spots, and Photoshop LZW/ZIP TIFFs (preserving alpha transparency, effective PPI, and exact matrix/rotation).
- **Color Limiter:** `Scan` colors & Spots, `Top N`, `Apply` (`Black→CMY100`, `Expand`, `Trace`), `Images→PS` (`Dither`), `Spot→CMYK`, Grayscale, and safe unused-swatch cleanup.

---

## Installation

### One-Command Install / Update (Recommended)

**macOS:**
```bash
bash <(curl -fsSL https://raw.githubusercontent.com/SHAHID8142/Artis/main/update.sh)
```

**Windows (PowerShell):**
```powershell
irm https://raw.githubusercontent.com/SHAHID8142/Artis/main/update.ps1 | iex
```

### Manual Install
- **macOS:** `chmod +x install-mac.sh && ./install-mac.sh`
- **Windows:** `powershell -ExecutionPolicy Bypass -File .\install-windows.ps1`

> Both installers enable `PlayerDebugMode` across `CSXS.5` through `CSXS.15`. Restart Adobe Illustrator and open **Window > Extensions > Artis** (or **Window > Extensions (legacy) > Artis**).

## Testing & QA

Run all automated tests (Forma math invariants, binary image/PDF header inspector, Tab Stops math engine, and static ES3 + dual-window wiring audit):

```bash
node tests/forma-math.test.js && node tests/image-inspector.test.js && node tests/tabs-math.test.js && node tests/static-audit.test.js
```

## Structure

- `CSXS/manifest.xml` — Cross-version CEP manifest (`com.shahid.artis.panel` toolbar + `com.shahid.artis.popup` modeless floating studio, `ILST [18.0,99.0]`, CSXS 5.0+, v2.1.0)
- `client/` — Modular UI (`index.html`, `popup.html`, `styles.css`, `app.js`, `CSInterface.js`, `tabs-math.js`, `tabs-tools.js`, `image-inspector.js`, `cmyk-assets.js`, `collect-links.js`, `corners-tools.js`, `print-tools.js`, `registrations-tools.js`, `forma-math.js`, `forma-preview.js`, `forma-tools.js`, `forma-presets.json`)
- `host/` — Strict ES3 ExtendScript engine (`index.jsx`, `tabs-tools.jsx`, `print-tools.jsx`, `registrations-tools.jsx`, `forma-tools.jsx`, `corners-tools.jsx`, `cmyk-assets.jsx`, `collect-links.jsx`)
- `tests/` — Automated Node.js test suites (`forma-math.test.js`, `image-inspector.test.js`, `tabs-math.test.js`, `static-audit.test.js`)
- `update.sh` / `update.ps1` & `install-mac.sh` / `install-windows.ps1` — Cross-platform updaters and installers
