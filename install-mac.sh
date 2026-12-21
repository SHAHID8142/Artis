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

# Install 9 native Artis Align scripts into all installed Illustrator Presets/*/Scripts folders
SCRIPTS_INSTALLED=0
if [ -d "$SOURCE_DIR/scripts/Artis Align" ]; then
  for ai_dir in /Applications/Adobe\ Illustrator*; do
    [ -d "$ai_dir" ] || continue
    for scripts_dir in "$ai_dir"/Presets/*/Scripts "$ai_dir"/Presets.localized/*/Scripts; do
      [ -d "$scripts_dir" ] || continue
      if [ -w "$scripts_dir" ]; then
        mkdir -p "$scripts_dir/Artis Align" && cp -f "$SOURCE_DIR/scripts/Artis Align/"*.jsx "$scripts_dir/Artis Align/" && SCRIPTS_INSTALLED=$((SCRIPTS_INSTALLED + 1))
      elif sudo -n true 2>/dev/null; then
        sudo mkdir -p "$scripts_dir/Artis Align" && sudo cp -f "$SOURCE_DIR/scripts/Artis Align/"*.jsx "$scripts_dir/Artis Align/" && SCRIPTS_INSTALLED=$((SCRIPTS_INSTALLED + 1)) || true
      fi
    done
  done
fi

# Copy Artis_Align.aia to Desktop and extension folder for easy loading in Window > Actions
if [ -f "$SOURCE_DIR/scripts/Artis_Align.aia" ]; then
  cp -f "$SOURCE_DIR/scripts/Artis_Align.aia" "$TARGET_DIR/Artis_Align.aia"
  if [ -d "$HOME/Desktop" ]; then
    cp -f "$SOURCE_DIR/scripts/Artis_Align.aia" "$HOME/Desktop/Artis_Align.aia"
  fi
fi

# Enable PlayerDebugMode across CSXS 5 through 12 for any Illustrator CC version
for v in 5 6 7 8 9 10 11 12; do
  defaults write "com.adobe.CSXS.$v" PlayerDebugMode 1
done

echo "Installed Artis to: $TARGET_DIR"
if [ "$SCRIPTS_INSTALLED" -eq 0 ]; then
  echo "Note: No Illustrator Presets/*/Scripts folder found automatically; copy 'scripts/Artis Align' manually if needed."
fi
echo "Action Set copied to: $HOME/Desktop/Artis_Align.aia (load once via Window > Actions > Load Actions)."
echo "Restart Adobe Illustrator and open Window > Extensions > Artis."
