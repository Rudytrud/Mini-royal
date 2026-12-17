# OVERRUN website

Standalone static marketing site for the OVERRUN browser battle royale. The website includes a classic/winter theme switch, a scroll-driven island showcase, and all six classic and six winter fighter looks.

## Run locally

No package installation or build step is required.

```sh
python3 -m http.server 8080 --directory dist
```

Open `http://localhost:8080`.

## Source and integration

- `dist/index.html`: site structure, navigation and game links.
- `dist/style.css`: responsive styling and seasonal theme.
- `dist/app.js`: theme switching, gallery, scroll interactions.
- `dist/assets/`: all local fonts, logos, promotional artwork, and captured game previews.

The website currently opens the existing game at `https://zerosum.fun/play.html` and spectating at `https://zerosum.fun/play.html?screen=spectate`.

To integrate with the game repo, point the play and spectate links in `dist/index.html` at the intended game routes. Preserve the existing game build and its static assets; deploy this website separately or mount the website and the game on distinct paths. The website's seasonal preference is stored locally as `overrun-theme`; it is not currently synchronized to the game's own map selection. If desired, wire that preference to the game's documented map-selection interface rather than assuming the two settings are interchangeable.

For static hosting, serve the contents of `dist/` as the site root. No server runtime or API keys are needed. If deploying on Vercel, use a static project with output directory `dist`.

This export intentionally excludes ChatGPT Sites project metadata, credentials, and Git history.
