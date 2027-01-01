# JP Pit Wall snapshot comparison harness

Phase 2.0. The guard for every later engine change (2B, 2C, ...): it proves that a change to the
engine or the view models leaves everything the command centre shows unchanged, on every held session,
at every moment that matters. It proves *unchanged*, not *correct*. Correctness still rests on the
existing unit tests and the checks against the official results.

```
node test/harness/run.mjs                    full run: all held sessions, 3 parallel jobs
node test/harness/run.mjs --quick            subsampled, for iteration (minutes)
node test/harness/run.mjs --sessions 11326   some sessions only
node test/harness/selftest.mjs               planted defects: every one must be detected
node test/harness/selftest.mjs --synthetic-only   the same defects, invented session only
node test/harness/synthetic.mjs              the invented session only (no private data needed)
node --test test/harness.synthetic.test.mjs  the same, inside the public unit suite
node test/harness/baseline.mjs               verify (or extract) the frozen baseline
```

Everything the harness writes is under `data/harness/` (git-ignored): the extracted baseline, run
reports (they quote real session values) and the self-test's temporary mutant copies.

## 1. The frozen baseline

**What it is.** The engine exactly as committed at the Phase 1 closure, commit
`a2346014db314194e9fd297bf85ea27740006a38` (a234601): `tools/pitwall/src/` (the store, validator,
package reader and writer, replay source, geometry, race-control references) and `tools/pitwall/app/view/`
(the view models the panels are drawn from). 16 files.

**How it is obtained.** `git archive` of those two paths at that commit, extracted into
`data/harness/baseline-a234601/`. No checkout, no worktree, no branch change. The files are made
read-only on disk.

**How its integrity is verified.** Against git itself, not against a list written by us:
- the commit must resolve to exactly the expected full hash;
- the set of extracted files must equal the set git records for those paths in that commit (no file
  missing, none added);
- every file's git blob id (sha1 of `"blob <size>\0" + bytes`) must equal the id git records for that
  path in that commit. A single changed byte changes the blob id.
- A digest (sha256 over the sorted path and blob-id list) identifies the baseline in every report:
  `2637ba77086cf4f676ab550d82a4eee7e34e5ede439a9c0a425f6854d4d84979`.

Verification runs at the start **and at the end** of every harness run and self-test; both results are
in the report, and a run fails if either fails. If the baseline is ever altered, the harness refuses to
run and says how to re-extract it from git. Phase 2.0's record of these checks is in PHASE2-0-REPORT.md.

## 2. What is compared

Two engines run side by side on the same input: the **baseline** (above) and the **candidate** (the
working tree's `src/` and `app/view/`, or any tree given with `--candidate`). Each engine gets its own
parsed copy of every event, manifest and package file, so neither can see the other's objects.

Three comparisons at every moment:

| Comparison | Baseline side | Candidate side | What it proves |
|---|---|---|---|
| whole | baseline store, all events ingested | candidate store, all events ingested | The engine's answer for every moment is unchanged |
| chunked | baseline replay source over the session package | candidate replay source over the same package | What the browser actually runs (keyframes, chunk loading, compaction) is unchanged |
| package | candidate replay source | candidate whole store | The package path still reproduces the whole session exactly (the 1A guarantee) |

**Fields compared: all of them.** At each moment the output is split into named sections, each compared
in full:
- every top-level field of the snapshot, whatever it carries (today: `mode`, `provider`, `t`, `session`
  with its clock, segments and classification, `bests`, `tower` (every row, every field), `map` (every
  car), `race_control` (every message, with its car references), `weather`, `freshness`). A field
  added or removed by a later change is itself a difference;
- the view models the screen is drawn from: tower cells for every row (`towerCells`), the gap headings,
  the driver panel for **every** driver (`driverModel`), race control under every filter and with a
  selected car (`rcModel`), and the session panel (`sessionModel`);
- in the chunked comparison, also the replay source's load status.

Nothing is excluded. One field is compared differently: in the package comparison, `map.positions` (the
replay source's loading state of positions, which the whole store does not have) is checked against the
replay source's status instead of against the whole store.

**Strict equality.** Values are compared through a canonical serialisation (`test/harness/canon.mjs`)
that is stricter than JSON: `NaN`, `Infinity`, `-0` and `undefined` each have their own token (JSON would
turn NaN into null and drop undefined, so "unknown" and "broken" could compare equal); object key
*order* is ignored (it carries no meaning); array order is kept (the tower's order, race control's order).
Anything that is not plain data compares by its type name, so it cannot silently compare equal.

## 3. Held-session coverage

All nine held sessions, every one with its package:

| Session | Season | Type | Circuit | Notes |
|---|---|---|---|---|
| 11295 | 2026 | Qualifying | Monaco | red flag, cars held in the pit lane |
| 11311 | 2026 | Qualifying | Austria | clean |
| 11316 | 2026 | Practice 1 | Silverstone |  |
| 11317 | 2026 | Sprint qualifying | Silverstone |  |
| 11321 | 2026 | Sprint | Silverstone |  |
| 11326 | 2026 | Race | Silverstone |  |
| 11342 | 2026 | Race | Hungary | locations withheld; sparse positions |
| 7787 | 2023 | Race | Melbourne | red flags |
| 9636 | 2024 | Race | São Paulo | red flag |

`run.mjs` compares every session found in `data/jpsf/` that has a package in `data/pack/`; none can be
silently skipped (a session that fails to run fails the whole run).

## 4. Which moments

Chosen from the session's events and the **baseline's** thresholds only (`test/harness/moments.mjs`),
never from the engine under test, so a change in the candidate cannot move the moments it is tested at.

1. **Boundaries, exhaustive for everything except car positions.** Every moment a non-position fact can
   change what is shown, each at b − 1 ms, b and b + 1 ms:
   - the time of every non-position event (laps, deletions, order, gaps, tyres, pit stops, flags,
     session status, race control, weather, results, derived locations);
   - every sector completion and every lap end, computed as the store reveals them;
   - every pit entry and exit;
   - every freshness limit a fact starts (its time plus its stream's stale threshold; this is also when
     a gap turns stale).
2. **Positions.** Over 95% of all events, so:
   - *exhaustive for position state*: a car's map state (fresh, delayed, lost) can only change at an age
     limit of its latest sample. For every sample followed by a gap longer than 1.5 s (or by nothing),
     its 1.5 s and 10 s limits and the next sample are boundaries (± 1 ms);
   - *sampled for position values*: 5,000 seeded random samples per session, each at its time and limits.
3. **A regular grid** (every second across the package span) **and 2,000 seeded random moments**:
   continuous quantities (ages, clocks, elapsed time) and the one engine rule whose moment the event list
   cannot predict (the "no timing" silence heuristic) are covered only here, at one-second resolution.

Passes: (a) every moment in time order, as playback (exercises chunk loading and compaction), then (b)
1,500 seeded jumps in random order, forwards and backwards (exercises keyframe rebuilds).

Full-run moment counts per session are in PHASE2-0-REPORT.md (about 1.2 million moments in total). Quick
mode keeps every 12th boundary event, a 10 s grid, 200 random moments, 300 position samples and 150
jumps; position-gap boundaries are always kept.

## 5. The invented session

The held sessions only exercise what happened in them. `test/harness/synthetic.mjs` builds a small
invented race that contains rare situations on purpose and runs it through the same comparison: a
deleted lap equal to the session best, a deleted lap faster than every valid lap, a pit stop, eight race
control messages of different kinds, a car whose positions stop (delayed, then lost) and one with a
hole, gaps that go stale, a VSC, the chequer, a retirement, weather every minute (so package keyframes
must carry it), and cars with no position at the start (the tower's tie-break). About 14,000 moments.
It uses invented data only, so it also runs in the public unit suite.

## 6. Legitimate differences

Later phases will change behaviour on purpose (for example 2B's knowledge-time readings). A difference is
legitimate only if it is listed in `data/harness/allow.json` (private, git-ignored) and approved:

```json
[{ "session": "11326", "comparison": "whole", "section": "snap.tower",
   "from": "2026-07-05T14:00:00Z", "to": "2026-07-05T14:10:00Z",
   "reason": "what changed and why this difference is intended",
   "approved_by": "JP", "approved_on": "2027-..." }]
```

An entry covers a group of differences only if the session (or `*`), the comparison, the section (or
`*`) and the whole time range of the group all match. Every uncovered difference fails the run, and
entries that covered nothing are listed in the report, so a stale approval cannot linger unnoticed.
**For Phase 2.0 the list is empty: zero differences is the requirement.**

## 7. Proof that the harness detects regressions

`test/harness/selftest.mjs` plants deliberate defects in a temporary copy of the engine (never in
`src/`), runs the harness against each copy (quick mode on the sessions where the behaviour occurs, and
the invented session) and requires every defect to be detected. The mutation text must occur exactly
once in its file, so a refactor that moves the code makes the self-test fail instead of testing nothing
(this guard caught one ambiguous mutation during 2.0). The full list, with what each defect changes, why
it is a genuine regression and the result, is in PHASE2-0-REPORT.md.

## 8. Limits (read before relying on it)

- **Unchanged, not correct.** The harness compares two engines. If the baseline is wrong, the harness
  protects the wrong behaviour until a deliberate, approved change.
- **Only what the data exercises.** A rule that only matters in a situation no held session contains
  cannot be guarded by the held sessions (the self-test shows two such defects, M8 and M8b, that the held
  sessions could not reveal, or only one session could). The invented session covers the situations
  listed in §5; others need new invented cases as they are identified.
- **Positions are sampled for values** (their state changes are covered exhaustively).
- **Time resolution.** Rules whose moment cannot be predicted from the events (the "no timing"
  heuristic, continuous clocks) are checked at one-second grid resolution plus random moments.
- **Not the browser.** The harness covers the engine and the view models. The DOM, layout and drawing
  are covered by the browser checks (`test/browser/`) and the screenshot comparison (`test/visual/`).
- **Cost.** A full run takes about an hour on four cores; quick mode takes minutes.
