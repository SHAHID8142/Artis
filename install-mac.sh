#!/bin/bash
set -e

SOURCE_DIR="$(cd "$(dirname "$0")" && pwd)"
CEP_ROOT="$HOME/Library/Application Support/Adobe/CEP/extensions"
TARGET_DIR="$CEP_ROOT/Artis"

mkdir -p "$CEP_ROOT"
rm -rf "$TARGET_DIR"
mkdir -p "$TARGET_DIR"

cp -R "$SOURCE_DIR/CSXS" "$TARGET_DIR/"
cp -R "$SOURCE_DIR/client" "$TARGET_DIR/"
cp -R "$SOURCE_DIR/host" "$TARGET_DIR/"
if [ -f "$SOURCE_DIR/.debug" ]; then
  cp "$SOURCE_DIR/.debug" "$TARGET_DIR/"
fi

# Compile native non-activating Illustrator Toast HUD as a true LSUIElement .app bundle
# (macOS WindowServer only honors LSUIElement=true on spawn when inside an .app bundle,
# preventing Illustrator's hidesOnDeactivate from ever hiding tools or panels!)
if command -v swiftc >/dev/null 2>&1 && [ -f "$TARGET_DIR/client/toast/artis-toast-mac.swift" ]; then
  TOAST_APP="$TARGET_DIR/client/toast/ArtisToastHUD.app"
  mkdir -p "$TOAST_APP/Contents/MacOS"
  if [ -f "$TARGET_DIR/client/toast/Info.plist" ]; then
    cp "$TARGET_DIR/client/toast/Info.plist" "$TOAST_APP/Contents/Info.plist"
  fi
  if swiftc -O "$TARGET_DIR/client/toast/artis-toast-mac.swift" -o "$TOAST_APP/Contents/MacOS/artis-toast-mac"; then
    chmod +x "$TOAST_APP/Contents/MacOS/artis-toast-mac"
    echo "Compiled native macOS Illustrator Toast HUD (ArtisToastHUD.app)."
  fi
fi

# Enable PlayerDebugMode across CSXS 5 through 15 for any Illustrator CC version
for v in 5 6 7 8 9 10 11 12 13 14 15; do
  defaults write "com.adobe.CSXS.$v" PlayerDebugMode 1
done

echo "Installed Artis to: $TARGET_DIR"
echo "Restart Adobe Illustrator and open Window > Extensions > Artis."
