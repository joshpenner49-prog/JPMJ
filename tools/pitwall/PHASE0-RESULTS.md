# JP Pit Wall, Phase 0: JPSF and the session store — results

31 December 2026. Nothing here is public: everything lives in `tools/` (Netlify returns 404 for
it), and all OpenF1 data and the files made from it are git-ignored under `tools/pitwall/data/`.
Figures measured from OpenF1 data (counts, times, percentages, individual cars) are not in this
public copy; they are kept in the private record (`tools/pitwall/data/private-docs/`, git-ignored).

## What was built

| File | What it is |
|---|---|
| `JPSF.md` | The JP Session Format 1.0: principles, manifest, event envelope, all 14 event kinds with every field, ids and corrections, freshness, what the store reconstructs, adapter duties, versioning. |
| `src/jpsf.mjs` | Validator and constants. Every rule in the spec that can be checked mechanically. |
| `src/store.mjs` | The session store: ingest in any order, duplicates, corrections, state at any time T, per-stream freshness, per-car position state, subscriptions per panel. No dependencies; runs in browsers and Node. |
| `adapters/openf1.py` | The only code that knows OpenF1. Converts a session to JPSF, grades positions, writes a quality report. |
| `test/unit.test.mjs` | 62 tests on invented data (labelled simulated), safe for the public repo. |
| `test/openf1.test.mjs` | 31 tests on Silverstone and Hungary 2026, checked against f1db's official results. Skip when the private data is absent. |
| `test/make_reference.py` | Builds the f1db reference files. |

Run: `node --max-old-space-size=6000 --test tools/pitwall/test/*.test.mjs`

## Test results: 93 of 93 pass

**Unit tests (62), invented data**
- Validator (25): every kind valid; 20 kinds of bad record rejected (impossible lap and sector
  times, sectors that don't add up, unknown drivers, times outside the session, negative gaps,
  stationary longer than the pit lane, unknown compounds, unlabelled forecasts, impossible
  telemetry…); null accepted wherever a value can be unknown; unknown kinds ignored, not errors;
  manifest checks; the spec and the validator list exactly the same kinds.
- Duplicates, order, corrections (11): the same data twice changes nothing; resends with a
  different receive time are duplicates; five random arrival orders and split batches give the
  identical session; a late older sample never replaces a newer one; corrections by revision and
  by receive time; an out-of-order original cannot undo a correction; a "correction" that moves a
  fact to another car is rejected; rejected records never reach the session.
- Missing values (7): no lap time stays no lap time (never 0); unknown and lapped gaps; gap and
  interval kept apart; old gaps flagged stale; unknown tyre age; weather nulls; pit-lane time vs
  stationary time.
- Nothing from the future (4): sectors appear as completed, lap time at the line; a stint's length
  only when the next starts; the result only when published; a deleted lap counts until deleted.
- Bests (2), session state (6), positions (2), freshness (4: historical, simulated, live
  LIVE→DELAYED→STALE per stream, DISCONNECTED, reconnect with resent history), subscriptions (1).

**Real races (31): Silverstone 2026 (baseline) and Hungary 2026 (faults), against f1db**

| Check | Silverstone | Hungary |
|---|---|---|
| All events valid; nothing dropped or conflicting | ✓ | ✓ |
| Final classification and retirement order = f1db | ✓ | ✓ |
| Classified laps = f1db, every car | ✓ | ✓ |
| Fastest lap (driver, lap, time) = f1db | ✓ | ✓ |
| Session bests complete | ✓ | ✓ |
| Gaps shown = OpenF1's records, full precision | ✓ | ✓ |
| Interval = gap to the car ahead (small median difference) | ✓ | ✓ |
| Race control complete, ordered, ties in provider order | ✓ | ✓ |
| Nothing from the future at 40 replay times | ✓ | ✓ |
| Map positions are real samples, never moved | ✓ | ✓ |
| Arrival order and repetition don't change the session | ✓ | ✓ |
| VSC / SC periods at the right times | ✓ | — |
| Positions fresh in almost all green running | ✓ | — |
| No laps rejected by grading | ✓ (a few stray samples only) | — |
| Both faults found; rejections only in the drift stretch | — | ✓ |
| No accepted position jumps backwards | — | ✓ |
| Drift stretch not shown as fresh; coarse stretch labelled delayed | — | ✓ |

Speed (Node): Silverstone loads in about 1.2 s; one full snapshot takes ~1 ms (100 in 95 ms).

## Things the tests turned up and fixed

1. The adapter was rounding gaps to 3 decimals, against the spec's own rule. Fixed.
2. Race control can delete the same lap twice (two offences), and two flags can change in one
   second. Ids were changed and a `seq` field added so neither collides or reorders.
3. OpenF1's race-control list is not strictly in time order: time now wins, list order breaks ties.
4. A retired car can still be classified. Handled.
5. A retired car's last gap would have stayed in the tower: rows now carry `gap_stale`.
6. Before any lap was finished, sectors showed "none" instead of "pending". Fixed.
7. Position grading went through four rounds on real data (pit lane mistaken for going backwards;
   sparse samples; x, y frozen while z changed). Final rules are in `adapters/openf1.py`.

## Findings about the data

- **OpenF1's pit timestamp is the pit-lane exit.** The car leaves the racing line a few seconds
  before exit − lane time and rejoins a few seconds after exit; the stationary time seen in
  positions closely matches OpenF1's `stop_duration`.
- **Hungary 2026 positions:** the position clock drifted by several seconds against the timing
  clock for part of the race (rejected), then x, y froze at fixed points with infrequent updates
  for the rest of the race (kept, shown as delayed). In green running at Hungary, a large share of
  moments show cars delayed or without a position.
- **OpenF1 vs f1db, pit stops:** one car per race differs by one stop. OpenF1's own tyre stints
  agree with its pit list. Not resolved.
- **A lap counted after the flag:** OpenF1 timing can show a car completing one more lap than the
  official classification (OpenF1 and f1db agree on the classification). The tower uses the
  official figure; the timing count is kept separately.

## Remaining limitations (before Phase 1)

1. **Licence.** OpenF1 is personal use only. Nothing from it can be published until cleared.
2. **Two races only.** No red-flag race, sprint, qualifying or practice session has been tested.
   The release gate needs at least a red-flag race too.
3. **Timed sessions are simplified.** Remaining time uses the scheduled end; qualifying's
   Q1/Q2/Q3 segments are not modelled yet.
4. **Live mode is tested only with invented data.** No live provider exists. The freshness
   thresholds are reasoned, not measured against a real feed.
5. **Position grading is tuned on two circuits.** The thresholds (5 m racing-line band, 1 s
   crossing tolerance, 50 m frozen jump, 30 m backwards) need checking on more circuits, especially
   street circuits and any where the pit lane runs within 5 m of the racing line.
6. **Retirements are not detected mid-race.** A car that stops is `no_timing` until the result;
   OpenF1 has no retirement event. Race-control messages could be used later.
7. **Mini-sector colours are not used** (OpenF1 says they are unreliable). Session-best sectors are
   computed from complete laps; matching official sector-best rules is not yet checked against an
   official source.
8. **In-pit state in replay** comes from exit − lane time. A live feed would need its own pit-lane
   signal; OpenF1's 2026 `stop_duration` may only be filled in after the session.
9. **Telemetry is specified but not ingested** (Phase 3). The channel names and ranges are untested
   on data.
10. **Scheduled race laps come from f1db** (via `--facts`), not OpenF1. A live session will need
    another source.
11. **Whole sessions are loaded into memory.** Fine in Node; the browser replay needs the events
    split into time chunks (planned for Phase 1).
