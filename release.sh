#!/usr/bin/env bash
# One-command release.
#
#   ./release.sh            → bumps the patch version (0.1.0 → 0.1.1), commits, tags, pushes.
#   ./release.sh 0.2.0      → releases exactly that version.
#   ./release.sh minor      → 0.1.1 → 0.2.0      ./release.sh major → 1.0.0
#   ./release.sh --site     → only (re)publish the website, no new version.
#   ./release.sh --setup    → one-time: remember your GitHub login + enable the website.
#
# GitHub Actions then builds tar.gz / AppImage / deb / rpm / Lite and publishes
# the Release and the website. Nothing is built on your machine.
set -euo pipefail
cd "$(dirname "$0")"

say()  { printf '\033[1;34m▸\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31m✗\033[0m %s\n' "$*" >&2; exit 1; }

# ---- figure out the repository from the git remote -------------------------
REMOTE=$(git remote get-url origin 2>/dev/null || true)
[ -n "$REMOTE" ] || die "No git remote 'origin'. See PUBLISHING.md."
REPO=$(echo "$REMOTE" | sed -E 's#^(https://[^/]+/|git@[^:]+:)##; s#\.git$##')   # owner/name
OWNER=${REPO%%/*}; NAME=${REPO##*/}
SITE="https://$(echo "$OWNER" | tr 'A-Z' 'a-z').github.io/$NAME/"

# ---- --setup: one-time conveniences -----------------------------------------
if [ "${1:-}" = "--setup" ]; then
  say "Git will remember your token after the next successful push."
  git config --global credential.helper store
  git config --global push.followTags true
  if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
    say "Enabling the website (GitHub Pages) via gh…"
    gh api -X POST "repos/$REPO/pages" -f build_type=workflow >/dev/null 2>&1 \
      && say "Website enabled: $SITE" \
      || say "Website already enabled (or no permission) — check Settings → Pages → Source: GitHub Actions."
  else
    printf 'Paste a GitHub token with "repo" scope to enable the website now (or press Enter to skip): '
    read -rs TOKEN; echo
    if [ -n "$TOKEN" ]; then
      CODE=$(curl -s -o /tmp/pages.json -w '%{http_code}' -X POST \
        -H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json" \
        "https://api.github.com/repos/$REPO/pages" -d '{"build_type":"workflow"}')
      case "$CODE" in
        201) say "Website enabled: $SITE";;
        409) say "Website was already enabled: $SITE";;
        *)   say "Could not enable automatically (HTTP $CODE). Do it once by hand: GitHub → Settings → Pages → Source: GitHub Actions";;
      esac
    fi
  fi
  say "Done. Release with:  ./release.sh"
  exit 0
fi

# ---- --site: redeploy the website only --------------------------------------
if [ "${1:-}" = "--site" ]; then
  git push origin HEAD:main
  if command -v gh >/dev/null 2>&1; then gh workflow run pages.yml >/dev/null 2>&1 || true; fi
  say "Website deploying → $SITE  (Actions tab shows progress)"
  exit 0
fi

# ---- sanity checks -----------------------------------------------------------
[ "$(git rev-parse --abbrev-ref HEAD)" = "main" ] || die "Switch to the main branch first."
if [ -n "$(git status --porcelain)" ]; then
  say "Uncommitted changes found — they will be included in this release:"
  git status --short | sed 's/^/    /'
fi

# ---- work out the new version ------------------------------------------------
CUR=$(node -p "require('./desktop/package.json').version")
IFS=. read -r MA MI PA <<<"$CUR"
case "${1:-patch}" in
  patch) NEW="$MA.$MI.$((PA+1))";;
  minor) NEW="$MA.$((MI+1)).0";;
  major) NEW="$((MA+1)).0.0";;
  [0-9]*.[0-9]*.[0-9]*) NEW="$1";;
  *) die "Usage: ./release.sh [patch|minor|major|X.Y.Z|--site|--setup]";;
esac
git rev-parse "v$NEW" >/dev/null 2>&1 && die "Tag v$NEW already exists. Pick another version."

say "Releasing $REPO  $CUR → $NEW"

# ---- bump versions (desktop + app), commit, tag, push -----------------------
node -e '
  const fs=require("fs"); const v=process.argv[1];
  for (const f of ["desktop/package.json","app/package.json"]) {
    const j=JSON.parse(fs.readFileSync(f,"utf8")); j.version=v;
    fs.writeFileSync(f, JSON.stringify(j,null,2)+"\n");
  }' "$NEW"
for lock in desktop/package-lock.json app/package-lock.json; do
  [ -f "$lock" ] && node -e '
    const fs=require("fs"); const [f,v]=process.argv.slice(1);
    const j=JSON.parse(fs.readFileSync(f,"utf8")); j.version=v;
    if (j.packages && j.packages[""]) j.packages[""].version=v;
    fs.writeFileSync(f, JSON.stringify(j,null,2)+"\n");' "$lock" "$NEW"
done

git add -A
git commit -qm "Release v$NEW"
git tag -a "v$NEW" -m "Infinite Canvas v$NEW"
git push origin main "v$NEW"

echo
say "v$NEW is building on GitHub (about 6 minutes)."
say "Progress:   https://github.com/$REPO/actions"
say "Downloads:  https://github.com/$REPO/releases/tag/v$NEW"
say "Website:    $SITE"
