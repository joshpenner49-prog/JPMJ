# JP Pit Wall: red flags, qualifying and session types (validation)

31 December 2026. Private work: everything is in `tools/` (not served by Netlify). OpenF1 data and
everything converted from it stay git-ignored under `tools/pitwall/data/`. No public change.
Figures measured from OpenF1 data (counts, times, durations, individual cars and laps) are not in
this public copy; they are kept in the private record (`tools/pitwall/data/private-docs/`,
git-ignored).

## Sessions used

No 2026 race was red-flagged, so the red-flag races come from earlier seasons (OpenF1 covers 2023
onwards). Each session is checked against f1db (CC BY 4.0), a source independent of OpenF1.

| Session | Why |
|---|---|
| São Paulo 2024 race | Red flag, cars held in the pit lane, rolling restart |
| Melbourne 2023 race | Three red flags, standing restarts, final restart voided by the result |
| Monaco 2026 qualifying | Red flag in Q1, many lap deletions |
| Austria 2026 qualifying | Clean timing; a provider position fault in Q1–Q2 |
| Silverstone 2026 sprint, sprint qualifying, FP1 | One of each remaining session type |
| (Silverstone and Hungary 2026 races) | Phase 0 baselines, re-run against every change |

And, from race control only (no downloads of timing): every 2026 qualifying, sprint qualifying
and practice session, to measure segment lengths and clock rules.

## Results: 190 of 190 tests pass

| Suite | Tests |
|---|---|
| Unit, invented data (format, store, freshness, Phase 0) | 62 |
| Unit, invented data (qualifying segments and clocks, practice clock, red flags, classification order) | 21 |
| Silverstone 2026 race / Hungary 2026 race | 15 / 16 |
| São Paulo 2024 race / Melbourne 2023 race | 18 / 17 |
| Monaco 2026 qualifying / Austria 2026 qualifying | 9 / 9 |
| Silverstone 2026 sprint / sprint qualifying / FP1 | 12 / 8 / 3 |

Run: `node --max-old-space-size=8000 --test tools/pitwall/test/*.test.mjs` (about 25 s).
Store speed on the largest session: ingest under a second, snapshot < 1 ms.

## 1. Red-flag races

What the tests prove, on both races:

- **Classification, laps per car, fastest lap equal f1db.** Including Melbourne's last restart:
  the timing order after it differed from the result for several cars; the tower follows timing until the
  result is published, then the result. Never before.
- **Suspension and resumption.** Every red flag becomes a suspension that ends at the provider's
  resumption (one period at São Paulo, three at Melbourne). Throughout: session `suspended`, track
  `red`, clock `suspended`, total suspended time accumulated.
- **Cars during a suspension.** No car is shown running. A car that was running is `suspended`
  (or `pit` where it is held in the pit lane) for the whole stoppage, and
  never decays to "no timing", however long. Cars that never started or had retired are not
  suspended.
- **Gaps.** No new gaps arrive under a red flag; every gap older than 30 s is flagged stale. The
  stoppage is not reported as a hole in the data.
- **Interrupted laps.** The lap spanning a stoppage is kept, labelled `interrupted`, and never a best. Two shapes exist: the flag comes out during the
  lap, or (São Paulo) the cars cross the line in the pit lane after the flag, so the lap starts
  inside the stoppage. Both are caught.
- **Restarts.** The lap count continues across restarts; standing-restart laps are not mistaken
  for position faults.
- **Pit stops.** São Paulo: the count equals f1db's, including the red-flag pit-lane holds, which
  both sources count as stops.
- **Nothing before it was knowable**, at 40 random replay times per race (lap times, sectors,
  stints, race control, weather, positions, the result).

## 2. Qualifying (and sprint qualifying)

- **Segments.** Q1, Q2, Q3 (SQ1–SQ3) are distinct phases with their own start, finish and
  suspensions, at the provider's times.
- **Every driver's best in every segment equals f1db** in Monaco, Austria and Silverstone sprint
  qualifying, with deleted laps excluded.
- **Eliminations and the final classification equal f1db**; and at the end of every segment the
  store's own classification equals OpenF1's live order.
- **Countdown.** Segment lengths come from `formats.json` (the public copy holds invented
  placeholder lengths; see its `_about`). The countdown stops under a red flag and resumes with it,
  and reaches zero within a couple of seconds of each segment's end. A segment declared finished
  under a red flag ends there with no countdown.
- **Laps after the clock reaches zero.** A lap begun before the flag counts; one begun after never
  does. Several segment bests in each session were set on laps finished after the flag, pole
  included.
- **Deleted laps** remove a time from the moment of deletion, including after the segment ended,
  which can change an elimination (unit-tested).
- **No race assumptions.** No lap counter, no gaps invented (the provider sends none in
  qualifying), nobody "finished" at the first chequered flag, cars going through are `waiting`
  between segments, not "no timing".

## 3. What the validation found, and what changed

Errors that would have reached the screen, all fixed and now covered by tests:

| Found | Effect before | Now |
|---|---|---|
| The result was revealed at the chequered flag | **Future leak**: pole shown before it was set; race backmarkers' positions before they finished | Revealed when the last lap begun before the flag that could count is complete |
| Race control's lap numbers ran one ahead of the timing stream's (every timed deletion in one session) | Deletions applied to the wrong lap, or dropped | Deletions matched by the stated lap time, to the millisecond |
| Laps > 20 min rejected as impossible | The red-flag lap dropped, so the car had a missing lap and session bests were withheld for the whole race | Kept, labelled `interrupted` |
| Red-flag pit-lane holds rejected | Held cars lost their pit stop and their in-pit state | Accepted |
| Lap 1 sent with no start and no time (half the sessions) | Bests withheld for the whole session | Kept with a derived start, listed as "without time" |
| Q1 to Q3 not modelled | The first chequered flag marked every car finished; the countdown used the scheduled end | Segments, segment clocks, eliminations |
| Qualifying results (one time per segment) rejected by the validator | No qualifying result at all | `result.segments_s` |
| Red flag read as "aborted" | Ambiguous: resumed sessions looked abandoned | `suspended`, then `started` or `finished` |
| Cars held under a long red flag became "no timing" after a few minutes, and again just after the restart | The tower would have shown most of the field as lost | `suspended` for the whole stoppage; stopped time never counts |
| Retired, non-starting and disqualified cars ordered by laps only | Order differed from the official classification | Retirements by laps, then non-starters, then disqualifications |
| 2023–24 safety-car wording ("VIRTUAL SAFETY CAR DEPLOYED") unknown | VSC missing from older races | Both wordings |
| Pit-stop data missing entirely for one session | "0 stops" shown as fact | `streams.tyres.pit_stops: false` |
| Restart laps after a red flag checked as position faults | Many good positions rejected | Restart laps, pit-lane laps not checked |
| Practice extended by race control | Countdown stuck at 0:00 | `overrun_s` |
| Cancelled sessions | Would convert to empty sessions | Refused |

Provider faults found (reported, never repaired):

- **Austria 2026 qualifying: positions off the timing clock by a constant offset in Q1 and Q2**,
  corrected by the provider for Q3. I first took the offset for an error in our map and corrected
  for it; that made Q3 fail, which disproved it (our map's line agrees with timing at the other
  circuits tested, and at Austria itself in Q3). The correction was removed: Q1–Q2 positions are
  rejected, Q3 is clean.
- **Melbourne 2023: no pit-stop records** (f1db has them). Declared unavailable.
- **Monaco 2026 qualifying: in-lap deletions with no time stated**; they cannot be verified, so
  they are not applied (in-laps are never bests, so nothing shown changes).
- **Monaco 2026: two out-laps rejected** for backward jumps, cause unconfirmed.
- **Sprint and FP1: a few laps and one short stretch** of positions rejected by the clock check.
- **OpenF1 vs f1db, pit stops** (unchanged from Phase 0): one car per race at Silverstone and
  Hungary; and in the sprint, stops OpenF1 lists that f1db does not (f1db carries no sprint pit
  stops at all).

## 4. Compatibility by session type

✓ supported and validated on real data · ◐ partial · ✗ unavailable

| | Grand Prix | Sprint | Qualifying / Sprint qualifying | Practice |
|---|---|---|---|---|
| Session status, suspensions, restarts | ✓ | ✓ | ✓ (per segment) | ◐ some sessions never send a finish (the store stays "suspended") |
| Clock | ◐ elapsed and suspended time; the race time limit is not modelled | ◐ as GP | ✓ 2026 only (2023–25 lengths not yet in `formats.json`) | ◐ 60 min through red flags; extensions shown as overrun, not predicted |
| Lap counter | ✓ (scheduled laps from f1db) | ✓ | n/a | n/a |
| Order | ✓ provider, then result | ✓ | ✓ derived = provider = f1db | ✓ derived = f1db |
| Gaps and intervals | ✓ | ✓ | ◐ gap to fastest derived; none from the provider | ◐ as qualifying |
| Lap and sector times, bests | ✓ | ✓ | ✓ | ✓ |
| Mini-sector colours | ✗ unverified | ✗ | ✗ | ✗ |
| Deleted laps | ✓ when a time is stated | ✓ | ✓ including after the segment | ✓ |
| Eliminations | n/a | n/a | ✓ (provisional until the result) | n/a |
| Tyres and stints | ✓ | ✓ | ✓ | ✓ |
| Pit stops | ◐ missing for some sessions (declared) | ◐ | ✗ provider has none | ✗ provider has none |
| In garage / pit lane | ✓ from pit records | ✓ | ✗ shown as "no timing" | ✗ as qualifying |
| Map positions | ✓ where clean; faults rejected | ✓ | ✓ | ✓ |
| Result | ✓ | ✓ | ✓ per segment | ✓ |
| Telemetry | ✗ Phase 3 | ✗ | ✗ | ✗ |
| Live | ✗ untested (no provider) | ✗ | ✗ | ✗ |

## 5. Recommended before the visual interface

Already made (JPSF 1.1, additive; every 1.0 file is still valid): segments and their clocks,
suspensions, interrupted laps, deletion matching by time, knowable result times, per-segment
results, pit-stop availability, the classification order rules, and `formats.json` for the facts
no provider sends.

Still to do, in order:

1. **Split session files for the browser.** A race is hundreds of thousands of events (around a
   hundred MB as JSON lines). Positions should be separate, in time chunks loaded around the replay cursor. This is
   the first job of Phase 1; nothing in the format changes.
2. **Pit lane and garage from positions.** Qualifying and practice have no pit data, so a car in
   the garage reads "no timing". A pit-lane outline per circuit would let positions say "in the
   pit lane", labelled derived. Until then the interface should word "no timing" neutrally.
3. **Formats for 2023–2025**, measured the same way, so replays
   of older qualifying sessions have a countdown and eliminations.
4. **A final state for sessions the provider never closes** (some practice sessions end on a
   suspension): flag it once the scheduled end has passed, rather than "suspended" forever.
5. **Race time limits** (the race clock and the overall limit with suspensions) as segment-style
   facts, so a race can show time remaining when that matters.
6. **Structured penalties** from race control (who, what, when served). Messages are already
   shown in full; a `penalty` kind would let the tower mark them.

None of these blocks Phase 1: the replay can be built on what exists, and items 1–2 are the only
ones the interface's layout depends on.

## 6. Remaining limitations

- **Licence.** OpenF1 is personal use only. Nothing from it is cleared for publication.
- **Formats are not yet taken from the regulation text.** The private measured copy agrees with
  every 2026 session; the public copy holds invented placeholders. Both must be replaced by the FIA
  Sporting Regulations before live use.
- **Live is untested** with a real feed; freshness thresholds are reasoned, not measured.
- **Retirements are never inferred**: a stopped car is "no timing" until the result.
- **Scheduled race laps** come from f1db; a live race needs another source.
- **The result's time is the earliest moment it was knowable**, not its real publication time,
  which no historical source gives.
- **Telemetry** is specified but not ingested.
- **Open question for you:** whether official session lap times in Pit Wall are exempt from the
  "no lap times on JP's onboard laps" rule.
