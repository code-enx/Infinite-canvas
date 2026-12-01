#!/usr/bin/env bash
# Builds the portable desktop app (Electron, no FUSE / no Node.js needed on the target machine):
#   release/InfiniteCanvas-<version>-linux-x64.tar.gz
# Extract anywhere and run ./InfiniteCanvas/infinite-canvas, or ./InfiniteCanvas/install.sh for a menu entry.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
VERSION=$(node -p "require('./desktop/package.json').version")
[ -d desktop/node_modules ] || (cd desktop && npm install --no-audit --no-fund)
(cd app && npm run build --silent)
(cd desktop && npx electron-builder --linux dir >/dev/null)
OUT="release/InfiniteCanvas"
rm -rf "$OUT" && mkdir -p release
cp -r desktop/release/linux-unpacked "$OUT"
# Retain Chromium's English variants and Tamil locale resources while removing unrelated packs
# to keep the portable download lean. The app's own UI strings are currently English.
if [ -d "$OUT/locales" ]; then
  find "$OUT/locales" -maxdepth 1 -type f ! -name 'en-US.pak' ! -name 'en-GB.pak' ! -name 'ta.pak' -delete
fi
cp -r desktop/icons "$OUT/icons"
cat > "$OUT/install.sh" <<'INSTALL'
#!/usr/bin/env bash
# Adds "Infinite Canvas" to your application menu (points at this folder; move the folder → re-run).
#   ./install.sh            install for the current user
#   ./install.sh --remove   uninstall the menu entry (the folder stays)
set -euo pipefail
HERE="$(dirname "$(readlink -f "$0")")"
APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICONS="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor"
MIME="${XDG_DATA_HOME:-$HOME/.local/share}/mime"
ENTRY="$APPS/infinite-canvas.desktop"
if [ "${1:-}" = "--remove" ]; then
  rm -f "$ENTRY" "$MIME/packages/infinite-canvas.xml"
  for s in 16 32 48 64 128 256 512; do rm -f "$ICONS/${s}x${s}/apps/infinite-canvas.png"; done
  command -v update-desktop-database >/dev/null && update-desktop-database "$APPS" 2>/dev/null || true
  command -v update-mime-database >/dev/null && update-mime-database "$MIME" 2>/dev/null || true
  echo "Removed menu entry."; exit 0
fi
chmod +x "$HERE/infinite-canvas" "$HERE/start"
mkdir -p "$APPS" "$MIME/packages"
for s in 16 32 48 64 128 256 512; do mkdir -p "$ICONS/${s}x${s}/apps"; cp "$HERE/icons/${s}x${s}.png" "$ICONS/${s}x${s}/apps/infinite-canvas.png"; done
cat > "$ENTRY" <<DESKTOP
[Desktop Entry]
Type=Application
Version=1.0
Name=Infinite Canvas
Comment=Infinite whiteboard for stories, drawings and plans
Exec="$HERE/start" %U
Icon=infinite-canvas
Terminal=false
Categories=Office;Graphics;
MimeType=application/x-infinite-canvas;
StartupWMClass=infinite-canvas
Keywords=whiteboard;canvas;notes;drawing;writing;
DESKTOP
chmod +x "$ENTRY"
cat > "$MIME/packages/infinite-canvas.xml" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
  <mime-type type="application/x-infinite-canvas"><comment>Infinite Canvas project</comment><glob pattern="*.icanvas.json"/></mime-type>
</mime-info>
XML
command -v update-desktop-database >/dev/null && update-desktop-database "$APPS" 2>/dev/null || true
command -v update-mime-database >/dev/null && update-mime-database "$MIME" 2>/dev/null || true
command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -q "$ICONS" 2>/dev/null || true
echo "Installed: $ENTRY"
echo "Infinite Canvas is now in your application menu (log out/in if it does not appear right away)."
INSTALL
cat > "$OUT/start" <<'START'
#!/usr/bin/env bash
# Starts Infinite Canvas. Adds --no-sandbox only when the kernel/AppArmor forbids Chromium's
# unprivileged sandbox for apps outside system packages (Ubuntu 24.04+, some hardened kernels)
# and chrome-sandbox is not setuid root. Everything else is passed through.
HERE="$(dirname "$(readlink -f "$0")")"
ARGS=()
if [ "$(stat -c '%u:%a' "$HERE/chrome-sandbox" 2>/dev/null)" != "0:4755" ]; then
  if [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null)" = "1" ] \
     || [ "$(cat /proc/sys/kernel/unprivileged_userns_clone 2>/dev/null)" = "0" ] \
     || [ "$(cat /proc/sys/user/max_user_namespaces 2>/dev/null)" = "0" ]; then
    ARGS+=(--no-sandbox)
  fi
fi
exec "$HERE/infinite-canvas" "${ARGS[@]}" "$@"
START
chmod +x "$OUT/start" "$OUT/install.sh" "$OUT/infinite-canvas"
cat > "$OUT/README.txt" <<'TXT'
Infinite Canvas — portable desktop app (Linux x86-64)

  ./start               start the app
  ./install.sh          add it to your application menu (./install.sh --remove to undo)

No installation, no FUSE, no Node.js. Needs the usual desktop libraries every Chromium-based app
needs (gtk3, nss, alsa, libxss) — present on any normal desktop install. If the window does not
appear, run ./infinite-canvas from a terminal to see the reason; "--disable-gpu" helps on broken
GPU drivers. Your projects are wherever you save them; autosave/crash recovery and preferences
live in ~/.config/Infinite Canvas/.

"./start" detects systems that forbid Chromium's unprivileged sandbox (Ubuntu 24.04+) and adds
--no-sandbox there automatically. To keep the sandbox on such systems instead, run once:
  sudo chown root:root chrome-sandbox && sudo chmod 4755 chrome-sandbox
TXT
(cd release && rm -f "InfiniteCanvas-$VERSION-linux-x64.tar.gz" && tar -czf "InfiniteCanvas-$VERSION-linux-x64.tar.gz" InfiniteCanvas)
rm -rf desktop/release
echo "→ release/InfiniteCanvas-$VERSION-linux-x64.tar.gz ($(du -h "release/InfiniteCanvas-$VERSION-linux-x64.tar.gz" | cut -f1)), unpacked $(du -sh "$OUT" | cut -f1)"
