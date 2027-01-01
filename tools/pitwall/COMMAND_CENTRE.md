# JP Pit Wall replay command centre (Phases 1C, 1D and 1E)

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
  geometry    pit lane (in the package)      view/states.mjs  map state → presentation, pure
                                             view/tower.mjs, tower-cells.mjs  timing tower (cells pure)
                                             view/timeline.mjs                replay timeline
                                             view/driver-model, rc-model, session-model  panels (pure)
                                             view/panels.mjs                  panel rendering
  src/racecontrol.mjs  which cars a race-control message is about (engine side)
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

## Checks (`test/browser/`, Chromium against the engine computed separately in Node)

*Updated in Phase 2.0.* The browser checks are split into a shared library (`test/browser/lib.mjs`),
24 modules (`test/browser/checks/`, one per section, run in order) and a runner
(`test/browser/run.mjs`) that isolates each module (a module that throws fails as
"<module>: did not complete" and the rest still run) and writes a JSON report per check.
`node test/app.check.mjs [outdir]` still works and runs the same thing. Today: 53 checks, the same
names and results as the single script they came from, on the dev server and on the release build
(`PITWALL_URL=http://127.0.0.1:8771`). See `test/browser/README.md`.

Alongside them (Phase 2.0): the snapshot comparison harness (`HARNESS.md`), which guards the engine
and view models against any change of output, and a screenshot comparison (`test/visual/`:
`shots.mjs` captures 21 layouts, `classify.py` locates every differing pixel on the page and either
explains it against repeat captures of the unchanged code or fails; nothing in the tower may change).

The original 1C checks (the first 20): 8× playback (every drawn car equals the engine at each sampled frame, cars move), 35
jumps, three real pit stops stepped every 0.5 s (on track → pit lane → stationary → pit lane → on
track), the São Paulo 2024 red flag and restart, the Monaco 2026 qualifying red flag (street
circuit), loading (no car drawn), lost positions after retirements and the finish, Hungary 2026
(locations withheld), four layouts (1920, 1280, 834, 390 px).

Performance: 60 fps on desktop, and on a Pixel 7 profile with 4× CPU throttling, during 8× playback.

## Not yet (by plan)

Full timing tower and controls (1D); driver panels, full race control, status (1E); hosting (1F).
Corner and car labels could overlap where cars bunch (pit lane under a red flag). Resolved at Phase 1
closure: see below. Times are shown in UTC (race control messages quote local time).
Delayed positions do not occur in the sessions held (positions arrive continuously; a car in its
garage keeps sending a frozen fix), so that state is covered by unit tests only.

## 1D: timing tower and replay controls

**Tower** (`view/tower-cells.mjs`, pure and unit-tested; `view/tower.mjs` renders keyed rows):
position, team colour and three-letter code, status (PIT, OUT lap, RET, DNS, DSQ, FIN, ELIM,
N/T = no timing), interval and gap as the two published values (a stale gap, older than the store's
30 s, is greyed and italic with its age on hover), the car's current lap, last lap (deleted struck
through; pit-in, pit-out and red-flag laps muted), the three sectors of the latest lap as revealed by
then (a pending sector is a bar, never a number), session best (purple) and personal best (green) as
the store derived them, tyre compound and age (derived, says so on hover), pit stops completed.
After the result: the official gap to the winner, WINNER, DNF. Qualifying: best time in the current
segment and gap to first from the store's classification, with eliminations.

**Header**: flag chip (the store's suspension wins, chequered at the finish), sector yellows
(Y S8), lap of total or the qualifying segment, race clock or time remaining.

**Controls**: play and pause, back and forward 10 s and 1 min, speeds 1× (real time) to 32×,
a timeline with the moment's position, downloaded ranges, and marks known by the moment shown
(start, red-flag periods, finish; never later ones), drag or click to seek, the replay time
(UTC) and progress in words. Keys: Space, left and right arrows (Shift: 1 min), [ and ] for speed.
Loading: the tower hides its values behind a "Loading" notice, the map shows no cars, the controls
say Loading and the timeline thumb pulses; nothing from the previous moment is shown.
Playback holds on the current moment until the next one is loaded (no gaps, no skipping).

**Synchronised**: one snapshot per frame, given to every view.

**Checks** (`test/app.check.mjs`, 35): every check now also compares every tower cell, the header
lap and the clock with the engine. New in 1D: the tower at 14 moments from before the start to
after the finish, a pit stop in the tower, playback at 1×, 4×, 16× and 32× (replay speed measured,
no file downloaded twice), timeline clicks, a drag and the keyboard, timeline marks never ahead of
the moment, loading after a jump, the São Paulo red flag and Monaco qualifying through every
segment. `test/causal.test.mjs`: the snapshot at T from only the events known by T equals the
full-session snapshot (10 moments in each of four sessions). `test/view.test.mjs`: tower cells.
Performance: 60 fps on desktop and on a throttled Pixel 7 profile at 8×.

Fixes found by these checks: a one-frame gap when playback crossed into a new position chunk (now
playback holds until the chunk is in); the timeline moved under the pointer when "Loading" appeared;
the hidden session drawer made narrower desktops scroll sideways.

Lap-by-lap jumps are not offered: the next lap's start is not known before it happens.

## 1E: driver panel, race control, session information

**Layout.** One side column with three tabs: Driver, Race control, Session. 1700 px and wider: always
shown (380 px). 861 to 1699 px: shown on demand ("Panels" on the map, or by selecting a car) *beside*
the map, which shrinks to make room: no car is ever covered. Phones: one tab bar under the map
(Timing, Driver, Race control, Session); the tower is the Timing tab. Selecting a car (map, tower,
a car link in race control, the roster in the empty Driver tab, the "not on the map" list) opens
the Driver tab; Escape or the × clears it and returns to the previous tab. Selection, tab and filter
changes redraw at once, from the same snapshot as everything else.

**Driver panel** (`view/driver-model.mjs`, pure): number, name, code, team, position and where the
position comes from (running order, official result, best-lap order); status and the map's location
words; gap, interval, lap, laps completed, last lap and best lap (the tower's own cell text, so the
two can never disagree); sectors of the lap the tower shows; tyre compound and age (marked derived)
and the stint history (a stint has no end until the next begins); completed pit stops with lap, lane
exit time, pit lane time and stationary time (marked: provider value, may have been added after the
session); a stop appears only once the car has left the pit lane, and "In the pit lane now" while it
is there; the official result; qualifying best per segment and elimination; race-control messages
about the car, newest first, with "named in text" where the link is ours.

**Race control** (`view/rc-model.mjs`): every message published by the moment shown, newest first;
messages in the same second keep race control's own order. Text, time (UTC), lap and flag exactly as
published. Added by JP Pit Wall, with a dashed outline: the type label of messages without a flag
(the adapter's grouping from the provider category and wording: Stewards, Penalty, Deleted lap,
Notice, Safety car, Session) and car links read from the message text. Text links are made only when
the number *and* code match the entry list ("CAR <number> (<CODE>)"); a car number written without its code links
nothing. Every message held uses that form; every provider tag agrees with its text. Filters:
All, Track & session, Stewards, Deleted laps, Blue flags, Notices, and the selected car. The tab shows
"+N" for messages published during playback since the feed was last looked at; a jump resets it.

**Session** (`view/session-model.mjs`): event, circuit, schedule, distance and its source, status,
start, time since start, time suspended, qualifying segments; each data stream at this moment
(recorded, latest update, gap in the recording while running, not available with its reason); car
locations derived or withheld with the check result; position counts (current, delayed, not on the
map) and each missing car's reason; latest weather reading; provider, mode, retrieval date, terms;
limitations: the session's own (withheld locations and withheld best marks first, then the package
notes) and the standing ones below. The tab shows "!" when a stream has a gap, locations are
withheld or positions are delayed.

**Engine change**: the snapshot's race-control messages carry `cars: [{driver, source}]`
(`src/racecontrol.mjs`, memoised per message). Nothing else in the engine changed.

**Checks**: 48 browser checks (all 1C and 1D checks kept; two adapted to the new panels). New:
driver panel from a map click, a tower row and a race-control link, through seeking and 16×
playback; Escape; a pit stop; the winner and a retirement; race control at 7 moments forwards and
backwards and under every filter (message for message: text, time, lap, type, cars); the São Paulo red
flag (absent one second before, present after, header red in the same frame); 8× across the red flag;
session information for Silverstone and Hungary; loading after a jump; positions failing to load; the
panels beside the map at 1600 and 1280; the phone tabs. Unit: `test/panels.test.mjs` (models,
missing streams, gaps, withheld locations, withheld bests, real sessions at 12 moments each),
`test/racecontrol.test.mjs`. Performance: 60 fps on desktop and a throttled phone with the driver or
race-control pane open.

**Correction to 1C/1D notes**: delayed positions (1.5 to 10 s old) do occur in the sessions held:
Hungary often, and occasionally São Paulo, Monaco and Melbourne.
They are drawn faded and counted in the Session tab; the browser checks compare them with the engine.

**Known limitations and technical debt**
- Times are UTC; times inside messages are circuit local time as published. The local offset is not
  in the package (would need an adapter and package change).
- Type labels for non-flag messages come from adapter keyword rules; a reworded message could be
  grouped differently (the original text is always shown).
- Pit lane entry times are derived; stationary times may have been filled in after the session.
- The driver panel shows no per-driver best sectors (the store does not expose them) and no
  telemetry (Phase 3).
- No headshots or team logos (licensing).
- Panels render as HTML strings, replaced when their text changes; fine at this size, would want
  keyed updates if the race-control feed grew to thousands of messages.
- `main.mjs` is now the largest file (controller plus test hooks); the test hooks could move to a
  separate module.

## Phase 1F: production readiness

- **HOSTING.md**: requirements, the release layout (content-addressed files, precompressed packages,
  revalidated indexes), options compared, the recommendation, what can and cannot be deployed under
  the current permissions, and the blockers before any deployment. Nothing is deployed.
- **REVIEW-1F.md**: security findings and fixes, performance measurements and bottlenecks, the visual
  review (changes made and proposals awaiting a decision), what the tests do and do not establish,
  technical debt.
- `build_release.mjs` builds the private release tree; `serve.mjs <port> --release` serves it as a
  static host would. `test/security.test.mjs` covers hostile input; `test/perf.check.cjs` reproduces
  the performance measurements.

## Phase 1 closure

Four layout changes, approved by JP as quality requirements (details and measurements in REVIEW-1F.md §6):
- **Phones**: a compact two-row header, so the panel tabs and the start of the panel are on the first
  screen. No page is wider than the screen, including 320 px phones and qualifying.
- **Laptops and tablets with the panels open** (861–1699 px): the tower drops the columns the driver panel
  repeats (interval in races, lap, sectors, pit count). The map gains about 110 px. With the panels closed,
  and at 1700 px and over, the tower is unchanged.
- **Map labels** (`view/labels.mjs`): each tag takes a free place around its car, hides when there is
  none (never the selected car's) and keeps its place while that place stays free. Corner numbers and the
  pit-lane caption fade under a car. Cars are never moved. During playback the pass runs at most ten times
  a second.
- **Driver panel**: long names wrap between first and family name instead of being cut off.

Technical debt and its milestones: REVIEW-1F.md §5 and PLAN.md §5.
