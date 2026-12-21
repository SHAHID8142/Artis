#!/bin/bash
set -e

REPO_URL="https://github.com/SHAHID8142/Artis.git"
SCRIPT_DIR="$(cd "$(dirname "$0")" 2>/dev/null && pwd || echo "")"

if [ -n "$SCRIPT_DIR" ] && [ -d "$SCRIPT_DIR/.git" ]; then
  REPO_DIR="$SCRIPT_DIR"
elif [ -d "$PWD/.git" ] && git -C "$PWD" remote get-url origin 2>/dev/null | grep -qi "Artis"; then
  REPO_DIR="$PWD"
else
  REPO_DIR="$HOME/Artis"
fi

if [ -d "$REPO_DIR/.git" ]; then
  echo "Updating Artis in $REPO_DIR..."
  git -C "$REPO_DIR" pull --ff-only
else
  echo "Cloning Artis into $REPO_DIR..."
  git clone "$REPO_URL" "$REPO_DIR"
fi

cd "$REPO_DIR"
chmod +x install-mac.sh update.sh
./install-mac.sh
