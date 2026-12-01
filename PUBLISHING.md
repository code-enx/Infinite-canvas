# Publishing Infinite Canvas

> **Short version:** after the one-time setup below, every release is one command: `./release.sh`
> (bumps the version, commits, tags, pushes — GitHub builds and publishes everything).
> `./release.sh --setup` remembers your login and enables the website; `./release.sh --site` redeploys the website only.
>
> For day-to-day website edits and local preview, see [WEBSITE-SETUP.md](WEBSITE-SETUP.md).

Everything is prepared; publishing is a one-time GitHub setup plus one command per release.
Costs nothing. Needs a GitHub account and `git`.

## 1. Create the repository (once)

```bash
cd infinite-canvas
git init -b main
git add .
git commit -m "Infinite Canvas 0.1.0"
# create an empty repo on github.com (no README), then:
git remote add origin https://github.com/<you>/infinite-canvas.git
git push -u origin main
```

`node_modules/`, `dist/` and `release/` are git-ignored; nothing large is committed.

## 2. Turn on the website (once)

GitHub → your repo → **Settings → Pages → Build and deployment → Source: "GitHub Actions"**.
The `Website` workflow then publishes on every push to `main`:

- `https://<you>.github.io/infinite-canvas/` — landing page with download buttons
- `https://<you>.github.io/infinite-canvas/app/` — the live browser version (Chromium-family browsers
  get real-file Save/Open; Firefox saves as downloads)

## 3. Publish a release (every version)

```bash
# bump "version" in desktop/package.json first (e.g. 0.1.1), commit, then:
git tag v0.1.1
git push origin main --tags
```

The `Release` workflow (GitHub's free Linux runners, ~6 minutes) runs the tests, builds
**portable tar.gz, AppImage, .deb, .rpm, Lite zip** and `SHA256SUMS.txt`, and attaches them to a
GitHub Release at `https://github.com/<you>/infinite-canvas/releases`. The landing page picks up the
newest release automatically.

## What users get

| Link | Purpose |
|---|---|
| `…/releases/latest` | always the newest downloads |
| `…/releases/latest/download/SHA256SUMS.txt` | checksums |
| `https://<you>.github.io/infinite-canvas/` | website + "Try in browser" |

## Later (optional, in the roadmap — Milestone 8)

- **AUR** (Arch/CachyOS): a `PKGBUILD` that downloads the release tarball → `yay -S infinite-canvas-bin`.
- **Flathub**: needs a Flatpak manifest with the Electron base app and a review; gives one-click install on every distro's software centre.
- **Auto-update**: electron-updater reading the GitHub Releases feed.
- A custom domain for the site: add a `CNAME` file in `site/` and point DNS at GitHub Pages.

## Before you publish — checklist

- [ ] Put your name in `LICENSE` (currently "Infinite Canvas contributors").
- [ ] Optional: change `appId` (`io.github.infinitecanvas`) in `desktop/package.json` to `io.github.<you>.infinitecanvas`.
- [ ] The first release should be tagged `v0.1.0` to match `desktop/package.json`.


## The website

`site/` is the whole website — one self-contained `index.html`, the icon and `site/shots/*.webp`.
The Website workflow copies it, adds the live browser build under `/app/`, fills in your repository
name and deploys it. Download buttons, file names, sizes and the version number are read from your
latest GitHub Release when the page loads, so you never edit the page for a new version.

Regenerate the marketing screenshots after a visual change (start Vite in `app/` first). `shots.mjs` captures the overview, feature examples and game-development board:

```bash
cd app
node e2e/shots.mjs http://localhost:5173 ../site/shots
python3 - <<'PY'
from pathlib import Path
from PIL import Image
for source in Path('../site/shots').glob('*.png'):
    target = source.with_suffix('.webp')
    Image.open(source).convert('RGB').save(target, 'WEBP', quality=84, method=6)
    source.unlink()
PY
```

### Your own domain (optional, ~10 USD/year)

Without a domain the site is `https://<user>.github.io/<repo>/`. To use e.g. `infinitecanvas.app`:

1. Buy the domain (Porkbun, Cloudflare Registrar and Namecheap are cheap and have no upsells).
2. In the registrar's DNS panel add:
   - `A` records for the bare domain → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - `CNAME` record `www` → `<user>.github.io`
3. Create the file `site/CNAME` containing just the domain (one line, e.g. `infinitecanvas.app`), commit and push.
   The workflow deploys it with the site; GitHub reads it and serves your domain.
4. GitHub → Settings → Pages: the domain appears in "Custom domain"; tick **Enforce HTTPS** once the
   certificate is issued (a few minutes to an hour).

Relative links are used everywhere in `site/index.html`, so it works unchanged on a sub-path or a domain.

### Hosting on Vercel instead (or as well)

The repo contains `vercel.json`, so Vercel needs no configuration:

1. vercel.com → **Add New → Project** → import `Infinite-canvas` from GitHub.
2. Leave every setting as detected (Framework: Other, Build: `bash site/build.sh`, Output: `_site`) → **Deploy**.
3. You get `https://infinite-canvas-<something>.vercel.app`; rename it under Settings → Domains, or add your own domain there (Vercel handles DNS instructions and HTTPS).

Every push to `main` redeploys automatically; pull requests get preview URLs. Downloads stay on GitHub
Releases either way — the page only hosts the site and the browser app (~2.5 MB). You can keep GitHub Pages
and Vercel both live; they build from the same `site/build.sh`.
