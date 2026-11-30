#!/usr/bin/env bash
# Assembles the website into _site/ (landing page + live browser app).
# Used by .github/workflows/pages.yml (GitHub Pages) and vercel.json (Vercel).
#   REPO=owner/name bash site/build.sh        → _site/
set -euo pipefail
cd "$(dirname "$0")/.."

# Repository "owner/name": explicit $REPO, else GitHub Actions, else Vercel, else the git remote.
REPO="${REPO:-${GITHUB_REPOSITORY:-}}"
if [ -z "$REPO" ] && [ -n "${VERCEL_GIT_REPO_OWNER:-}" ]; then REPO="$VERCEL_GIT_REPO_OWNER/$VERCEL_GIT_REPO_SLUG"; fi
if [ -z "$REPO" ]; then REPO=$(git remote get-url origin 2>/dev/null | sed -E 's#^(https://[^/]+/|git@[^:]+:)##; s#\.git$##' || true); fi
[ -n "$REPO" ] || { echo "Set REPO=owner/name" >&2; exit 1; }
OWNER_LC=$(echo "${REPO%%/*}" | tr 'A-Z' 'a-z'); NAME=${REPO##*/}

if [ ! -f app/dist/index.html ] || [ "${SKIP_APP_BUILD:-}" != "1" ]; then
  (cd app && npm run build)
fi

rm -rf _site && mkdir -p _site/app
cp -r site/. _site/
rm -f _site/build.sh
cp desktop/icons/icon.png _site/icon.png
cp -r app/dist/. _site/app/
sed -i "s#__REPO_OWNER_LC__#${OWNER_LC}#g; s#__REPO_NAME__#${NAME}#g; s#__REPO__#${REPO}#g" _site/index.html
echo "→ _site/ built for $REPO ($(du -sh _site | cut -f1))"
