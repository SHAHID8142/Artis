# Artis — Adobe Illustrator Extension

A compact, dockable CEP toolbar panel for **Adobe Illustrator** (CC 2014 / 18.0 through CC 2026+, **Windows & macOS**) built to speed up repetitive daily production, layout, typography, prepress, and color workflows.

## Highlights

- **Native-style strip UI:** Compact tab bar (`Quick`, `Align`, `Type`, `Prep`, `Color`) with quiet icon buttons, instant tooltips, toast notifications, and **Auto / Dark / Light** theme syncing with Illustrator.
- **Zero shortcut capture:** Non-text controls release focus immediately so Illustrator's native shortcuts (including `Tab`) keep working uninterrupted.
- **Photoshop BridgeTalk integration:** Send placed/raster images to Adobe Photoshop for indexed/adaptive color reduction and CMYK channel processing directly from the panel.

## Features

### Quick
- **Document & Selection:** Find & Replace, Fit artboard to artwork, Expand appearance, Select same fill, Select same stroke, Select same fill & stroke.
- **Layout & Effects:** Center on artboard, Remove all guides, Toggle page tiling, Apply drop shadow, Offset path.
- **Batch Export:** Export all artboards or the active artboard only to **PNG** (24-bit transparent), **SVG**, **PDF**, or **JPG** with a custom filename prefix and scale percentage.

### Align
- **Artboard Anchor Grid (1–9):** Snap selection to any of the 9 artboard anchor positions (Bottom-Left through Top-Right), plus Center Horizontal and Center Vertical.
- **Size Matching:** Match width or height to the topmost selected object, with a **Constrain Proportions** lock toggle.
- **Spacing & Grid:** Distribute horizontally or vertically by exact gap, Swap positions of two objects, Grid duplicate (`Rows × Cols` with gap), and Add artboard margin guides.

### Type
- **Change Case:** `UPPERCASE`, `lowercase`, `Title Case`, and `Sentence case`.
- **Text Utilities:** Split text by line, Merge text frames, Select same font, and Remove empty text frames.

### Prep
- **Prepress & Cleanup:** Outline all text, Clean stray points & empty groups, Pre-flight check, and Toggle Scale Strokes & Effects.
- **Artboards & Layers:** Create artboard from selection, Batch rename all artboards with a custom prefix, Delete empty layers, Sort layers A–Z, and Group selection.

### Color
- **CMYK Channel Removal (`Apply CMYK`):** Toggle C, M, Y, and K channels to losslessly strip unchecked channels across vectors, gradients, text, and CMYK raster images.
- **Color Limiter:**
  - `Scan` document or selection colors (including Spot/Pantone swatches) and auto-select `Top N` colors.
  - `Apply` to remap vector & text colors to the kept palette, with options for `Black→CMY100`, `Expand` live effects, and `Trace` raster images.
  - `Images→PS` to convert raster/placed images in Adobe Photoshop (supports optional `Dither`, 1-color + White, and 0-chip Local Adaptive N reduction).
- **Swatches & Conversion:** `Spot→CMYK` (convert spot colors to process), Convert selection to grayscale, and Delete unused swatches.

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
*(Or from inside the cloned repo: `.\update.ps1`)*

### Manual Install

#### Windows
1. Right-click `install-windows.ps1` and choose **Run with PowerShell**, or run:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\install-windows.ps1
   ```
2. Restart Adobe Illustrator.
3. Open **Window > Extensions > Artis** (or **Window > Extensions (legacy) > Artis** in newer CC versions).

### macOS
1. Open Terminal in this folder and run:
   ```bash
   chmod +x install-mac.sh && ./install-mac.sh
   ```
2. Restart Adobe Illustrator.
3. Open **Window > Extensions > Artis** (or **Window > Extensions (legacy) > Artis**).

> Both install scripts automatically enable `PlayerDebugMode` for `CSXS.5` through `CSXS.12` so the unsigned panel loads across Illustrator CC versions.

## Structure

- `CSXS/manifest.xml` — Cross-version CEP manifest (`ILST [18.0,99.0]`, CSXS 5.0+)
- `client/` — Panel UI (`index.html`, `styles.css`, `app.js`, `CSInterface.js`, `assets/artis-logo.png`)
- `host/index.jsx` — ES3-compatible ExtendScript automation engine with unified JSON responses and Photoshop BridgeTalk support
- `.debug` — CEP remote debugging configuration (port `8088`)
- `install-mac.sh` / `install-windows.ps1` — Installer scripts for macOS and Windows
