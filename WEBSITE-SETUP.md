# Website setup and update guide

The landing page lives in `site/`. `site/build.sh` assembles it with the browser app into `_site/`, and `.github/workflows/pages.yml` publishes `_site/` to GitHub Pages whenever `main` is updated.

## 1. Preview the website locally

Use Node.js 20 or later. From a clone of the repository:

```bash
cd app
npm ci                    # first time only
cd ..
REPO=code-enx/Infinite-canvas bash site/build.sh
python3 -m http.server 8000 --directory _site
```

Open <http://localhost:8000>. Stop the local server with **Ctrl+C**. Replace `code-enx/Infinite-canvas` with your GitHub owner/repository if yours is different. The build also works without a pre-existing `app/dist`; it builds the browser app first.

To work on the app itself while previewing it, run `cd app && npm run dev` and open <http://localhost:5173>.

## 2. Make website edits

- Edit the hero, spacing, download section or other page content in `site/index.html`.
- Keep screenshots in `site/shots/` as WebP files. The page references the seven named `.webp` images in that folder.
- Rebuild and preview using the commands above before publishing.

### Regenerate the screenshots

This is only needed when the app UI or its examples change. Install Playwright's Chromium once if needed (`cd app && npx playwright install chromium`), then start the app dev server with `cd app && npm run dev`. In another terminal, from the repository root:

```bash
(cd app && node e2e/shots.mjs http://localhost:5173 ../site/shots)
```

The capture script writes PNGs. Convert them to WebP (Python Pillow is required; install `python3-pil` through your OS package manager or `python3 -m pip install Pillow`):

```bash
python3 - <<'PY'
from pathlib import Path
from PIL import Image
for source in Path('site/shots').glob('*.png'):
    target = source.with_suffix('.webp')
    with Image.open(source) as image:
        image.convert('RGB').save(target, 'WEBP', quality=84, method=6)
    source.unlink()
PY
```

Then rebuild and check the local page again.

## 3. Publish the changes to GitHub Pages

One-time setup in the GitHub repository: **Settings → Pages → Build and deployment → Source → GitHub Actions**. The workflow is already in `.github/workflows/pages.yml`.

From a real Git clone, check the changed files and commit the source—not just the generated `_site/` output:

```bash
git status --short
git add site/index.html site/shots app/e2e/shots.mjs WEBSITE-SETUP.md
git commit -m "Refresh Infinite Canvas website"
git push origin main
```

The `Website` workflow builds and deploys automatically. Watch it under the repository's **Actions** tab. The usual project URL is `https://<owner-lowercase>.github.io/<repository>/`.

If this folder was provided as a workspace/export rather than cloned from Git, it may not contain `.git`; copy the updated source files into your authenticated clone before committing. Do not run `git init` in this export just to publish it—the existing repository and its remote should be used.

## Included downloadable bundle

`release/InfiniteCanvas-website-update.zip` contains the built `_site/` folder plus the website source updates and this guide. It can be extracted at the root of a matching repository to apply the included paths, or `_site/` can be uploaded to a static host. For GitHub Pages, use the source files and let the existing Actions workflow build and deploy them.
