#!/usr/bin/env bash
# Infinite Canvas — run as a local desktop app with one command.
#
#   ./run.sh            build (if needed) and open the desktop window
#   ./run.sh --rebuild  force a rebuild of the web bundle first
#   ./run.sh --dev      developer mode: Vite dev server + Electron with hot reload
#
# First run needs internet (downloads Node packages + Electron once). After that it is offline.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js (>= 20) is required. See SETUP.md Step 1." >&2; exit 1
fi
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if [ "$NODE_MAJOR" -lt 20 ]; then echo "Node.js $(node -v) is too old; need >= 20 (see SETUP.md)." >&2; exit 1; fi

[ -d app/node_modules ]     || (echo "▸ Installing app dependencies…";     cd app     && npm install --no-audit --no-fund)
[ -d desktop/node_modules ] || (echo "▸ Installing Electron (one-time, ~100 MB)…"; cd desktop && npm install --no-audit --no-fund)

if [ "${1:-}" = "--dev" ]; then
  echo "▸ Developer mode (Ctrl+C stops both)"
  (cd app && npm run dev) &
  DEV_PID=$!
  trap 'kill $DEV_PID 2>/dev/null || true' EXIT
  sleep 2
  cd desktop && npm start
  exit 0
fi

needs_build=0
[ "${1:-}" = "--rebuild" ] && needs_build=1
[ -f app/dist/index.html ] || needs_build=1
if [ $needs_build -eq 0 ] && [ -n "$(find app/src app/index.html app/vite.config.ts -newer app/dist/index.html -print -quit 2>/dev/null)" ]; then
  needs_build=1
fi
if [ $needs_build -eq 1 ]; then
  echo "▸ Building the app bundle…"; (cd app && npm run build)
fi

echo "▸ Starting Infinite Canvas"
cd desktop && exec npm run start:prod --silent -- "${@:2}"
