# Wow concepts (December 2026)

Twelve interactive concept pages for a future redesign. `index.html` groups them: homepage round 2 (canvas, departures, scroll, portal),
Cinema (lights, kinetic, pitwall), Atlas (globe, season, ghost) and Collector (paddock, vault).
They are previews only and are not linked from the site; `/tools/*` is blocked by `netlify.toml`.

Kept here: the pages, shared CSS/JS and the small data files. Not kept (large or not ours to publish):
- `assets/three.module.js`: copy of `js/vendor/three.module.min.js`.
- `assets/suzuka-lap.mp4`, `assets/bahrain-t1.mp4`: caption-free renders. Render with
  `tools/onboard/render.py clean-<name>.json out.mp4` (configs here have no corners and no title,
  and need a `src` path to JP's clip), then trim and encode with ffmpeg.
- `assets/annual-cover.jpg` (= `img/annual-2026-cover.jpg`), `assets/cover-tex.jpg` (from
  `annual/2026/cover-front.png`), `assets/p*.jpg` (pages of the print interior PDF via `pdftoppm`).
- `assets/thumbs/*.jpg`: screenshots for the gallery.
`season.json` comes from `data/season-2027.json`, `data/circuits.json`, the 3D data and the
f1-circuits outlines; `land.json` is a dot grid sampled from world-atlas land-50m (public domain).
- `assets/painted-suzuka.mp4` (canvas.html): painted frame stacked over the real frame, made with
  `python3 mk.py clean-suzuka.mp4 12 10 painted-suzuka.mp4` (Kuwahara filter in `kuw.py`).
- `assets/precision-mark.js`: copy of `js/precision-mark.js` (the real insignia).
JP's picks (Dec 25): pitwall, globe, season, ghost, vault. Homepage still open.
