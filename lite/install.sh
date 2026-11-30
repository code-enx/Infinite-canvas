#!/usr/bin/env bash
# Adds "Infinite Canvas (Lite)" to your application menu. ./install.sh --remove to undo.
set -euo pipefail
HERE="$(dirname "$(readlink -f "$0")")"
APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICONS="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor"
ENTRY="$APPS/infinite-canvas-lite.desktop"
if [ "${1:-}" = "--remove" ]; then
  rm -f "$ENTRY"; for s in 16 32 48 64 128 256 512; do rm -f "$ICONS/${s}x${s}/apps/infinite-canvas.png"; done
  echo "Removed."; exit 0
fi
chmod +x "$HERE/infinite-canvas"
mkdir -p "$APPS"
for s in 16 32 48 64 128 256 512; do mkdir -p "$ICONS/${s}x${s}/apps"; cp "$HERE/icons/${s}x${s}.png" "$ICONS/${s}x${s}/apps/infinite-canvas.png"; done
cat > "$ENTRY" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Infinite Canvas
Comment=Infinite whiteboard for stories, drawings and plans (Lite)
Exec=$HERE/infinite-canvas
Icon=infinite-canvas
Terminal=false
Categories=Office;Graphics;
StartupWMClass=infinite-canvas
Keywords=whiteboard;canvas;notes;drawing;writing;
DESKTOP
chmod +x "$ENTRY"
command -v update-desktop-database >/dev/null && update-desktop-database "$APPS" || true
echo "Installed $ENTRY"
