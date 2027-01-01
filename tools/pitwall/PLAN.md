# JP Pit Wall — implementation plan

Written 31 December 2026, after JP's decisions: historical replay first, live second; one
provider-independent data format; the site's own look; a password-protected Race Desk for
JP's phone; the existing onboard "pit wall" strip renamed. Nothing here is built yet.

Kept in `tools/` so Netlify does not serve it (netlify.toml sends /tools/* to 404).

---

## 1. Where we start: what the site already has

| Existing piece | What it gives Pit Wall |
|---|---|
| `data/trackmap/<id>.json` (25 circuits, `tools/build_trackmaps.py`) | The circuit map. It is **F1's own live-timing trace**, in F1's timing coordinates, with F1's corner markers and the broadcast orientation. **Proved in Phase 0:** OpenF1 positions land on these maps with no fitting (median 0.1 m at Silverstone and Hungary 2026). |
| `js/track-map.js` | The SVG drawing of those maps (rotation, corner labels, lap-fraction mapping). Its geometry code moves into a shared module that both the circuit guides and Pit Wall use, so there is one map system, not two. |
| `data/circuit3d/<id>.json`, `data/circuit-guides.json` | Official corner numbers and names, lengths, links to each circuit's 3D guide. |
| `data/season-2027.json`, `grid-2027.json`, driver pages | Calendar, session times (the hub already shows them), drivers, teams, numbers, driver page links. |
| `styles.css` tokens | Charcoal `#191A1C`, ivory, gold `#d9b26a`, red, DM Serif / Manrope / IBM Plex Mono, all self-hosted. Pit Wall uses a dark "pit" theme of these; Plex Mono with tabular numbers for every timing figure. |
| `js/vendor/chart-3.9.1.min.js` | Already self-hosted: telemetry traces and stint charts without a new library. |
| Python generators + `tools/site_check.js` + `build_search_index.py` / `build_sitemap.py` | The house way to build: a Python tool fetches and checks data, writes plain files; Playwright checks every page. Pit Wall's ingest follows the same pattern. |
| Netlify Forms (Predict 2027), Netlify deploy from `redesign/premium` | We already run on Netlify, so Netlify Functions and Netlify Blobs are available for the Race Desk without a new host. |
| `command-centre.html` | An old "under maintenance" placeholder for a live timing page, linked from nowhere. Its URL redirects to Pit Wall once Pit Wall is public. |

What the site does **not** have: any server-side code, any secrets, any always-on process.
The Race Desk and (later) live timing are the first pieces that need them.

---

## 2. Licensing: what we know, and the rule we work by

**Known (read 31 Dec 2026):**
- OpenF1's GitHub README: "OpenF1 is an unofficial project and is not affiliated with Formula 1
  companies." It describes ingesting "scraped data" and "live timing data".
- The OpenF1 repository is licensed **CC BY-NC-SA 4.0 (non-commercial)**. It is not stated
  whether that licence covers the data served by api.openf1.org.
- Read in full on 31 Dec 2026 (see `PHASE0-OPENF1.md`): both tiers, free historical and
  €9.90/month live, are labelled **"Personal use"**; other uses must contact OpenF1 for licensing.

**What it means:** the underlying timing data originates with Formula 1. OpenF1 cannot grant
rights it does not hold, and the site carries affiliate links and analytics, so it is not
clearly non-commercial. Publishing replay data publicly is therefore **not cleared yet**.

**Rule:** we build and validate against stored historical sessions, but the dataset stays out
of the published site **and out of git** (the GitHub repo is public; data is cached in the
git-ignored `tools/pitwall/data/`) until the terms are confirmed in writing.
Pit Wall goes public only with a cleared source. The Race Desk is JP's own content and can go
public whenever it is ready.

**To do in Phase 0:**
1. Allow `openf1.org` and `api.openf1.org` in this environment's network settings (JP approves).
2. Read OpenF1's docs, terms, rate limits and the 2026 field list (including what replaced DRS).
3. JP writes to OpenF1 (I draft): can a site with affiliate links store and show historical data;
   is there a commercial or paid tier; attribution wording.
4. Provider survey for live (Phase 6), no commitments: Sportradar, Hyprace, any OpenF1 paid
   tier, and Formula 1's own data licensing. For each: fields, latency, push vs poll, price,
   redistribution rights, caching, attribution. Written up as a comparison for JP.

---

## 3. Architecture

### 3.1 One data format: the JP Session Format (JPSF)

Everything Pit Wall shows comes from a stream of time-stamped **events** in one internal format,
whatever the source. Provider adapters translate their data into these events; the interface
never reads a provider's own format.

```
session      id, season, round, event, circuit id (→ data/trackmap), type
             (FP1/FP2/FP3/SQ/Sprint/Q/Race), scheduled times, total laps or time limit
driver       number, code, name, team, colour (from grid data, checked against the feed)
event        { id, kind, t_source, t_received, session, driver?, data, provenance }
  kind:      timing_line   lap, position, gap_leader, interval, last/best lap, sectors
                           (time + provider's PB / session-best flags), in pit, retired
             position_xy   x, y, z in F1 timing coordinates
             car_data      speed, throttle, brake, gear, rpm, and whatever 2026 channels
                           the feed actually provides (no DRS unless the feed sends it)
             stint         stint no, compound, laps, tyre age at start
             pit           entry, exit, lane time, stop time (only if the feed gives it)
             race_control  category, flag, scope, lap, driver/sector, full text
             weather       air, track, humidity, wind speed/direction, rain, measured_at
             session_state status, lap count, clock, track status
provenance   provider, mode (live | historical | simulated | estimated), received_at
```

Rules built into the format:
- Missing values are `null`, never 0; the interface shows "–" or "Not available".
- Gap to leader and interval are separate fields, both taken from the provider. Pit Wall
  computes nothing the provider already supplies; anything it does compute is marked
  `estimated` with its method.
- Sector colours only from the provider's own PB / session-best flags, never from "fastest
  visible so far".

### 3.2 The session store (browser)

One small module (`js/pitwall/store.js`) holds the session state:
- takes events in any order, drops duplicates by `id`, never lets an older event overwrite a
  newer one for the same driver and field;
- answers "state at time t" for the whole field;
- tracks freshness **per stream** (timing, positions, telemetry, race control, weather):
  LIVE / DELAYED / STALE / DISCONNECTED / HISTORICAL / SIMULATED;
- panels subscribe to the parts they show and redraw only when those change.

**Replay** feeds the store from files and a clock (play, pause, speed, seek, rewind).
**Live** (later) feeds the same store from an adapter. The panels cannot tell the
difference except by the provenance label, which is what lets historical and live share
every component.

### 3.3 Historical files

`tools/pitwall/ingest.py <session>` (Python, like the other builders):
1. fetches a completed session from the provider, keeps the raw responses (for audit);
2. validates every record against the schema, rejects malformed ones, flags impossible values
   (lap under a physical minimum, speed over 400 km/h, positions off the circuit, time going
   backwards) and writes them to a data-quality report instead of using them;
3. converts to JPSF events and writes them in one-minute chunks plus keyframes (full state
   every minute) so seeking does not replay a whole race; telemetry per driver per lap, loaded
   only when a driver is opened;
4. checks the final classification against the official result (f1db, CC BY 4.0, already used
   by the site) and fails if they disagree.

Rough size: 22 cars × ~4 samples/s × 2 h ≈ 600k position samples per race, so chunking and
compact number encoding matter. To measure on the first real session.

### 3.4 Race Desk (JP's phone)

- `netlify/functions/race-desk.mjs`: publish, edit, delete; posts stored in **Netlify Blobs**.
- Login: one password JP sets as a Netlify environment secret (never in the code or repo);
  the function issues a signed, short-lived session token; failed attempts are rate-limited;
  HTTPS only.
- `pit-wall/desk/` (noindex, not in the sitemap): a phone-first editor. Write, attach to a
  lap or a driver, publish, edit, remove.
- Pit Wall reads published posts from a public read-only endpoint every ~20 seconds during a
  session (and once for a replay). Every post is labelled as JP's, kept in its own panel, and
  never mixed into timing or race control.
- Posts are archived per session, so a replay shows JP's notes at the moment he wrote them.

### 3.5 Live (later, Phase 6)

Live feeds push data (websocket or similar). Netlify Functions are short-lived, so live needs
one small always-on relay that holds the provider connection and its credentials, converts to
JPSF and fans out to browsers. Which host depends on the provider chosen. Nothing about it is
built until a provider is licensed.

---

## 4. The command centre (interface)

URL: `/pit-wall/` (session picker) and `/pit-wall/<season>/<round>-<session>/`.
Desktop-first, dense, dark charcoal with gold and red; usable on a phone (panels stack, the
leaderboard and map first).

Panels, each with its own freshness label:
1. **Session header**: season, Grand Prix, circuit, session, status, lap x/y or clock, track
   status, last update and its age, mode (HISTORICAL now).
2. **Timing tower**: position, number/code, team colour bar, gap, interval, last lap, best lap,
   S1-S3 with provider flags, tyre and age, pit count, status (PIT, OUT, RET).
3. **Track map**: the existing trace, sector boundaries, start/finish, cars from real position
   data only (a car with no fresh position is shown as "no position", not moved), zoom/pan/
   reset, click a car to select it everywhere.
4. **Race control**: chronological, deduplicated, category badges with text (never colour
   alone).
5. **Tyres and pits**: stint bars per driver, pit history, lane time vs stop time kept apart.
6. **Weather**: track measurements with their time; any forecast labelled as a forecast.
7. **Driver panel**: selected driver's timing, stint, telemetry (Phase 3).
8. **Race Desk**: JP's posts.
9. **Replay bar**: play, pause, speed, scrub, jump to lap, jump to race-control moments.

**Conflict to settle first:** the site has a standing rule, "no lap times anywhere". A timing
tower is made of lap times, gaps and sector times. Pit Wall cannot work without them, so JP
needs to decide whether the rule covers official session timing or only his own onboard laps.
---

## 5. Order of work

Each phase ends with real data checked, not just a screen that looks right.

**Phase 0 — Foundations (no public change)**
- Network access to OpenF1; read terms; JP's letter to OpenF1; start the provider survey.
- Rename the onboard strip: `js/onboard-pitwall.js` becomes `js/onboard-lapdata.js`, classes
  `cg-pw-*` become `cg-ld-*`. Internal only; no visible text says "pit wall" today.
- Write the JPSF spec and its schema; `store.js` with unit tests (ordering, duplicates,
  freshness).
- `ingest.py` for one completed 2026 race, cached under `tools/pitwall/data/` (not served, not committed);
  validation report; classification check against f1db.
- Prove the map: plot one real lap of positions on `data/trackmap/<id>.json`.
- Factor the map geometry out of `js/track-map.js` into a shared module; circuit guides
  unchanged (site_check and a visual diff confirm it).

**Phase 1 — Replay command centre (preview only)**
- Session header, timing tower, race control, weather, tyres/pits, replay bar, running from the
  stored race through the store.
- Tests: final order equals the official result; gaps and intervals equal the provider's at
  sampled moments; pit counts equal the official pit list; race-control order and no
  duplicates.
- Preview served locally or on a Netlify branch deploy, never linked from the site.

**Phase 2 — Track map with real positions**
- Cars on the map, pit lane from real pit-lane positions, sector boundaries from real
  sector-completion positions, selection linked to the tower.

**Phase 3 — Telemetry and head-to-head**
- Speed, throttle, brake, gear, RPM traces (Chart.js); two-driver lap comparison aligned by
  distance; time gained/lost by section. Only channels the feed provides.

**Phase 4 — Race Desk** (can move earlier: it is all ours, no licence question)
- Function, Blobs, login, phone editor, read endpoint, archive. Could be public for Bahrain on
  its own page, even before timing is cleared.

**Phase 5 — Analysis layer**
- Stint and tyre analysis (degradation from real lap times, fuel and traffic effects stated as
  limits), pit-window estimates labelled with their assumptions.
- JP Intelligence Desk: JP's analysis alongside clearly labelled computed insights.
- Custom alerts: a visitor picks drivers or events (pit, fastest lap, flag); in-page and
  optional browser notifications, set and stored on the visitor's own device.
- Engineering data room: archive browser (season, event, session, driver), lap tables, compare.
- Data quality monitor: internal page with every ingest's report and stream freshness history.

**Phase 6 — Live**
- Chosen licensed provider, relay, live adapter, rate limits, reconnection and recovery tests
  against a real session. Live goes on only after it has run cleanly through practice sessions.

**Technical debt carried into later phases** (the full register, with reasons, is REVIEW-1F.md §5;
the milestones are proposals for JP to confirm when the next milestone is approved):
- Phase 2: circuit local time beside UTC (debt item 4); what remains of map label collisions, i.e. tags
  hidden in tight packs (item 5, otherwise resolved at Phase 1 closure); split the browser checks before
  adding more; tower column definitions in one place; release-build caching; test hooks out of `main.mjs`.
- Phase 3: panels keyed on the snapshot revision instead of rebuilt each frame (item 1), before charts
  join the panels; per-driver best sectors.
- Phase 6: race-control list virtualised (item 2); message-type rules for the chosen provider (item 3).
- Public release gate: no inline styles, so the CSP drops `'unsafe-inline'`; build-time import rewriting
  made robust.

**Public release gate:** Pit Wall replay goes public when (a) the data source is cleared in
writing and (b) Phase 1 and 2 tests pass on at least three different races (a normal race, a
safety-car race and a red-flag race).

---

## 6. Decisions and inputs needed from JP

1. Allow `openf1.org` and `api.openf1.org` for this environment (an approval prompt).
2. Send the letter to OpenF1 (and, in Phase 6, to providers) from his own address. Drafts from me.
3. Netlify: confirm Functions and Blobs on his plan; set the Race Desk password as an
   environment secret in the Netlify dashboard (only he can).
4. A name for the renamed onboard strip (proposal: "Lap data").
5. The "no lap times anywhere" rule: does it cover official session timing in Pit Wall?
6. First development race: proposal is a normal 2026 race at a circuit with an onboard lap,
   then a safety-car race and a red-flag race for the tests.
