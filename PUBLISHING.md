# Publishing Infinite Canvas so anyone can download it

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
