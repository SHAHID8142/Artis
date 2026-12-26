# Artis — Adobe Illustrator Extension

A compact, dockable CEP toolbar panel for **Adobe Illustrator** (CC 2014 / 18.0 through CC 2026+, **Windows & macOS**) built to speed up repetitive daily production, layout, typography, prepress, and color workflows.

## Highlights

- **Responsive Wrapping & Drag-and-Drop:** Tool groups wrap cleanly into available rows at any panel width (`220px`–`2400px`) and can be dragged to reorder across **Quick**, **Prep**, **Print**, and **Color** (persisted in `localStorage`).
- **Header Toast Bar & Viewport-Aware Dropdowns:** Status toasts live in the top tab strip (never covering tools) with one-click **Open** folder reveal after exports, and custom dropdowns auto-flip or switch to a multi-column grid in short panels.
- **9-Point Artboard Align Grid:** Click the `1`–`9` Artboard Align grid in **Quick** to snap selected objects to any artboard anchor without background keyboard hooks.
- **Photoshop BridgeTalk Integration:** Send placed/raster images to Adobe Photoshop for high-res LZW TIFF CMYK channel processing or indexed/adaptive color reduction.

## Features

### Quick (Daily, Align & Type)
- **Document & Selection:** Find & Replace, Fit artboard to artwork, **Fit artwork to artboard (keep ratio)**, Expand appearance, Select same fill / stroke / fill & stroke.
- **Layout & Effects:** Center on artboard, Remove all guides, Toggle page tiling, Apply drop shadow, Offset path.
- **Batch Export:** Export all or active artboards to **PNG** (24-bit transparent), **SVG**, **PDF**, or **JPG** with prefix and `1x`–`12x` scale dropdown.
- **Align & Grid:** Clickable `1`–`9` Artboard Align grid, Reset Quick order, Match width/height (with Constrain Proportions lock), Distribute H/V by gap, Swap positions, Grid duplicate (`Rows × Cols`), Add margin guides.
- **Type:** `UPPERCASE`, `lowercase`, `Title Case`, `Sentence case`, Split text by line, Merge text frames, Select same font, Remove empty text frames.

### Prep
- **Prepress & Cleanup:** Outline all text, Clean stray points & empty groups, Pre-flight check, Toggle Scale Strokes & Effects.
- **Artboards & Layers:** Create artboard from selection, Batch rename artboards, Delete empty layers, Sort layers A–Z, Group selection.

### Print (Modular Prepress Suite)
- **Print Job Profile Switcher:** Presets (*Offset / Digital Sheet*, *Stickers & Packaging*, *Large Format / Banner*, *DTF / Sublimation*) auto-filling Bleed, Min PPI, and TAC % with manual overrides.
- **Client Proof & Dimension Generator:** Draws dimension lines/arrows (`mm`, `cm`, `in`, `ft`) and job info bar on `ARTIS_PROOF`, exports JPG/PNG to `/Proofs`, and auto-cleans the temporary layer.
- **Prepress Preflight + Auto-Fixer:** Single-pass scan for RGB doc mode, RGB/Spot colors, low-PPI images, broken links, live text, hairline strokes, and small dark text without overprint, with per-issue **Select** and **Fix** / **Fix All**.
- **Safe Print-Copy Export:** Exports `<name>_PRINT.pdf` (**PDF/X-4** / **PDF/X-1a**) or `_PRINT.ai` from a non-destructive duplicate without modifying the editable master.
- **Print:** Job Profile Switcher, Client Proof & Dimension Generator, Prepress Preflight + Auto-Fixer, Safe Print-Copy Export, and TAC/K=0% Audit.
- **Registrations:** Dedicated tab with live-convertible units (`mm`/`in`/`pt`/`cm`), Target Scope (`Auto`, `Active AB`, `All ABs`, `Selection`, `Each Selected`, `Both`), Cut & Bleed marks, interactive Crease Manager (`1/2 V`, `1/2 H`, `Tri V`, custom offset/`%`), 4-side/8-point Registration targets, Color Bars, Job Slug, and `Show/Hide` / `Clear`.

### Color
- **3-Color CMY & Channel Removal:** `3-Color CMY` preset + `K→CMY (Preserve Black)` mode (redistributes K into C/M/Y across vectors, text, gradients, spots, and high-res Photoshop LZW TIFFs) or `Strip / Zero` mode, with CMY mix %, Scope (`Auto`, `Selection`, `Full Doc`), and target filters (`Vec`, `Text`, `Grad`, `Link`, `Emb`).
- **Color Limiter:** `Scan` colors & Spot/Pantone swatches, `Top N`, `Apply` (`Black→CMY100`, `Expand`, `Trace`), `Images→PS` (`Dither`, 1-color + White, 0-chip Local Adaptive N), `Spot→CMYK`, Grayscale, and Delete unused swatches.

## Installation

### One-Command Install / Update (Recommended)
Run this single command to clone (or pull updates if already installed) and install Artis:

**macOS:**
```bash
bash <(curl -fsSL https://raw.githubusercontent.com/SHAHID8142/Artis/main/update.sh)
```
*(Or from inside the cloned repo: `./update.sh`)*

**Windows (PowerShell):**
```powershell
irm https://raw.githubusercontent.com/SHAHID8142/Artis/main/update.ps1 | iex
```
*(Or from inside the repo: `.\update.ps1`)*

### Manual Install

#### Windows
1. Right-click `install-windows.ps1` and choose **Run with PowerShell**, or run:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\install-windows.ps1
   ```
2. Restart Adobe Illustrator and open **Window > Extensions > Artis** (or **Window > Extensions (legacy) > Artis**).

#### macOS
1. Open Terminal in this folder and run:
   ```bash
   chmod +x install-mac.sh && ./install-mac.sh
   ```
2. Restart Adobe Illustrator and open **Window > Extensions > Artis**.

> Both install scripts enable `PlayerDebugMode` for `CSXS.5` through `CSXS.12`.

## Structure

- `CSXS/manifest.xml` — Cross-version CEP manifest (`ILST [18.0,99.0]`, CSXS 5.0+, `--enable-nodejs`)
- `client/` — Panel UI (`index.html`, `styles.css`, `app.js`, `print-tools.js`, `forma-math.js`, `forma-preview.js`, `forma-tools.js`, `forma-presets.json`, `CSInterface.js`)
- `host/` — ES3 ExtendScript engine (`index.jsx` + modular `print-tools.jsx`)
- `update.sh` / `update.ps1` — One-command pull + install/update scripts
- `install-mac.sh` / `install-windows.ps1` — Platform installers
