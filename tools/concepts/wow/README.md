# Wow concepts (December 2026)

Eight interactive concept pages for a future redesign, grouped into three packages on `index.html`:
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
