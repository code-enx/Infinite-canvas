#!/usr/bin/env bash
# Adds "Infinite Canvas" to your application menu (GNOME/KDE/XFCE/Cinnamon…) without packaging.
# It simply points a .desktop entry at ./run.sh, so updating the folder updates the app.
#   ./install-launcher.sh          install for the current user
#   ./install-launcher.sh --remove uninstall
set -euo pipefail
ROOT="$(dirname "$(readlink -f "$0")")"
APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICONS="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor"
ENTRY="$APPS/infinite-canvas.desktop"

if [ "${1:-}" = "--remove" ]; then
  rm -f "$ENTRY"
  for s in 16 32 48 64 128 256 512; do rm -f "$ICONS/${s}x${s}/apps/infinite-canvas.png"; done
  command -v update-desktop-database >/dev/null && update-desktop-database "$APPS" || true
  echo "Removed launcher."; exit 0
fi

chmod +x "$ROOT/run.sh"
mkdir -p "$APPS"
for s in 16 32 48 64 128 256 512; do
  mkdir -p "$ICONS/${s}x${s}/apps"
  cp "$ROOT/desktop/icons/${s}x${s}.png" "$ICONS/${s}x${s}/apps/infinite-canvas.png"
done
cat > "$ENTRY" <<DESKTOP
[Desktop Entry]
Type=Application
Version=1.0
Name=Infinite Canvas
Comment=Infinite whiteboard for stories, drawings and plans
Exec=$ROOT/run.sh
Icon=infinite-canvas
Terminal=false
Categories=Office;Graphics;
MimeType=application/x-infinite-canvas;
StartupWMClass=infinite-canvas
Keywords=whiteboard;canvas;notes;drawing;writing;
DESKTOP
chmod +x "$ENTRY"
command -v update-desktop-database >/dev/null && update-desktop-database "$APPS" || true
command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -q "$ICONS" 2>/dev/null || true
echo "Installed: $ENTRY"
echo "Infinite Canvas should now appear in your application menu (log out/in if it doesn't show up immediately)."
