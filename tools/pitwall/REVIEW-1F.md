# JP Pit Wall: Phase 1F production-readiness review

Scope: the whole private replay command centre at the end of Phase 1 (engine, packages, map, tower,
controls, driver panel, race control, session information, dev server, release build). Hosting is in
HOSTING.md. Everything here was run on this machine; nothing was deployed.

## 1. Security

| # | Finding | Severity | Status |
|---|---|---|---|
| S1 | **DNS rebinding on the dev server.** `serve.mjs` bound 127.0.0.1 but accepted any `Host` header, so a web page on another site could point its own domain at 127.0.0.1 and read the private packages through the browser of whoever was running the server. | High (private data exposure) | **Fixed.** Any Host other than `127.0.0.1:<port>` or `localhost:<port>` gets 421. |
| S2 | No security headers on the app. | Medium | **Fixed.** CSP `default-src 'none'`, scripts, styles, fonts and fetches from self only, no framing, no forms, no base; nosniff; no-referrer; same-origin resource and opener policies; noindex. The app needed no change to run under it (no inline scripts, no eval). |
| S3 | A team colour from a package went unchecked into `style="background:…"` and SVG `fill`. A malformed or hostile package could inject CSS (e.g. `url(…)` requests to another host). | Medium | **Fixed.** Colours must be `#RRGGBB` or they become neutral grey, at the renderer (`safeColour`) *and* in manifest validation. |
| S4 | The map tooltip built HTML from driver code, name and location text without escaping. | Medium | **Fixed.** Escaped. Every other panel already escaped; now one shared `esc`. |
| S5 | Chunk file names from a package index became request paths unchecked (`../`, absolute URLs). | Low (same-origin only, but no reason to trust it) | **Fixed.** Plain relative names only, checked before anything is fetched. My first version of this rule rejected the release build's hashed names; the release browser run caught it, and the rule and its test were corrected. |
| S6 | The dev server crashed on malformed percent-encoding and answered any method. | Low | **Fixed.** 404 and 405; errors are logged, never thrown. |
| S7 | Manifest driver fields (code, names, team) were not type- or length-checked. | Low | **Fixed.** Rejected at validation: all 9 real manifests pass. |
| S8 | **Real race-control texts and timing values in public test fixtures and one doc quote.** | Licensing, not code | **Fixed going forward** (synthetic fixtures). **Still in git history**: see HOSTING.md §5. |
| S9 | Secrets: none. No keys, tokens or passwords in the code or history of `tools/pitwall` (pattern scan); OpenF1 historical data needs no key. | — | Nothing to fix. |
| S10 | Dependencies: the browser app has **none** (no npm packages, no CDN, no third-party request). Node scripts use only Node's standard library. Python: numpy (adapter), PyYAML (one reference script). Playwright for browser checks only (pre-installed, never shipped). | — | Nothing to remove. |
| S11 | URL parameters (`session`, `t`, `rate`, `tab`, `sel`, `view`, `labels`, `info`, `play`): each is sanitised, allow-listed or clamped; `sel` must be a driver in the manifest; `t` is clamped to the session. | — | Confirmed. |

Tests added: `test/security.test.mjs`. It feeds script tags, event-handler attributes, quote breaks
and CSS `url()` payloads through every panel renderer, then tokenises the output the way a browser
would and allows only the tags and attributes the renderer writes. It also checks hostile manifests
and hostile package indexes. A dev-server probe (host, traversal, encodings, methods, private files)
was run by hand; results are in the 1F report.

**Outstanding security concerns**
- **No authentication exists.** Today that is correct: nothing is served beyond 127.0.0.1. Any hosted
  version needs an identity gate on the *whole* hostname (HOSTING.md §4), not a password in the app.
- `style-src 'unsafe-inline'` remains: the renderer writes team colours as inline styles. The colours
  are now strictly validated, so this is low risk. Removing it needs CSS classes per colour. Recorded as debt.
- The release build's ETag uses file size and modification time, not content. This is fine for
  content-addressed files; for the two revalidated index files a same-size rebuild within a millisecond
  would be missed. Not a security issue, but recorded.

## 2. Performance

Harness: `perf1f.cjs` (scratchpad), Chromium with CPU and network throttling. Silverstone race unless stated.

**Initial load**

| Device | Network | Ready | Transfer |
|---|---|---|---|
| Desktop 1920×1080 | local | 0.2 s | 232 KiB, 29 requests |
| Laptop 1366×768, CPU /2 | fast 4G | 0.9 s | same |
| Tablet (iPad gen 7), CPU /3 | fast 4G | 1.0 s | same |
| Phone (Pixel 7), CPU /4 | fast 4G | 1.1 s | same |
| Phone (Pixel 7), CPU /4 | slow 4G | 2.8 s (dev) / **2.4 s (release)** | 232 / 201 KiB |

Bottleneck: **round trips, not bytes.** 15 of the 29 requests are ES modules that the browser discovers
one import at a time. The release build preloads all of them from the shell.

**Seeking** (from jump to timing and positions ready): desktop cold seek median 37 ms (worst 68),
warm 17 ms, back to an earlier hour 31 ms. Phone on fast 4G: cold seek median 240 ms (worst 285), warm
18 ms (worst 106), back 81 ms. The cold cost is the network fetch of one keyframe, one core chunk and one
position chunk; rebuild from a keyframe is not the bottleneck.

**Playback at 32×, 20 s per panel, every device and every panel**: 60 fps. On the throttled phone,
99th-percentile frame 16.8 ms; at most 8 frames over 20 ms in 1,190 (tablet, driver panel); **no frame
over 50 ms and no long task anywhere.** Where the main thread goes (throttled phone, session panel, the
heaviest case): whole frame 24% of wall time, i.e. about 4 ms of the 16.7 ms budget. Of that:
engine snapshot 8%, visible panel 8% (HTML build and compare 4%), tower 3.4%, map 1.2%, timeline 0.3%,
garbage collection 1.9%.

Bottleneck found and fixed: the session model formatted its date with `toLocaleDateString` on every
frame, **even when the Session tab was hidden** (it feeds the tab's warning badge). That was the single
hottest function on the phone (3% of CPU). The formatter is now built once and the result cached. Re-measured on the same phone:
`sessionModel` 3.5% → 0.6% of CPU and the whole frame 21.3% → 18.4% (Race control tab). On the Session
tab, the re-run had 11 frames over 20 ms in 1,183 (5 before) and still none over 50 ms. That is within run-to-run
variance and is not claimed as a change either way.

Known costs, deliberately left: the visible panel rebuilds its HTML string each frame and compares it
(cheap enough at these numbers; keying it on the snapshot's revision would remove it); the engine
snapshot (8%) is the real floor.

**Memory over a full race** (lights out to flag at 32×, then a second full pass; desktop and throttled phone):
JS heap stays between 6 and 11 MiB with **no growth between passes**; event listeners constant at 174;
replay caches at their limits (8 core files, 24 position chunks) throughout; 471 files fetched over two
passes, which is the expected number. DOM nodes track the race-control list: desktop 1.8k → 3.3k, phone
up to 5k (transient 7.8k before collection) and back to 2.2k on the second pass. **No leak.** The phone
figure is higher because race control renders every message so far; it is bounded by the session's
message count (the largest we hold is 250, Silverstone). This is the first thing to virtualise if sessions with
far more messages appear.

**Release build vs dev server** (phone, slow 4G): repeat visit 1.8 s / 127 KiB → **0.6 s / 1 KiB**; seek
to a new hour 117 → 64 KiB.

## 3. Visual review

Reviewed as one product at 1920, 1600, 1440 and 1366 px, on a tablet in landscape (1180×820) and
portrait (820×1180), and on two phones (Pixel 7, iPhone 13). Covered: race, qualifying, before the
start, finished, red flag, loading, an unknown session, withheld locations. Tablets had not been
reviewed in 1C to 1E.

**Changed (small, each fixing a defect seen on screen)**
1. **The header showed the previous moment while a new one loaded** (flag, lap, race time). The map, tower
   and panels correctly showed nothing. This was an accuracy bug, not a cosmetic one. The header now waits
   with dashes like everything else, and the browser check for loading after a jump now covers the header
   (the 1E check did not, which is how this got through).
2. The progress line ("Lap N of M · mm:ss since start") was cut off on desktop, laptop and tablet. It now
   fits, and the full text is on hover. My first fix let the time block grow with its text. The timeline
   check then failed, because the timeline changed length whenever the text did, so it would move under a
   dragging finger. That was a defect I had introduced. The block now has a fixed width that fits the normal
   line; rare longer lines (a suspended race) are cut off with the full text on hover.
3. Tablet landscape: the tower's tyre-age column was clipped ("2:" for 22). It is now wide enough.
4. Laptop with panels open: "Hide panels" overlapped the map's "Labels" button. The map tools now wrap first.
5. An unknown session kept the title "Loading session…" under the error banner. It now says "Session not available".
6. Qualifying driver panel: an unlabelled "Best" time stood next to a faster "Best lap" time. Both were correct (the Q2 best,
   and the best over all segments), but two unqualified "best" labels invite a misreading. They now read
   "Q2 best" and "Best lap, all segments".

Checked and found correct, though it looked wrong: Silverstone's final laps read far slower than the laps
before them. Race control has the safety car out for those laps, so these are real safety-car laps.

**Proposed, not made (these change layout or content; they need JP's decision)**
- **P1, phones with short screens** (iPhone 13 in Safari, 664 px of viewport): the header and map fill the
  screen, so after tapping "Race control" the panel begins below the fold and only the tab bar is visible.
  Options: (a) a compact phone header (event name and the flag/lap/time on one line; circuit and date
  move to the Session tab); (b) tapping a tab scrolls the panel into view (the map scrolls away); (c) both.
  I recommend (a).
- **P2, laptop and tablet with panels open**: the map is squeezed to about a quarter of the width while the
  tower keeps every column. Option: when the panels are open below 1440 px, the tower drops INT and LAP
  (both stay in the driver panel), giving the map about 110 px.
- **P3, map label collisions** in dense moments (cars nose to tail, the "PIT LANE" caption): a label-placement
  pass that nudges overlapping tags apart. This is a substantial change to the map, so it should be its own task.
- **P4**: long names truncate in the driver header on tablets ("Lewis Hamilt…"). Option: drop to the
  family name only when space is short.

## 4. What the tests establish, and what they do not

**Unit suite: 332 tests** (`node --test tools/pitwall/test/*.test.mjs`)
- `unit` (42), `sessions` (21): the JPSF validator and the store's rules, on invented data: laps, gaps,
  sectors, stints, pit stops, qualifying segments and clocks, red flags, practice clocks.
- `openf1` (38): the adapter and store on the **real sessions**, checked against f1db's published results
  (positions, laps, fastest laps, pit counts). This is the only external check of correctness.
- `causal` (1, many moments): for real sessions, the snapshot at time T built from only the events
  available by T equals the full-session snapshot at T, so no view can show the future.
- `replay` (16): chunked replay equals the whole session at every sampled moment, across chunk
  boundaries, seeks, rewinds and compaction.
- `location` (17): pit-lane geometry and location derivation, on an invented circuit and the real sessions.
- `view` (20), `panels` (11), `racecontrol` (4): the presentation models show the engine's values as they
  are; derived values are labelled as derived; missing streams are reported rather than hidden.
- `security` (5): hostile input never becomes markup, style, attribute or a request path.

**Browser checks: 34 check points producing 49 results** (`test/app.check.mjs`, real Chromium, real
sessions). These compare what is on screen with the engine at the same moment: playback frame by frame,
seeks across chunks, a real pit stop every 0.5 s, the São Paulo red flag, Monaco qualifying's red flag with
cars held in the pit lane, loading (no stale cars, tower, panels or header), a retirement, the finish,
Hungary's withheld locations, every speed without downloading a file twice, timeline mouse, drag and
keyboard, driver selection from map, tower and race control, race control at 7 moments under every filter,
session information, positions failing to load, and laptop and phone layouts. **The same checks pass on
the dev server and on the release build.**

**Not tested, or only partly**
- **Real devices.** Phones and tablets are emulated (viewport, touch, CPU throttle). No real iPhone, Safari or
  Firefox run; all browser checks are Chromium. WebKit-specific layout (e.g. `dvh`, sticky) is unverified.
- **Accessibility**: no screen-reader or contrast audit; keyboard use is checked only for the timeline and Escape.
- **Touch gestures** (pinch on the map, drag on the timeline with a finger) are not exercised.
- **A hosted deployment**: the release layout is tested on a local server that emulates the rules, not on a CDN.
- **Sessions we do not hold**: sprint races, wet races with intermediate tyres, a race that finishes under
  the safety car, a session with no race-control stream at all (tested only with synthetic data).
- **Very long sessions**: memory is measured on a 1 h 45 min race; a 3-hour suspended race is not measured.
- **Live data**: no code for it exists yet; only the format (JPSF `mode: live`) anticipates it.

## 5. Technical debt

- Inline team colours keep `style-src 'unsafe-inline'` in the CSP (see §1).
- The visible panel rebuilds its HTML every frame and compares strings; it should key on snapshot revision.
- The race-control list is not virtualised (DOM grows with the message count).
- Message types for non-flag messages come from keyword rules in the adapter; a reworded message could be
  grouped differently (the original text is always shown).
- Circuit local time is not in the data, so message texts with local times stand next to UTC unconverted.
- Map label placement has no collision handling (P3).
- The browser checks live in one 700-line script; failures are reported as text, not per-test.
- `build_release.mjs` rewrites imports with a regular expression; it throws when something it expects
  is missing, but a new import form (dynamic `import()`) would need handling.
- The release build rebuilds every Brotli file each time (about 3 minutes for 9 sessions); it could skip
  unchanged content.
