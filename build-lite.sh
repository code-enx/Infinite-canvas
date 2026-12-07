#!/usr/bin/env bash
# Builds the Lite distribution: release/infinite-canvas-lite-<version>.zip (~1.5 MB)
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
VERSION=$(node -p "require('./desktop/package.json').version")
(cd app && npm run build --silent)
OUT="release/infinite-canvas-lite-$VERSION"
rm -rf "$OUT" && mkdir -p "$OUT"
cp -r app/dist "$OUT/app"
cp lite/infinite-canvas lite/install.sh lite/README.md "$OUT/"
chmod +x "$OUT/infinite-canvas" "$OUT/install.sh"
cp -r desktop/icons "$OUT/icons"
rm -f "$OUT"/app/assets/*.map
# Plain Chromium refuses <script type="module" crossorigin> from file:// (origin "null").
# The bundle is a single self-contained chunk (no import()/import.meta), so it runs fine as a
# classic deferred script. Drop the module/crossorigin attributes for the Lite copy.
node -e '
const fs = require("fs"); const f = process.argv[1]; let h = fs.readFileSync(f, "utf8");
h = h.replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/, "<script defer src=\"$1\"></script>")
     .replace(/<link rel="stylesheet" crossorigin href=/g, "<link rel=\"stylesheet\" href=");
if (/type="module"|crossorigin/.test(h)) { console.error("lite: could not rewrite index.html"); process.exit(1); }
fs.writeFileSync(f, h);' "$OUT/app/index.html"
(cd release && rm -f "infinite-canvas-lite-$VERSION.zip" && zip -rq "infinite-canvas-lite-$VERSION.zip" "infinite-canvas-lite-$VERSION")
echo "→ release/infinite-canvas-lite-$VERSION.zip ($(du -h "release/infinite-canvas-lite-$VERSION.zip" | cut -f1))"
