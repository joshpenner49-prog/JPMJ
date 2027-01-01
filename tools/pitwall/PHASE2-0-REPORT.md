# Phase 2.0 (groundwork): completion report

**Status: approved and closed by JP on 1 January 2027** (see §11). Originally written for JP's review. Phase 2.0 only: no engine change, no JPSF change, no data-format change, nothing
deployed, launch and live-site branches untouched. **Phase 2A has not started and will not start
without your approval.**

Branch `claude/redesign-phase-1-rhd0hg`, on top of 261437e (PHASE2-PLAN.md).

## Summary

| Deliverable | Acceptance criterion | Result |
|---|---|---|
| 1. Snapshot comparison harness | Zero differences on all 9 sessions | **Met**: 0 differences (§1.5) |
| | Identical result when run twice | **Met**: same run digest (§1.5) |
| | Catches every planted defect | **Met, with one qualification**: 15 of 15 detected overall. One defect (M8) cannot occur in the held data and is caught only by the invented session (§1.4) |
| | Frozen baseline verified and unchanged | **Met**: verified against git before and after every run (§1.1) |
| | Public synthetic version in the unit suite | **Met** |
| 2. Browser checks split | Same 53 results, same names, dev and release; old command works | **Met** (§2) |
| 3. Test hooks in their own module | Unchanged; still in the release build | **Met** (§3) |
| 4. Tower columns defined once | Screenshots pixel-identical at every layout, or explained | **Met**: tower pixels identical in all 84 captures; all 27 differences elsewhere on the page investigated and explained (§4) |
| 5. Release-build cache | Byte-identical output; only changed files recompressed; damage rebuilt | **Met** (§5) |
| Overall | No change in `src/` | **Met** |
| | 342+ unit tests | **Met**: 343 of 343 |
| | No performance regression | **Met** (§6) |
| | `check_public` clean, nothing under `data/` committed, launch/live branches untouched | **Met** (§7) |

Two findings you should know about, neither introduced by 2.0 and neither changed by it (2.0 changes no
behaviour):
- **M8 is an equivalent mutant on the held data** (§1.4): no held session contains the situation it
  breaks, so no comparison against held data could ever catch it. This is a real limit of any
  replay-based harness, now documented, and the reason the invented session exists.
- **Map label placement depends on history** (§4.3): the same moment can show a car's tag on a different
  side depending on what happened before. Recorded as debt for 2F in REVIEW-1F.md §5.

---

## 1. Snapshot comparison harness (the main deliverable)

Full description in `HARNESS.md`. Files: `test/harness/` (baseline, moments, canon, run, selftest,
synthetic), `test/harness.synthetic.test.mjs`.

### 1.1 Condition 1: integrity of the frozen baseline

The baseline is `tools/pitwall/src/` and `tools/pitwall/app/view/` exactly as committed in
a2346014db314194e9fd297bf85ea27740006a38 (the Phase 1 closure): 16 files, extracted with `git archive`
into `data/harness/baseline-a234601/` (private) and made read-only.

How it is verified (by `verifyBaseline()`, at the start and end of every harness run and self-test):
1. the commit resolves to that exact full hash;
2. the extracted file set equals git's file list for those paths at that commit, no more and no fewer;
3. each file's git blob id, computed from its bytes, equals the id git records for it. This is git's own
   content hash, so a one-byte change is detected.

Digest of the path and blob list, recorded in every report:
`2637ba77086cf4f676ab550d82a4eee7e34e5ede439a9c0a425f6854d4d84979`.

Record during 2.0: every harness run (quick runs, every mutant run of the self-test and both full
runs) verified the baseline before and after: 16 files, the same digest, no problems. The baseline directory was never written to
after extraction. The working branch still contains a234601 unchanged (git objects are immutable).

### 1.2 What it compares

At every moment, for the baseline engine against the candidate (working tree), separately loaded:
every field of the snapshot plus the view models the screen is drawn from (tower cells for every row,
the driver panel for every driver, race control under every filter and with a selected car, the
session panel), in three comparisons:
- **whole**: baseline vs candidate, all events ingested;
- **chunked**: baseline vs candidate through the replay source over the session package (what the
  browser runs: keyframes, chunks, compaction), in a forward sweep and in 1,500 seeded random jumps;
- **package**: candidate chunked vs candidate whole (the 1A guarantee).

Nothing is excluded. The comparison is stricter than JSON (NaN, Infinity, -0 and undefined are
distinct; key order is ignored; array order is kept).

### 1.3 Moments

Chosen from the events and the baseline's thresholds only, never from the engine under test: every
change moment of every non-position fact at b − 1 ms, b and b + 1 ms (events, sector and lap reveals,
pit entry and exit, freshness limits); every boundary where a car's position state can change
(exhaustive); 5,000 sampled positions; a 1 s grid; 2,000 seeded random moments.

Full-run moments per session (FULL mode):

| Session | Moments | Session | Moments | Session | Moments |
|---|---|---|---|---|---|
| 11295 | 57,271 | 11317 | 46,602 | 11342 | 311,881 |
| 11311 | 46,211 | 11321 | 105,536 | 7787 | 193,766 |
| 11316 | 56,578 | 11326 | 239,603 | 9636 | 200,820 |

In total 1,258,268 moments, each compared in every section, plus 1,500 jumps per session.

### 1.4 Condition 2: planted defects

Each defect is planted in a temporary copy of the engine (never in `src/`; `git status` of `src/` is
checked empty before and after), and the harness runs against it in quick mode on the sessions where
the behaviour occurs, and on the invented session. A mutation must match exactly one place in its file,
so it cannot silently test nothing. (That guard fired once during 2.0: M13's text matched two clock
functions. It was made unambiguous and re-run.)

"Differences" counts differing (moment, section) pairs in the quick run. Every defect also produced
differences on the invented session.

| # | Where | What was changed | Why it is a genuine regression | Held data | Invented | Differences (held) |
|---|---|---|---|---|---|---|
| M1 | store | Lap time revealed when `end <= T + 1` | Shows a lap time 1 ms before anyone could know it: the smallest possible leak from the future | **Detected** | Detected | 128 (whole, chunked, jumps) |
| M2 | store | Sector revealed when `cum - 1 <= T` | The same causality breach for sectors and the purple/green marks that depend on them | **Detected** | Detected | 304 |
| M3 | store | Gap stale after 31 s instead of 30 s | For one second an out-of-date gap is presented as current, against JPSF's freshness rule | **Detected** | Detected | 2,144 |
| M4 | store | Position fresh while `age < 1.5 s` instead of `<=` | The map labels a car's position differently from the rule, exactly at the limit | **Detected** | Detected | 101,848 |
| M5 | store | The sixth race-control message removed | An official message silently disappears; every filter after it is wrong | **Detected** | Detected | 19,590 |
| M6 | store | Tower's final tie-break (car number) reversed | Cars without a position (before the first timing) are listed in a different order | **Detected** | Detected | 80 |
| M7 | store | Compaction deletes one value too many | After memory compaction in playback, current facts (status, weather, order) vanish: playback differs from seeking. Only the chunked path can see it | **Detected** | Detected | 120,758 (chunked and package only, as expected) |
| M8 | store | `!last.deleted` removed from the session-best mark | A lap the stewards deleted could be shown purple | **Not detected** (see below) | Detected | 0 |
| M8b | store | Deleted laps allowed to set the session-best time | The purple benchmark comes from a deleted lap; every other car's purple mark is then wrong | **Detected**, in Hungary 2026 only | Detected | 36,428 |
| M9 | view | Gaps to hundredths instead of thousandths | Displayed precision silently changes (view model only; engine unchanged) | **Detected** | Detected | 74,468 |
| M10 | view | Stewards filter drops investigations | A filter hides official messages it should show | **Detected** | Detected | 35,428 |
| M11 | store | "Not known" (null) becomes NaN | JSON would print NaN as null and hide it; code testing `=== null` treats it as known. Tests the comparison's strictness | **Detected** | Detected | 8,828 |
| M12 | replay | Keyframe rebuild drops weather | After a jump, weather is blank until the next reading. Only jumps can see it | **Detected** | Detected | 145 (jumps only, as expected) |
| M13 | view | Clock seconds rounded instead of truncated | The session clock runs half a second early | **Detected** | Detected | 4,694 |
| M14 | store | Pit stop completes when `exit_t < T` instead of `<=` | At the exact exit moment the car is still shown in the lane: off by one at a fact's own time | **Detected** | Detected | 32 |

Result: **15 of 15 detected overall; 14 of 15 on the held sessions; 15 of 15 on the invented session.**
The invented-session column reflects the final invented data (re-verified after the change in §8).

Each defect surfaced in the comparison that should see it: M7 only in the chunked and package paths,
M12 only after jumps, M1 and M2 with exactly 1 ms of lead. So the harness is sensitive to single
milliseconds and to path-specific faults, not only to broad changes. M1 and M2 were re-run by accident
later (§8) and gave exactly the same counts.

**M8, investigated.** The defect changes the display only when a driver's latest lap is known to be
deleted *and* its time equals the session best among valid laps. Evidence, all preserved in
`data/phase2-0/investigation/`:
- deleted laps sharing any valid lap's exact time, per session: 0 in eight sessions, 1 in 11342
  (`m8.out`);
- moments where a deleted latest lap, once its deletion is known, equals the valid session best
  (checked at the deletion time and at the end of the window in which it is the latest lap): 0 in all
  nine sessions (`m8-exact.out`). A first version of this check wrongly counted moments before the
  deletion was known (when the store rightly treats the lap as valid) and reported 3 candidates; this
  was corrected, not hidden;
- M8 run against all nine held sessions in FULL mode (the same 1,271,768 comparisons as the full
  runs): 0 differences, and its run digest is identical to the correct engine's
  (`abb79db4…`). On every held session the defective engine's output is byte-for-byte the same
  (`data/harness/reports/M8-full.json`).

So on this data M8 is an *equivalent mutant*: no replay-based comparison against held data could catch
it, however thorough. Responses:
1. the invented session contains exactly that situation (car 2's lap 2, 88.4 s and deleted, equals
   car 1's best), and detects M8;
2. M8b plants a related but distinct defect (deleted laps counted for the session-best time). It was
   first pointed at two sessions where its trigger is also absent, and was missed. I then checked all
   sessions for its trigger (a deleted lap faster than every valid lap set by the time it was deleted):
   it occurs once, in Hungary 2026 (11342). Re-run there, it was detected. Both steps are in this report
   rather than hidden.

The lesson is in HARNESS.md §8: the harness guards only what the data exercises, and the invented
session must grow when new rare situations are identified.

### 1.5 Full runs: zero differences, deterministic

Two complete FULL runs of all nine sessions, with no reduced coverage and an empty allowlist. Run 1
took 04:21 to 06:08 UTC; run 2, 06:18 to 08:00 (sessions started longest-first so it would fit its time
slot; results are sorted by session before the digest, so order does not affect it).

| Session | Moments | Jumps | Differences run 1 | Differences run 2 | Seconds (1 / 2) | Output digest equal across runs |
|---|---|---|---|---|---|---|
| 11295 | 57,271 | 1,500 | 0 | 0 | 938 / 836 | yes |
| 11311 | 46,211 | 1,500 | 0 | 0 | 684 / 572 | yes |
| 11316 | 56,578 | 1,500 | 0 | 0 | 794 / 709 | yes |
| 11317 | 46,602 | 1,500 | 0 | 0 | 613 / 482 | yes |
| 11321 | 105,536 | 1,500 | 0 | 0 | 1191 / 1285 | yes |
| 11326 | 239,603 | 1,500 | 0 | 0 | 5702 / 5966 | yes |
| 11342 | 311,881 | 1,500 | 0 | 0 | 4654 / 4941 | yes |
| 7787 | 193,766 | 1,500 | 0 | 0 | 2961 / 3096 | yes |
| 9636 | 200,820 | 1,500 | 0 | 0 | 3447 / 3613 | yes |

Both runs: **1,271,768 comparisons of the full output (1,258,268 moments and 13,500 jumps), 0
differences, 0 sessions failed to run, 0 moments not ready after a seek, 0 allowlist entries.**
Baseline verified unchanged before and after each run.

**Determinism.** Run digest, identical in both runs:
`abb79db432971bfbc33553f3a29639642326738dfb5e88648d3e7fc905a6fb93`. For every session, the digest of everything the candidate produced is identical
in both runs, and so is the baseline's. The candidate's digest also equals the baseline's in every
session: the outputs are byte-for-byte the same, not merely free of reported differences.

Raw reports: `data/harness/reports/full-1.json`, `full-2.json` and their logs (private).

### 1.6 Public synthetic version

`test/harness.synthetic.test.mjs` (in the unit suite) builds the invented race (invented drivers and
times, no OpenF1 data), packs it with the baseline's own package writer and compares baseline against
candidate on about 14,000 moments. It skips itself when the baseline commit is not in the checkout.

## 2. Browser checks split

`test/browser/`: `lib.mjs` (shared set-up), 24 modules in `checks/` (one per section, in the original
order), `run.mjs` (runs all or `--only`, lists with `--list`, isolates each module, writes
`results.json` plus a per-module `report.json`). `test/app.check.mjs` is now a two-line wrapper; the old
command works unchanged. The section bodies were moved, not rewritten: a script confirmed every moved
line is identical to the original.

| Run | Dev server | Release build |
|---|---|---|
| Original single script (kept for comparison, not committed) | 53/53 | 53/53 |
| New modular runner | 53/53 | 53/53 |

The four lists of check names and results are identical and in the same order. The only textual
difference is the measured playback rate printed inside two check names ("replay ran at 15.8×" vs
"15.9×"), which varies from run to run.

## 3. Test hooks

`app/test-hooks.mjs` exports `installTestHooks(ctx)`. The hook code is the original, with references
going through the context object (verified: stripping the `ctx.` prefix gives the original text).
`main.mjs` passes live getters for `src` and `map`. The release build contains the module (content-hashed
app directory), and all 53 checks, which drive the app through these hooks, pass on dev and release.
Whether a hosted build should carry them is for Phase 2I, as planned.

## 4. Tower columns defined once (condition 3: every screenshot difference investigated)

`app/view/tower-columns.mjs` lists the 13 columns (key, header, cell class). `tower.mjs` builds the
header and the rows from that list and sets the grid template once. The CSS now sets only the widths
per layout (`--w-pos` ... `--w-pit`); an empty width removes the column at that layout. There is no
other list of columns.

### 4.1 Method

- 21 layouts: phones (320, SE, 13, 13 in qualifying, Pixel 7), tablets (iPad mini, 834 with panels),
  laptops (1024, 1280, open and closed, race and qualifying), desktops (1600, 1920, a second race) and
  2560 wide. Race and qualifying moments at device scale 1, reduced motion, full page.
- The **committed** `main.mjs`, `tower.mjs` and `pitwall.css` were temporarily restored (checked
  identical to HEAD), captured **4 times**, then the changed files were put back (checked byte-identical)
  and captured **4 times**. One layout that showed a rare variant was captured 8 more times from the
  committed code.
- `test/visual/classify.py` compares every changed-code capture with the first committed capture,
  pixel for pixel with **no tolerance**, locates each differing region on the page from recorded element
  boxes, and classifies it. Inside the tower, any difference fails. Outside, a difference is explained
  only with evidence (the same pixels produced by the unchanged code in a repeat capture, or the map
  shown to match a capture of the unchanged code with the same label slots); otherwise it fails or is
  reported "unverified".
- Also compared: the computed grid tracks of the tower and the position and size of the tower, header,
  map, side panel, controls and mode badge.

### 4.2 Results

- **Tower: pixel-identical in all 84 changed-code captures** (21 layouts × 4). Grid tracks identical
  in every capture. Layout boxes identical in every capture.
- 27 regions differed elsewhere on the page, across 4 × 21 captures. Every one was investigated:

| Kind | Regions | Size | Where | Investigation and evidence |
|---|---|---|---|---|
| Control bar antialiasing | 15 | 2–4 px each, at most 2/255 | iPhone 13 qualifying: the fixed control bar drawn over the bottom of the tower's box | The same pixels occur in a repeat capture of the unchanged code. The control bar is not part of the tower (it overlays it on phones), so it is masked out of the tower-identical test and checked separately |
| Mode badge border antialiasing | 5 | 3 px, at most 2/255 | Top-right corner of the semi-transparent "Replay" badge on phones and tablets | The same pixels occur in a repeat capture of the unchanged code; this corner alternates between two values run to run |
| Flag chip border | 6 | 1 px, at most 2/255 | One pixel of the "Green" flag chip's border at 1024 and 1280 | The unchanged code produced exactly this pixel in 1 of 4 captures at 1280 and 1 of 12 at 1024, so it is not caused by the change. Because it appeared more often in the changed-code captures (6 of 8), I checked further: the chip's geometry is identical in both versions to 4 decimal places (it sits at a fractional position, x 977.78, y 8.5, which makes its edge sensitive to rasterisation), and 10 further interleaved captures of each version at both sizes were all pixel-identical, with no variant in either. The difference in rate did not reproduce |
| Map tag slots | 1 | 4,128 px | Map, 1600 qualifying with panels open | Several tags sat on the other side of their cars. The map is pixel-identical to capture 2 of the unchanged code, which has exactly the same slots. Pre-existing behaviour, not caused by 2.0 (§4.3) |

No difference was waived without evidence: classification requires pixel-exact reproduction by the
unchanged code, and no region was left unverified.

### 4.3 Finding: map label placement depends on history (pre-existing)

Repeat captures of the *unchanged* code at the same moment and size showed car tags on different sides
in 2 of 21 layouts (1600 and 1280, qualifying). Cause: to avoid flicker, the label pass keeps a tag in
its previous slot while nothing covers it, so the result depends on earlier placements (for example
whether the first placement ran before or after the panels opened and resized the map). Car positions
are never affected, only which side of its car a tag sits. The capture tool now opens panels through
the URL, which removes most of the variation. Not changed in 2.0 (behaviour change, out of scope);
recorded as debt for 2F, where you approved tight-pack labelling provided car positions stay
authoritative.

## 5. Release-build compression cache

`build_release.mjs` caches each Brotli and gzip output in `data/release-cache/` (private), keyed by
sha256 of codec settings and input bytes. Every cached entry is verified by decompressing and comparing
with the input before use; a damaged entry is recompressed. Writes are atomic. `--no-cache` disables it.

| Test | Time | Cache | Output vs reference build (all 8,374 files) |
|---|---|---|---|
| `--no-cache` (reference) | 171.8 s | not used | reference |
| Cold cache | 176 s | 5,580 new | byte-identical |
| Warm cache | 10.7 s | 5,588 reused | byte-identical |
| One CSS file changed | — | 4 new (CSS and index.html, br and gz) | byte-identical to a `--no-cache` build of the same tree |
| Two entries damaged (truncated; one byte flipped) | — | 2 detected and rebuilt | byte-identical |

(Comparison excludes only release.json's build timestamp.) Final build for the checks: 1.4 s, all
reused.

## 6. Performance

`test/perf.check.cjs play` (the 1F measurement: 32× playback, 20 s per panel, Chromium CPU throttling),
alternating 3 runs of the committed code with 3 runs of the changed code. fps and frames over 20 ms:

| Profile | Panel | Committed 1 | Committed 2 | Committed 3 | Changed 1 | Changed 2 | Changed 3 |
|---|---|---|---|---|---|---|---|
| Desktop 1920x1080 | rc | 60 / 0 | 60 / 0 | 60 / 0 | 60 / 0 | 60 / 0 | 60 / 0 |
| Desktop 1920x1080 | driver | 60 / 0 | 60 / 0 | 60 / 0 | 60 / 0 | 60 / 0 | 60 / 0 |
| Desktop 1920x1080 | session | 60 / 0 | 60 / 0 | 60 / 0 | 60 / 0 | 60 / 0 | 60 / 0 |
| Laptop 1366x768, CPU /2 | rc | 60 / 0 | 60 / 0 | 60 / 1 | 60 / 0 | 60 / 0 | 60 / 0 |
| Laptop 1366x768, CPU /2 | driver | 60 / 0 | 60 / 1 | 60 / 0 | 60 / 0 | 60 / 0 | 60 / 0 |
| Laptop 1366x768, CPU /2 | session | 60 / 0 | 60 / 0 | 60 / 0 | 60 / 0 | 60 / 0 | 60 / 0 |
| Tablet iPad gen 7, CPU /3 | rc | 60 / 0 | 60 / 0 | 60 / 0 | 60 / 0 | 60 / 0 | 60 / 1 |
| Tablet iPad gen 7, CPU /3 | driver | 60 / 0 | 60 / 0 | 60 / 1 | 60 / 0 | 60 / 0 | 60 / 0 |
| Tablet iPad gen 7, CPU /3 | session | 60 / 0 | 60 / 0 | 60 / 1 | 59 / 21 | 60 / 0 | 60 / 0 |
| Phone Pixel 7, CPU /4 | rc | 60 / 0 | 60 / 2 | 60 / 1 | 60 / 1 | 60 / 0 | 60 / 1 |
| Phone Pixel 7, CPU /4 | driver | 60 / 4 | 60 / 0 | 60 / 2 | 60 / 1 | 60 / 2 | 60 / 1 |
| Phone Pixel 7, CPU /4 | session | 58 / 37 | 59 / 11 | 59 / 13 | 60 / 9 | 60 / 2 | 60 / 9 |
| Phone Pixel 7, CPU /4 | timing | 60 / 5 | 60 / 1 | 60 / 2 | 60 / 4 | 60 / 1 | 60 / 0 |

Each cell: fps / frames over 20 ms (of about 1,190). No long task in any run; one frame over 50 ms in all six runs (50.1 ms, committed run 1, Pixel 7 Session tab).

No regression. Both versions hold 60 fps in nearly every case. The Pixel 7 Session tab, the slowest case
in 1F (58 fps), was 58–59 fps on the committed code and 60 fps on the changed code in these runs: run to
run noise, not an improvement claim. One changed-code run showed 59 fps with 21 slow frames on the iPad
Session tab; the next two runs gave 60 fps with 0. The committed code gave 0–1 on that tab, so a rare
hitch on that profile cannot be ruled out. The change touches only the tower's construction (once per
session) and CSS variables; per-frame code is unchanged.

## 7. Verification and safeguards

- Unit suite: 343 of 343 (342 before 2.0, plus the synthetic harness test).
- `git diff` of `src/`: empty. JPSF.md: unchanged. No data format changed.
- `check_public.py` clean on the commit and on `origin/redesign/premium..HEAD`; `data/` staged: 0.
- Launch branch `claude/f1-academy-phase-1` (bbb8d65) and live branch `redesign/premium` (493d3a4):
  not touched. The scheduled launch task was not touched.
- Nothing deployed; no OpenF1 data, derived data or geometry published. Harness reports, the baseline,
  mutant copies, screenshots and the release cache are all under git-ignored `data/` or in the
  session's private scratch space.

## 8. Incidents during the work

- The first full self-test stopped at M13 because its mutation text matched two places (the
  exactly-once guard working as intended). It was fixed and the remaining mutants were re-run.
- While drafting this report I accidentally started the self-test a second time (importing its module
  runs it). I stopped it within two minutes, and only its processes. M1 and M2 had completed again with
  counts identical to their first runs. Leftover mutant copies were deleted. The full harness run in
  progress was unaffected (its candidate is the working tree, not a mutant copy).
- `check_public.py` flagged five strings in my invented session (`synthetic.mjs`): two lap times and
  three race-control phrases I had written coincided exactly with values in the held data. They were
  generic, but the rule is that no real-data value appears in the repository, so I changed the invented
  data rather than ask for an exception: invented sector times now have at most one decimal, and the
  messages quote no times and name invented sectors and turns. A first attempt (nudging the decimals)
  still collided and was replaced. Because the invented session changed, I re-ran it on the unchanged
  engine (0 differences, 13,920 moments, 0 events rejected by the baseline) and re-ran all 15 planted
  defects against it (`selftest.mjs --synthetic-only`): 15 of 15 detected. The held-session results
  are unaffected (they do not use the invented session).
- The self-test now runs only when executed directly, so importing it (the cause of the accidental run
  below) can no longer start it.
- The dev server stopped once at its background time limit and was restarted.
- Full run 2 first started straight after run 1 inside the same background command, which would have
  been stopped at its 2-hour limit before run 2 could finish. I stopped that attempt after 8 minutes
  (its processes only) and started run 2 again in its own slot. The stopped attempt produced no report
  and is not counted.
- The release-cache tests (§5) were run and checked during the session, but their console output was
  not saved to files; the numbers in §5 are as recorded at the time. The comparison script
  (`same.sh`) is preserved, and the final build's log is.

## 9. Files

New: `HARNESS.md`, `PHASE2-0-REPORT.md`, `app/test-hooks.mjs`, `app/view/tower-columns.mjs`,
`test/harness/{baseline,moments,canon,run,selftest,synthetic}.mjs`,
`test/harness.synthetic.test.mjs`, `test/browser/{lib,run}.mjs`, `test/browser/checks/*.mjs` (24),
`test/browser/README.md`, `test/visual/{shots.mjs,compare.mjs,classify.py}`.

Changed: `app/main.mjs` (hooks moved out), `app/view/tower.mjs` (columns from the list),
`app/pitwall.css` (tower rules only: widths per layout), `build_release.mjs` (cache),
`test/app.check.mjs` (wrapper), `COMMAND_CENTRE.md` (checks section), `REVIEW-1F.md` (debt statuses
and the new label finding).

Private, git-ignored, not committed (preserved for review):
- `data/harness/baseline-a234601/`: the frozen baseline (read-only);
- `data/harness/reports/`: full runs 1 and 2 and the M8 full run (JSON with per-session coverage,
  comparison counts, digests and any differences, plus logs), and earlier quick runs;
- `data/harness/mutants/`: one report per planted defect; `data/phase2-0/selftest/`: the self-test logs
  and result files;
- `data/phase2-0/visual/`: all captures (4 full committed-code sets plus 8 repeat captures of the 1024
  layout, 4 full changed-code sets, and 40 interleaved repeat
  captures of the flag chip in `flag-chip-repeat/`), the per-capture classification JSON and the geometry probe;
- `data/phase2-0/browser/`: old and new runner output and reports, dev and release, and the original
  single-file script used for comparison;
- `data/phase2-0/perf/`: the six performance runs; `data/phase2-0/build/`: final build log and the
  comparison script; `data/phase2-0/investigation/`: the M8 and M8b trigger scripts and their output;
- the allowlist `data/harness/allow.json` does not exist (empty); the release cache `data/release-cache/`.

## 10. Stop

Phase 2.0 is complete, subject to your review. Phase 2A (the JPSF 1.3 time model specification) has not
begun and will not begin until you approve it.

## 11. Closure (1 January 2027)

JP approved Phase 2.0 as complete. The following limitations are acknowledged, not reasons to reject,
and are carried forward:

1. **M8 and held-data testing.** M8 shows the limit of testing against held data: a defect in a
   situation the data never contains cannot be caught there. Synthetic (invented) scenarios remain
   essential and must grow as new rare situations are identified (HARNESS.md §5 and §8).
2. **History-dependent map label placement** remains recorded debt for Phase 2F (REVIEW-1F.md §5).
3. **The occasional iPad performance hitch** (one run of the changed code: 59 fps, 21 slow frames on
   the Session tab; not reproduced in two further runs) stays under observation: re-measure in every
   later performance run (REVIEW-1F.md §5).
4. **Release-cache evidence limitation.** The release-cache test logs were not saved to files (§5, §8);
   the results rest on the figures recorded at the time.
5. **Test hooks in the release build** remain until the planned Phase 2I security work.

Phase 2A may be prepared and planned, but not implemented, until its JPSF 1.3 specification and precise
time-model definitions have been presented and separately approved. The requirements for knowledge time,
clock mapping, causal position grading and snapshot validation remain in force.

Note on deployment: §7's "nothing deployed" describes Phase 2.0 and remains true of it. Separately, on
1 January 2027 at 10:35 UTC, JP's scheduled site launch (the F1 Academy section, the 2027 rules page,
homepage updates and the 2027 footer) was pushed to `redesign/premium` at 34f196b, with JP's explicit
approval for each push. That launch contains no Pit Wall code or data and no OpenF1-derived content
(`check_public.py` clean). `claude/f1-academy-phase-1` is at the same commit.

