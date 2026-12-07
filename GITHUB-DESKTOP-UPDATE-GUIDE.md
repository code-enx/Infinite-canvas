# Infinite Canvas: GitHub website + Linux desktop setup

This v0.4.4 source package includes the browser app, the Linux Electron desktop app source, and two GitHub Actions workflows:

- `.github/workflows/pages.yml` builds and deploys the website/browser app when you push to `main`.
- `.github/workflows/release.yml` builds Linux desktop downloads when you publish a version tag such as `v0.4.5`.

Images keep their plain-image behavior by default, including captions, borders, opacity, drag-and-drop, and aspect-locked resizing. Select an image and choose **Add note below** to attach an optional multiline note; the note reflows and auto-fits as the image is resized. Older v0.4.3 image-note text is migrated without loss.

## Run the included Linux Lite app

The outer distribution ZIP includes `infinite-canvas-lite-0.4.4/`, which runs the app in a browser you already have (Chromium/Chrome/Brave/Edge recommended; Firefox also works):

```bash
cd infinite-canvas-lite-0.4.4
./infinite-canvas
```

Optional application-menu entry:

```bash
./install.sh
```

Lite is an app-style browser window, not the bundled Electron runtime. It does not require Node.js or FUSE.

## Build the full Electron desktop app

From the extracted source ZIP, install Node.js 20 or newer and run:

```bash
./run.sh
```

On first run, the script downloads dependencies and Electron, builds the app, and opens the desktop window. This needs internet once.

## Put the source on GitHub

1. Create an empty repository on GitHub; do not initialize it with a README.
2. Extract the source ZIP, open a terminal in that folder, and run the following with your own GitHub username/repository:

```bash
git init -b main
git add .
git commit -m "Infinite Canvas 0.4.4"
git remote add origin https://github.com/<your-user>/<your-repo>.git
git push -u origin main
```

Authenticate Git on your computer first. You can use GitHub CLI (`gh auth login`) or your Git credential manager.

## Publish the web version

In the GitHub repository, open **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions**. The `Website` workflow deploys on every push to `main`. The browser app is served under the repository's `/app/` path on GitHub Pages.

## Publish a full Linux desktop release

To make a new Electron desktop release, stay on `main`, ensure Git is authenticated, and run from the repository root:

```bash
./release.sh patch
```

Starting from v0.4.4, this increments to v0.4.5, commits, tags, and pushes. GitHub Actions tests and builds the Linux packages. Download the new archive from the GitHub Release and install it manually.

## Notes

- The desktop app does **not** currently update itself automatically. A GitHub Release builds the new download; installing that release updates the desktop app.
- Browser and desktop app data are stored separately. Use Save/Open with the same `.icanvas.json` project file to move a board between them.
