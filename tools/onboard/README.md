# Onboard laps: from JP's clip to the circuit guide

JP records each lap in EA Sports F1 26 (Xbox): Time Trial, T-cam, HUD off, music off,
the black and white car, a few seconds either side of the line. Night race = night.

## 1. Clip in
- JP sends the raw clip and the second he crosses the line to start the lap.
- Check it: which circuit, one clean lap, line to line, no HUD.

## 2. Corner times (measured, then checked by eye)
- `python3 tools/onboard/corners_flow.py clip.mp4` measures how the scene turns, frame by frame.
- Turning events are matched in order to the circuit's corners and their direction
  (`data/circuit3d/<id>.json`); merged corners are split by their yaw peaks.
- The stop time is each corner's turn-in. Check every one on a contact sheet of frames
  before using it.
- The lap ends where the frame matches the start frame (image difference). That also gives
  the line-to-line time, which is our measurement, not the game's lap time.

## 3. Gears
- Read the lowest gear through each corner off the wheel display where it can be seen.
- Ask JP for the rest. Never guess. Speed type follows the gear: 2nd–3rd low,
  4th–5th medium, 6th and up high.

## 3b. Corner names (JP, 24 Dec 2026)
- Where corners have well-known names (Copse, Maggotts, Becketts at Silverstone; Eau Rouge,
  Raidillon at Spa; Tarzan at Zandvoort; Parabolica at Monza, and so on), show the name with
  the number: in the onboard captions, the corner card and the guide.
- Only names from a reliable source (the circuit's own or F1's material), checked per corner.
  Never guess a name or carry one over from an older layout. If unsure, ask JP.
- Where they go: `corner_names` for the circuit in `data/circuit-guides.json` (copied into
  `data/circuit3d/<id>.json`, which the guide and the onboard card read) and `names` in the
  onboard edit config (the video caption). Suzuka is the first (confirmed by JP, 25 Dec 2026).

## 4. Edit
- Copy `sa-2021.json` to `<id>.json`. Set `src`, `in`/`out`, `line`, `corners`, `gears`,
  names and facts (from `data/season-<year>.json` and the guide data). `ref_t` is a frame
  on a straight that the halo tracking measures against.
- Every lap gets the halo livery (JP's mockup, approved 23 Dec 2026): along the top of the
  hoop, `JP MOTORSPORT JOURNAL | EST. 2026` on the left, the italic JP mark in the centre,
  `#88` on the right, all white, in Inter (`halo.py`, the `halo` block of the config).
  Keep the `halo` block exactly as in `sa-2021.json`. It fits the T-cam of the black and
  white car; only re-trace `arch` if the camera or car changes. Gloves passing in front
  hide the paint.
- Title card flag (JP, 24 Dec 2026): set `"flag": "<iso code>"` (bh, sa, au, jp, cn...).
  Flags are public-domain Wikipedia renders at their true proportions, from the
  `svg-country-flags` npm package: copy `<code>.svg` into `flags/` and render it to a
  160 px tall `<code>.png` (headless Chromium screenshot of the SVG).
- Preview: `python3 tools/onboard/render.py <id>.json prev.png --preview 1.5,20,40`.
  Check the title card, captions and that the halo text sits on the hoop.
- Render: `python3 tools/onboard/render.py <id>.json out.mp4`. It runs twice over the clip:
  first it tracks the halo (`track.py`: the hoop's edges at 13 points, glove-spoiled points
  thrown out, then smoothed over the whole lap so the paint never jumps), then it composes and
  encodes at the clip's own 59.94 fps. It reports how many frames it had to fill in from their
  neighbours; a handful is fine. Check a few frames with the halo in glare and with a glove near
  it. Re-render every published lap if the livery changes.

## 5. Onto the site
- Stream in small pieces (Netlify: files over ~10 MB can stall a drag-and-drop deploy):
  `ffmpeg -i out.mp4 -c:v libx264 -preset slow -crf 22 -maxrate 5000k -bufsize 10000k -pix_fmt yuv420p -g 120 -keyint_min 120 -sc_threshold 0 -c:a aac -b:a 128k -f hls -hls_time 4 -hls_playlist_type vod -hls_segment_type fmp4 -hls_fmp4_init_filename init.mp4 -hls_segment_filename media/onboard/<slug>/s%03d.m4s media/onboard/<slug>/index.m3u8`
- The clips arrive already compressed (720p, about 2 Mbps), so the stream keeps as much of
  that as it can: do not lower these settings to save space.
- Poster: a frame from the title card, saved as `media/onboard/<slug>/poster.jpg`.
- `data/onboard/<id>.json`: `video.hls`, `video.poster`, game/mode/camera, `line` and
  `corners` in edited-video seconds (source minus `in`), `gears`.
- `python3 tools/build_circuit_guides.py` checks everything: corners, lap order, gears,
  every stream piece. Then `node tools/site_check.js`.
- Test with a VP9 copy: Playwright's Chromium has no H.264. Covers Ride, a map corner,
  a 3D corner button, and phone width.

With an onboard, "Ride the lap" and every corner pick go to the onboard. Without one,
the 3D ride-along stays.
