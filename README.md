# Artis — Adobe Illustrator Extension

A compact, dockable CEP panel for **Adobe Illustrator** (CC 2014 through CC 2026+, **Windows & macOS**) built to speed up repetitive daily tasks.

## Features

- **Quick:** Fit artboard to artwork, Ungroup all, Outline text, Expand selection, Select same fill, plus cleanup tools (Remove empty text, Unlock & show all, Delete hidden items).
- **Align:** Center on artboard (both/H/V), Match width/height to topmost selected object, Distribute spacing X/Y by exact `pt` gap.
- **Layers:** Create artboard from selection, Batch rename artboards with prefix, Delete empty layers, Sort layers A–Z, Group selection.
- **Color:** Create swatches from selection, Swap fill & stroke, Convert selection to grayscale, Delete unused swatches.
- **Export:** Batch export all or active artboards to PNG (24-bit transparent), SVG, PDF, or JPEG with custom prefix and scale %.

## Installation

### Windows
1. Right-click `install-windows.ps1` and choose **Run with PowerShell** (or run `powershell -ExecutionPolicy Bypass -File .\install-windows.ps1`).
2. Restart Adobe Illustrator.
3. Open **Window > Extensions > Artis** (or **Window > Extensions (legacy) > Artis** in newer CC versions).

### macOS
1. Open Terminal in this folder and run:
   ```bash
   chmod +x install-mac.sh && ./install-mac.sh
   ```
2. Restart Adobe Illustrator.
3. Open **Window > Extensions > Artis**.

## Structure

- `CSXS/manifest.xml` — Cross-version CEP manifest (`ILST [18.0,99.0]`)
- `client/` — Panel UI (`index.html`, `styles.css`, `app.js`, `CSInterface.js`)
- `host/index.jsx` — ES3-compatible ExtendScript automation engine
