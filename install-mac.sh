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

# Compile native non-activating Illustrator Toast HUD on macOS (zero permissions needed)
if command -v swiftc >/dev/null 2>&1 && [ -f "$TARGET_DIR/client/toast/artis-toast-mac.swift" ]; then
  if swiftc -O "$TARGET_DIR/client/toast/artis-toast-mac.swift" -o "$TARGET_DIR/client/toast/artis-toast-mac" 2>/dev/null; then
    chmod +x "$TARGET_DIR/client/toast/artis-toast-mac"
    echo "Compiled native macOS Illustrator Toast HUD."
  fi
fi

# Enable PlayerDebugMode across CSXS 5 through 15 for any Illustrator CC version
for v in 5 6 7 8 9 10 11 12 13 14 15; do
  defaults write "com.adobe.CSXS.$v" PlayerDebugMode 1
done

echo "Installed Artis to: $TARGET_DIR"
echo "Restart Adobe Illustrator and open Window > Extensions > Artis."
