# JP Pit Wall replay command centre (Phase 1C: layout and circuit map)

Private. Run locally only:

    node tools/pitwall/serve.mjs          # binds 127.0.0.1:8770, never a public address
    open http://127.0.0.1:8770/?session=11326

URL options: `session` (package id), `t` (ISO time or ms), `rate`, `play=1`, `view=pit`,
`sel=<car number>`, `labels=0`. The packages are OpenF1-derived and stay in the git-ignored
`data/pack/`; the server serves only `app/`, `src/*.mjs`, packages, and the site's fonts and circuit
traces. `tools/` is also blocked from the public site by netlify.toml.

## Architecture

```
src/ (1A/1B engine, unchanged in role)   app/ (view layer, new)
  replay.mjs  ReplaySource ──snapshot(T)──▶ main.mjs    controller: replay clock, panels
  store.mjs   authoritative state            view/map.mjs     circuit map (SVG)
  geometry    pit lane (in the package)      view/states.mjs  state → presentation, pure
```

- The controller owns only the clock. Every frame it asks `ReplaySource.snapshot(T)` and passes the
  tower rows to the map. Nothing in `app/` computes timing, positions, ages or locations.
- `view/states.mjs` translates the store's states into visuals and words, and is unit-tested
  (`test/view.test.mjs`): position state (fresh, pit, delayed: drawn; lost, loading, unavailable,
  error, outside: not drawn), the derived location state, and the tower status.
- The map draws each car at exactly the store's latest recorded sample: no tweening, interpolation
  or prediction. The track is the site's circuit trace, in F1's own map orientation (the same
  transform as the site's circuit guides). The pit lane is the derived outline from the package.

## Changes to the 1A/1B foundations

- `store.mjs`: a car in a provider pit transit was reported as position state `pit` whatever the
  age of its fix. Now `pit` only while the fix is fresh; otherwise delayed or lost, as for any car.
- `replay.mjs`: the prefetch window is capped at half the chunk cache. At 8× the window was larger
  than the cache, so every frame evicted chunks it was about to ask for again (14,953 requests in
  10 s). Now each file is fetched once (new regression test).

## The map

| State (store) | Map |
|---|---|
| on track | team-colour dot, code tag |
| in the pit lane | gold circle ring |
| stationary in the pit lane (`pit_stop`, `stopped_in_pit_lane`) | gold square ring |
| stopped on track / off the circuit | red square ring |
| off the circuit | amber dashed ring |
| position delayed | faded, dashed grey ring, age in the tooltip |
| no derived location (withheld session) | grey ring; key says so |
| lost, loading, unavailable, error | not drawn; listed under "Not on the map" with the reason |
| suspended | red banner, red flag chip, "held in the pit lane (red flag)" in tooltips |

Interaction: hover for a tooltip, click or tap to select (others dim; also from the order list),
wheel or pinch to zoom, drag to pan, Circuit and Pit lane framing, labels on or off. Selection is
held by the controller for the driver panels in 1E.

## Checks (`test/app.check.mjs`, Chromium against the engine computed separately in Node)

20 checks: 8× playback (every drawn car equals the engine at each sampled frame, cars move), 35
jumps, three real pit stops stepped every 0.5 s (on track → pit lane → stationary → pit lane → on
track), the São Paulo 2024 red flag and restart, the Monaco 2026 qualifying red flag (street
circuit), loading (no car drawn), lost positions after retirements and the finish, Hungary 2026
(locations withheld), four layouts (1920, 1280, 834, 390 px).

Performance: 60 fps on desktop, and on a Pixel 7 profile with 4× CPU throttling, during 8× playback.

## Not yet (by plan)

Full timing tower and controls (1D); driver panels, full race control, status (1E); hosting (1F).
Corner and car labels can overlap where cars bunch (pit lane under a red flag); selection and the
tooltip resolve it for now. Times are shown in UTC (race control messages quote local time).
Delayed positions do not occur in the sessions held (positions arrive continuously; a car in its
garage keeps sending a frozen fix), so that state is covered by unit tests only.
