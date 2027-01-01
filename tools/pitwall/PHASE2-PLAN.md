# JP Pit Wall: Phase 2 planning and architecture review

Status: **proposal for JP's review. Nothing in this document is implemented or approved.** No code,
specification, branch or deployment was changed to write it. It is the basis for the Phase 2 decision.

Principle (JP): **one JP Pit Wall, two operating modes, one shared foundation.** Historical replay and
live operation share the engine, data model, state management and interface wherever reasonably
possible, and historical assumptions must not compromise live operation.

Licensing position (unchanged): OpenF1-derived material is not published, uploaded or redistributed,
and a paid subscription is not assumed to grant redistribution rights. No live provider is selected or
integrated here. Section 7 separates what can be built privately now from what must wait.

Contents: 1. Assessment of the current architecture · 2. Proposed two-mode architecture · 3. JPSF
recommendations · 4. Reuse and required extensions · 5. Milestone roadmap · 6. Technical debt mapping ·
7. Licensing and infrastructure · 8. Interface direction for live · 9. Risks, dependencies and open decisions

---

## 1. Assessment of the current architecture

Reviewed in its state at commit a234601 (Phase 1 closure): `src/` (jpsf, store, replay, pack,
geometry, racecontrol), `app/` (controller and views), `adapters/openf1.py`, the build scripts and the
specifications. Each part is graded for live use:

- **Reuse**: works for live as it is.
- **Extend**: the design holds; live needs additions.
- **Redesign**: a historical assumption is built in and must change.

"It works in replay" is not taken as evidence for live.

### 1.1 Summary

| Area | Verdict | One-line reason |
|---|---|---|
| JPSF envelope, ids, duplicates | Extend | Good foundations (provider time `t`, receive time `rx`, `rev`, stable ids), but there is no notion of *when a revision became known*, and live needs facts that grow over time |
| JPSF event kinds | Extend | A pit stop is modelled only once completed; there is no provider session clock, no entry-list change, no change of race distance or start time |
| Session store: ingest | Extend | Order-independent and idempotent as specified, but corrections overwrite history (1.3) |
| Session store: reconstruction | Redesign (parts) | Full recomputation on every frame, fine for one finished session but unbounded for a live session with rewind. Some rules rely on completeness (bests, missing laps) |
| Time model | **Redesign** | There is one cursor T on the provider's clock. Live needs a defined "now", clock sync and a knowledge time |
| Replay source, chunks, keyframes | Reuse / Extend | The keyframe rule is exactly what a late-joining live viewer needs. The source has no retry backoff |
| Controller (`main.mjs`) | Extend | A clean "snapshot at T, same to every view" design, but hard-wired to `ReplaySource` and a finite span |
| Map and positions | Extend | Causal location tracking is live-ready. Position grading is not causal, and the pit lane is learnt from the same session |
| Timing tower and driver panel | Reuse | Pure presentation of the snapshot. Stale-gap handling exists. Panels rebuild HTML each frame (debt 1) |
| Race control, session panel | Extend | Works, but race-control identity uses a hash of the text, and the list is not virtualised (debt 2) |
| Freshness and missing data | Extend | Per-stream live labels exist and are unit-tested, but they compare server-stamped `rx` with the browser clock and the thresholds are unvalidated |
| Error handling and recovery | Extend | Honest "loading" and "error" states. No backoff, no reconnection or resume logic, no backfill |
| Adapter pipeline | Redesign (for live) | Batch only: a Python adapter, then JS location derivation, geometry and packing. It needs a whole session and is not streaming |
| Security | Extend | Sound for local use (host check, CSP, validated input); nothing exists for authentication, multi-user access or a public endpoint |

### 1.2 What is genuinely strong and should be kept

- **One data model behind every view.** Adapters are the only provider-aware code. Views present the
  snapshot and compute nothing. This is what makes "one product, two modes" achievable at all.
- **Causality in replay.** The store reveals only what was knowable at T. This is tested on real sessions:
  the snapshot from events available by T equals the full-session snapshot at T.
- **Honest absence.** `null` is never zero. Streams are UNAVAILABLE rather than empty. Stale gaps are
  flagged. Positions are never extrapolated. Derived values are labelled. All of these carry straight
  into live, where they matter more.
- **Idempotent, order-independent ingest** with stable ids, so re-sends after a reconnect are harmless.
- **Keyframes that are exact**, using the same rule as `compact()`. A new live viewer can be given a keyframe
  plus recent events and reach exactly the state of a viewer who watched from the start.
- **The location tracker is causal** and runs in the browser and Node with no dependencies.

### 1.3 Weaknesses found (the critical part)

1. **Corrections rewrite the past in replay.** When a higher `rev` arrives, `ingest` replaces the old
   event in place (`byId` and the series list). From then on `snapshot(T)` shows the corrected value
   for every T, including moments before the correction was issued.
   - This is harmless for today's historical files, which are already final.
   - For a *recorded live session* it breaks the causality principle: an archived replay would show a
     penalty-adjusted result or a corrected lap before it was known.
   - The store has no revision history and no knowledge time.
2. **No definition of "now" for live.** The cursor T is on the provider's clock. In live there are three
   clocks: the provider's (`t`), the relay's (`rx`) and each browser's.
   - `_freshness` compares relay-stamped `rx` with the browser's `Date.now()`, so a browser clock a few
     seconds out mislabels every stream.
   - Setting T to the browser's clock would hide events whose provider time is slightly ahead, and show
     "lost" cars whenever the feed runs behind.
   - A live "now" must be estimated from the feed, not read from the browser.
3. **Facts that grow are modelled as complete facts.**
   - `pit` is a completed transit: it requires `exit_t`, and carries the lane time from the moment the
     car enters.
   - `lap` carries its full time from its start, revealed by arithmetic (`t + time_s`).
   - In live, a pit stop begins before its exit is known, and a lap becomes known sector by sector. The
     current model can express a lap as successive revisions, but it cannot express a car in the pit
     lane whose exit is unknown.
   - Revisions also conflate two things, a *more complete* fact (an update) and a *changed* fact (a
     correction), so the quality report cannot tell them apart.
4. **The manifest is immutable**, yet live sessions change:
   - a late driver substitution;
   - a start delayed by rain;
   - a race distance reduced by the time limit;
   - corrected team colours.
   The store rejects events from any car not in the manifest, and validates event times against the
   scheduled window.
5. **Rules that rely on a complete record.**
   - Session-best marks are withheld while *any* driver has a missing lap. In live, one dropped message
     withholds purple marks for the rest of the session unless the gap is backfilled, and there is no
     backfill mechanism.
   - The `result` time for historical files is a heuristic.
   - `no_timing` uses a lap-time heuristic that was tuned on finished sessions.
6. **Position grading is not causal.** The adapter rejects whole laps of positions when the car's own
   line crossing disagrees with timing, which is only known at the end of the lap. Live can't
   "un-show" a lap that has already been drawn. Live needs causal grading rules, and an archive would
   differ from what was shown live unless that difference is recorded.
7. **The pit lane is learnt from the session itself**, it exists for only six circuits, and it is
   derived from OpenF1 positions.
   - Leave-one-out validation shows a pit lane learnt from other sessions works.
   - But live needs geometry prepared *before* the session, for every circuit.
   - Geometry derived from OpenF1 cannot be used for a published product. It must be re-derived from
     licensed data or obtained otherwise.
8. **Segment lengths come from `formats.json`**, whose public copy now holds invented placeholders.
   A live qualifying session on a machine without the private copy would count down invented
   lengths. Live needs segment rules from a citable public source (the sporting regulations), or the
   provider's own session clock.
9. **Full recomputation per frame.** `snapshot(T)` rebuilds every driver's laps and rows from the event
   lists on every frame, and `race_control` slices the whole list each time.
   - This is measured fine for one finished session: about 4 ms of a throttled phone's 16.7 ms frame.
   - But cost grows with session length, and live adds rewind over an ever-growing session.
   - The unused `subscribe`/`_notify` path serialises whole sections to JSON on every ingest, which
     would be expensive at live event rates.
10. **The controller assumes replay.** `main.mjs` calls `ReplaySource` methods (`seek`, `prefetch`,
    `span`) directly, clamps T to a fixed span, and stops playback at the end. It also holds the test hooks.
11. **No retry backoff.** When a file fails, it is dropped from the cache and the frame loop calls `seek`
    again on the next frame. A failing request is retried as fast as the network answers, with no
    backoff and no retry limit. It's harmless locally; against a real host during an outage it is a
    request storm from every viewer.
12. **Race-control identity hashes the message text** (`race_control/<t>/<hash>`). If a provider edits a
    message, that creates a second message instead of a correction.
13. **The ingest pipeline is batch and split across languages.** It runs a Python adapter, then JS
    location derivation, a geometry build and packing, each needing the whole session. None of it
    streams.
14. **Live behaviour is specified but untested beyond unit level.** Two unit tests cover live freshness
    and connection states. There is no transport, no reconnection, no multi-client test and no fault
    injection. The freshness thresholds in JPSF §6 have never been checked against a real feed.

---

## 2. Proposed two-mode architecture

### 2.1 Shape

```
                     ┌──────────── server side (private, authenticated) ─────────────┐
 licensed provider → │ Connector → Live adapter → Session authority → Fan-out        │ → browsers (LiveSource)
 (not chosen)        │ (one upstream  (provider →   (SessionStore:     (WebSocket:   │
                     │  connection)    JPSF, causal) canonical log,     keyframe +    │
                     │      │                        dedupe, validate)  tail, resume) │
                     │      └→ raw log (only if the licence permits storage)         │
                     │                              └→ Archiver → session package ───┼→ browsers (ReplaySource)
                     └────────────────────────────────────────────────────────────────┘
  historical: batch adapter → JPSF → build_pack → session package ─────────────────────→ browsers (ReplaySource)
```

Both paths end in the **same JPSF events, the same `SessionStore` code and the same views**. The
differences are in how events arrive and how "now" is defined.

### 2.2 Components

**Connector (server).** Holds the one upstream connection per live session and the provider
credentials; no browser ever sees either. Reconnects with exponential backoff and jitter. Records
connection state and outages as *coverage* (the intervals the feed was actually connected). If, and
only if, the licence permits, it appends raw provider messages to a raw log so the archive can be
re-derived later.

**Live adapter (server).** Translates provider messages to JPSF. It must be:
- **streaming**: message in, events out;
- **stateful**: it keeps per-car state, for example for laps in progress;
- **causal**: it never waits for the future to decide something already shown.

It stamps `rx` on everything, emits growing facts as revisions (a lap sector by sector, a pit stop from
entry), and keeps the same quality report as the batch adapter. It is written in JavaScript, so the
location tracker and validator run inside it unchanged. The historical OpenF1 adapter stays Python;
the two share no code but follow the same JPSF obligations and the same shared conformance tests.

**Session authority (server).** One `SessionStore` per live session: the same code as the browser. It
validates, drops duplicates and orders events, and writes the **canonical event log**: every accepted
revision with a monotonically increasing log offset. It is the single source of truth. Browsers are
never authoritative.

**Fan-out (server).** The transport to browsers. One message protocol (a new document, "JPSF Live
Transport", not part of JPSF itself):

| Message | Purpose |
|---|---|
| `hello` (client) | Session id and the last log offset the client holds (or none) |
| `manifest` | The current manifest revision |
| `keyframe` | State at an offset, built with the existing keyframe rule (`compact`): exact, not approximate |
| `events` | A batch of canonical JPSF events with their offsets |
| `clock` | Server time, latest provider time and upstream state, every second or so: the basis for "now" and for freshness |
| `status` | Upstream connected, reconnecting or down; session ended; archive ready |

A client that reconnects sends its last offset and receives only what it missed. If that offset has
aged out of the retained tail, it gets a fresh keyframe. Nothing is ever applied twice (ids), and
nothing is ever lost silently (offsets are contiguous, and a gap triggers a resync).

**Browser `LiveSource`.** Implements the same interface the controller uses for replay. It returns
`{status, snapshot}` for a time T from a local `SessionStore` fed by the fan-out. Views do not change.

**Archiver.** When the session ends:
1. The canonical log becomes a session package, using the same `build_pack`, the same format and the
   same `ReplaySource`.
2. A coverage record goes into the manifest, so holes in the recording show during replay.
3. Optionally a *finalisation pass* runs on top, holding late corrections and full-rule position
   grading. It is recorded as a separate layer, so "as shown live" and "as finalised" both remain
   replayable.

### 2.3 Time model (the core design decision)

Four notions of time, never merged:

| Name | Meaning | Where it comes from |
|---|---|---|
| Event time `t` | When the fact happened, by the provider's clock | Provider, as now |
| Receipt time `rx` | When the relay received this revision | Relay clock |
| Knowledge time | When a revision became knowable | Live: `rx`. Historical: the existing reveal rules |
| Live edge | Our best estimate of the provider's "now" | The provider time carried in `clock` messages, advanced by elapsed server time |

- **Live cursor.** In live the controller sets T to the live edge minus a small *presentation delay*.
  That delay is a deliberate buffer so slightly late events don't appear "in the past"; its value is to be
  measured per provider, not invented. T never advances past the edge. When the connection drops, T
  freezes at the last edge, and the interface says so instead of counting on into the unknown.
- **Clock sync.** The browser estimates the offset between its clock and the server's from `clock`
  messages, using the round trip. Freshness is computed on the server's timeline, which fixes
  weakness 2.
- **Two replay readings.**
  - *As known* (the default for recorded live sessions): at T, only revisions whose knowledge time is
    ≤ T. This fixes weakness 1.
  - *As finalised*: the latest revision of every fact, the same as today's historical behaviour.
  - Historical files have no revisions, so both readings are identical for them. That is an
    acceptance test: every held session must replay exactly as today.

### 2.4 Ordering, corrections and recovery

- **Ordering.** The store remains order-independent. The log offset is a transport property, used for
  resumption and gap detection, never for the meaning of a fact. Facts sort by `t`, `seq`, `id`, as now.
- **Updates and corrections.** A revision is marked either as an *update* (more of the fact is now
  known) or a *correction* (a known value changed). The quality report and the interface can then show
  real corrections, such as "lap time corrected by the stewards", without flagging every sector arrival.
- **Backfill.**
  - After an upstream outage, the adapter asks the provider for the missed interval where the provider
    supports it. Backfilled revisions carry a late `rx`, which is honest: they became known late.
  - Where backfill is impossible, the coverage record keeps the hole. Completeness rules then work on
    coverage, not on assuming nothing was missed. This fixes weakness 5: bests stay marked but say
    "incomplete" for the covered interval.
- **Late joiners and reloads.** Keyframe plus tail, as above. This is the existing package guarantee,
  applied to a growing session.

### 2.5 Multiple simultaneous users

- One upstream connection per session, fanned out, so the provider sees one client whatever the audience.
- Browsers receive the same canonical events in the same order, so every viewer's snapshot at the same T is
  identical. This *convergence* property is testable: N simulated clients with different disconnect
  patterns must end with identical snapshots.
- Per-user state (selection, tab, time-shift) stays in the browser. The server holds no per-user session
  state beyond the connection.
- The audience size affects cost and, above all, **rights**: showing a feed to even one other person may be
  redistribution (section 7).

### 2.6 Security and authentication

- Identity at the edge: Cloudflare Access in front of the whole hostname, as recommended in HOSTING.md. The
  WebSocket upgrade verifies the Access token. No anonymous endpoint exists, not even for health checks with
  data.
- Provider credentials live only in the connector's secret store. Browsers never talk to the provider.
- The server accepts only `hello` from browsers; nothing a browser sends reaches the adapter or the store.
- Rate limits per identity on connections and resyncs, and connection caps per session.
- Input to the adapter is untrusted, as today's validator already assumes. The existing hostile-input tests
  extend to the transport.
- The CSP's `'unsafe-inline'` (debt) is removed before any hosted deployment, live or replay.
- A kill switch: one action stops the fan-out and removes stored session data within minutes (HOSTING.md
  blocker 6), tested before the first hosted session.

### 2.7 Where it would run (not authorised, not deployed)

- Cloudflare remains the preferred future host.
  - A Durable Object per live session holds the connector, adapter, store and fan-out. It gives a single
    instance, WebSocket hibernation and in-memory state.
  - R2 holds the canonical log, archives and packages, as HOSTING.md proposed for replay.
  - A **single-process Node relay** would implement the same protocol, for local development and as a
    fallback host. Both are driven by the same conformance tests, so the host choice stays reversible.
- Open technical questions, to verify before any hosting decision:
  - Durable Object memory and CPU limits against a full session's store.
  - How long an upstream connection can be held from a Durable Object.
  - Cost per hour with a realistic audience.

---

## 3. JPSF recommendations

**Conclusion: JPSF can serve both modes with additive changes only (a 1.3 minor version).** No existing
field changes meaning, every 1.2 file stays valid, and the store's behaviour for existing historical files
must stay identical (this will be tested by comparing snapshots of every held session). I looked for a
reason to require 2.0 and did not find one that additive kinds can't avoid. The closest was making
`pit.exit_t` nullable, which would be a breaking change; proposal C below avoids it.

Proposed additions (each to be specified in JPSF.md only after JP approves this plan, with validator and
tests changing together as §9 requires):

| # | Proposal | Why | Kind of change |
|---|---|---|---|
| A | **Knowledge time and revision history.** Define knowledge time (`rx` for received data, reveal rules for historical). The store keeps every revision and can answer "as known at T" or "as finalised". | Weakness 1. Without it, an archived live session leaks corrections into earlier moments | Semantics of `rev` extended. 1.2 data unchanged |
| B | **`amend` on revisions: `update` or `correction`** (optional; absent means `correction`, today's meaning) | Weakness 3. Live laps arrive as many updates; only real corrections should be flagged | New optional field |
| C | **New kind `pit_entry`** (stream `tyres`): a car entered the pit lane at `t`; id `pit_entry/<driver>/<t>`. The existing `pit` stays the completed transit. | Live knows the entry before the exit. Avoids making `pit.exit_t` nullable (a breaking change) | New kind |
| D | **New kind `session_clock`** (stream `session`): the provider's official remaining time, whether it is running, and the segment. The store prefers it to the derived clock and says which it used. | Weakness 8: provider fact over derivation; removes dependence on segment tables in live | New kind |
| E | **New kind `schedule`** (stream `session`): changed start time, changed race distance (`laps_scheduled`) or extended segment, with a reason | Rain delays, time-limited races and extended practice happen live; today they are fixed in the manifest | New kind |
| F | **Entry-list changes: new kind `entry`** (stream `session`): a driver added or replaced, or team colour corrected. The store widens its set of known cars. | Weakness 4. Live manifests are not final | New kind, plus a store rule |
| G | **Manifest `session.utc_offset_min` and its source** | Debt item 4: message texts quote circuit local time | New optional field |
| H | **Race-control identity from the provider's message id** when one exists (`race_control/<provider id>`), with the hash as fallback | Weakness 12: edits become corrections, not duplicates | Identity rule for new data |
| I | **`result.provisional`** (bool), with later revisions for stewards' changes | Results change after the flag; live must show "provisional" | New optional field |
| J | **Coverage and capture in the manifest**: `provenance.capture` (`batch` or `live`) and `coverage` (the intervals the live feed was connected) | Archived live sessions must show holes honestly and replay as recorded | New optional fields |
| K | **Per-stream expected rates in the manifest** (`streams.<s>.expected_interval_ms`), used for freshness thresholds | §6 thresholds are provider-specific and unvalidated | New optional field |
| L | **Adapter obligation for live: causal grading.** Live adapters may only use rules decidable at the time of the sample. An archive may re-grade, as a recorded finalisation layer. | Weakness 6 | Spec text (§8) |

**Not JPSF:**
- The transport protocol gets its own document (offsets, keyframes, clock messages).
- Connection state stays transport state. It is recorded as coverage for the archive, never as session
  facts.

**Principles preserved:**
- Unknown stays `null`.
- Provider facts and derived values stay separate and labelled.
- Rejected data is never shown.
- Positions are never invented.
- Editorial content stays out of JPSF.
- "Nothing from the future" is strengthened. In replay of recorded live data it now covers revisions too
  (A). In live it gains its mirror image, "nothing from the past presented as current": freshness on the
  server timeline, and a frozen cursor on disconnection.

---

## 4. Reusable components and required extensions

| Component | Live use | Work needed |
|---|---|---|
| `src/jpsf.mjs` validator | Reuse | New kinds and fields (section 3); a mutable entry list |
| `src/store.mjs` ingest | Extend | Revision history and knowledge time; update vs correction; entry changes |
| `src/store.mjs` snapshot | Redesign the inner loop | Incremental: cache each driver's lap table and row by series version, so a frame recomputes only what changed. The output shape is unchanged, so views are untouched. Remove or fix `_notify`'s JSON serialisation |
| Completeness rules | Extend | Work on coverage intervals, not on assuming nothing was missed |
| `src/pack.mjs` keyframes | Reuse | The same rule serves late joiners. The archiver calls `buildPackage` on the canonical log |
| `src/replay.mjs` | Extend | Retry with backoff and a cap; a shared `Source` interface (`status`, `snapshot`, `span`, `seek`, `liveEdge`) |
| `src/geometry.mjs` tracker | Reuse | Already causal; needs stored per-circuit geometry supplied before the session |
| Pit-lane learning | Extend | A per-circuit workflow: learn from earlier sessions, version, validate leave-one-out, and record provenance. Licensed source needed for any published use |
| `src/racecontrol.mjs` | Reuse | Car references from text work on live messages |
| Views (map, tower, panels, timeline) | Reuse | Timeline: a growing span and a live-edge marker. Header: mode badge and connection state. Panels: keyed rendering (debt 1), virtualised race-control list (debt 2) |
| `app/main.mjs` | Extend | A mode state machine (section 8). Works against the `Source` interface, not `ReplaySource`. Test hooks move out |
| Batch OpenF1 adapter (Python) | Unchanged | Remains the historical path. Not the basis of a live adapter |
| `build_release.mjs`, `serve.mjs` | Extend | Serve a local relay alongside the app, for development |
| Tests | Extend | Conformance tests for any adapter; convergence and fault-injection tests for the transport; a snapshot comparison guaranteeing replay is unchanged |

---

## 5. Milestone roadmap

Phase 2 is proposed as **"one foundation, two modes, proven on simulated live feeds"**.
- It ends with a live-ready product that has run through realistic faults locally and privately, and
  with no provider selected.
- Connecting a real provider is a separate, later milestone (the current plan's Phase 6). It is gated on
  written rights.
- The current PLAN.md "Phase 2 — Track map with real positions" was largely delivered in Phase 1:
  cars on the map, the pit lane and selection. Its remainder, sector boundaries from real positions,
  moves to Phase 3. If this plan is approved, PLAN.md is renumbered then, not now.

Every milestone ends as Phase 1's did: tests, screenshots where visible, a report, and JP's approval before
the next begins. **No milestone deploys anything or touches the launch or live-site branches.** All
live
testing uses local simulated feeds. Committed tests use invented data only. OpenF1-derived sessions are
used only on this machine.

### 2.0 Groundwork (debt that blocks Phase 2)
- **Objective:** make the codebase safe to change at the depth Phase 2 needs.
- **Built:**
  - split the browser checks into modules with per-check reporting;
  - one definition of the tower columns (today it is in three places);
  - test hooks moved out of `main.mjs`;
  - release-build caching (skip unchanged Brotli);
  - a **snapshot comparison harness**: snapshots of every held session at many moments, stored privately,
    compared after any engine change.
- **Dependencies:** none.
- **Deliverables:** the refactored checks, the harness, a short report.
- **Acceptance:** the same 53 browser results and 342 unit tests. The harness reports zero differences on
  all held sessions. No user-visible change.
- **Risks:** low. Refactoring tests can hide regressions, so each check's old and new output is compared.
- **Advances:** every later milestone depends on proving replay is unchanged.

### 2A JPSF 1.3 specification
- **Objective:** agree the data-model changes before any code depends on them.
- **Built:**
  - JPSF.md 1.3 text for proposals A to L (section 3);
  - the JPSF Live Transport document;
  - validator support and tests for the new kinds and fields.
- **Dependencies:** 2.0; JP's approval of the proposals.
- **Deliverables:** spec diffs, validator, tests, a decision record for each proposal.
- **Acceptance:**
  - every 1.2 file validates unchanged;
  - the test that every documented kind is known to the validator, and vice versa, passes;
  - JP approves the text.
- **Risks:** over-specifying before a real provider is known. Mitigation: each proposal is justified by
  behaviour every serious F1 feed must have (growing laps, pit entry, corrections), not by one provider.
- **Advances:** the shared data model.

### 2B Store: knowledge time and growing facts
- **Objective:** one store that is correct for historical files, recorded live sessions and live data.
- **Built:**
  - revision history with knowledge time;
  - "as known" and "as finalised" snapshots;
  - update and correction accounting;
  - `pit_entry`, `session_clock`, `schedule` and `entry` handling;
  - completeness based on coverage.
- **Dependencies:** 2A.
- **Deliverables:** the store changes and unit tests with invented sessions, including: a correction
  issued after the fact, which must not appear before its knowledge time; a lap arriving sector by sector;
  a car in the pit lane with no exit yet; a substitute driver; a delayed start; a shortened race.
- **Acceptance:**
  - the snapshot harness shows **zero differences** on every held historical session, in both readings;
  - the new tests pass;
  - the causality test is extended to revisions.
- **Risks:** this touches the heart of the engine. The harness from 2.0 is the guard.
- **Advances:** replay of recorded live sessions becomes honest; live can express its facts.

### 2C Store and views for unbounded sessions
- **Objective:** a three-hour session with rewind costs no more per frame than today's.
- **Built:**
  - an incremental snapshot (cached per-driver lap tables and rows, invalidated by series version);
  - panels keyed on the snapshot revision instead of rebuilding HTML each frame (debt 1);
  - a virtualised race-control list (debt 2);
  - removal or repair of `_notify` serialisation.
- **Dependencies:** 2B.
- **Deliverables:** the changes, a synthetic three-hour session with a suspension (invented data), and
  measurements.
- **Acceptance:**
  - the harness shows zero differences;
  - 60 fps on the throttled phone profile in every panel at 32×, on the three-hour session;
  - heap flat over the session;
  - the 1F measurements re-run and compared.
- **Risks:** caching bugs that show stale values. The harness compares cached with uncached snapshots at
  random moments.
- **Advances:** live sessions and long replays. It also closes an untested area from REVIEW-1F §4 (long
  sessions).

### 2D Source interface and mode-aware controller
- **Objective:** the controller runs replay and live through one interface, with no live data yet.
- **Built:**
  - the `Source` interface;
  - `ReplaySource` conforming to it;
  - the controller's mode state machine (section 8);
  - retry with backoff and a cap (weakness 11);
  - a `LiveSource` stub driven by an in-page scripted feed, to exercise the states.
- **Dependencies:** 2.0; ideally 2C.
- **Deliverables:** the refactor, state-machine unit tests, browser checks for each state with the
  scripted feed.
- **Acceptance:**
  - replay behaves identically (53 checks and the harness);
  - every mode transition is exercised in the browser;
  - a failing file is retried with growing delays and then reported, never retried every frame.
- **Risks:** regressions in a working controller. The checks guard it.
- **Advances:** "one product" becomes structural rather than aspirational.

### 2E Local relay and simulated live feed
- **Objective:** the whole live path running on 127.0.0.1 against realistic faults.
- **Built:**
  - a **feed simulator** that plays a JPSF session as a live stream with real timing: it stamps `rx`,
    emits laps as sector updates and pit stops from entry, and injects jitter, reordering, duplicates,
    drops, corrections, upstream outages, clock skew and slow clients;
  - a **Node relay** implementing the transport (session authority, canonical log, keyframe plus tail,
    resume by offset, clock messages);
  - a `LiveSource` over WebSocket.
  - Committed tests use invented sessions. Private recorded sessions are replayed through it only on this
    machine.
- **Dependencies:** 2A, 2B, 2D.
- **Deliverables:** the simulator, the relay, the transport conformance tests and a fault-injection suite.
- **Acceptance:**
  - **Convergence:** N clients with different disconnect patterns end with snapshots identical to each
    other, and to a batch store of the same events.
  - **Reconnect:** never a duplicate, never a silent gap; a resync is triggered and reported.
  - **Clock skew:** freshness is correct with browser clocks several seconds out in either direction.
  - **Latency:** measured and reported from relay receipt to screen.
- **Risks:** simulated faults are only as realistic as our imagination. Mitigation: the fault list is
  reviewed against each candidate provider's documentation at provider selection.
- **Advances:** the live architecture, proven without a provider.

### 2F Live interface
- **Objective:** a clearly identifiable, trustworthy live mode in the established JP Pit Wall identity.
- **Built:** everything in section 8:
  - the mode badge;
  - connection and freshness indicators;
  - live-edge and time-shift controls;
  - disconnection behaviour;
  - the end-of-session transition.
  If JP wants it, this milestone also covers labelling of tight packs on the map (debt 5, residual).
- **Dependencies:** 2D, 2E.
- **Deliverables:** the interface, browser checks driven by the simulator's faults, screenshots on desktop,
  laptop, tablet and phone, and a report.
- **Acceptance:**
  - every live state is reachable and correctly labelled;
  - nothing stale is ever shown as current in the fault suite;
  - replay is unchanged;
  - JP's visual review.
- **Risks:** interface clutter. Mitigation: indicators appear only when something is wrong, with a calm
  default.
- **Advances:** the product face of live.

### 2G Archive: live session to replay
- **Objective:** a session seen live becomes a replay, in both readings, without a separate pipeline.
- **Built:**
  - the archiver (canonical log → package with coverage);
  - an optional finalisation layer (late corrections, full-rule grading);
  - "as shown live" and "as finalised" in the replay interface.
- **Dependencies:** 2B, 2E.
- **Deliverables:** the archiver, tests, a comparison report between live and archived snapshots.
- **Acceptance:**
  - the archived replay "as shown live" equals the live snapshots at sampled moments exactly;
  - "as finalised" differs only where a recorded finalisation explains it;
  - coverage holes are visible during replay.
- **Risks:** archive rights. Storing a provider's live data may itself be restricted. This is an open
  licensing question, so the archiver is built and tested only on simulated feeds.
- **Advances:** closes the loop: live → archive → replay, one product.

### 2H Live adapter kit, geometry and session rules
- **Objective:** everything a future live adapter needs that does not depend on which provider is chosen.
- **Built:**
  - a JavaScript adapter kit (id rules, validation, quality report, revision emission, causal position
    grading);
  - a per-circuit geometry workflow (learn from earlier sessions, version, leave-one-out validation,
    provenance);
  - segment rules from the public sporting regulations, with sources;
  - circuit UTC offsets from a public source (debt 4);
  - adapter conformance tests any future adapter must pass.
- **Dependencies:** 2A, 2B.
- **Deliverables:** the kit, conformance tests, geometry records with provenance, and a report on how
  causal grading compares with today's batch grading on held sessions (privately).
- **Acceptance:**
  - the simulator's adapter passes conformance;
  - causal grading's differences from batch grading are measured and documented;
  - geometry exists and validates for every circuit we hold sessions for;
  - no provider connection exists.
- **Risks:**
  - causal grading may let through positions that batch grading rejects; this is measured, not assumed;
  - geometry derived from OpenF1 stays private and cannot serve a published product.
- **Advances:** shortens the provider milestone to "write one adapter against a known kit".

### 2I Hosting and security prototype (local only)
- **Objective:** show the relay and app can run on the preferred platform with real access control,
  without deploying.
- **Built:**
  - the relay as a Durable Object, runnable under Cloudflare's local emulator if it installs here (this
    environment cannot reach Cloudflare itself);
  - Access-token verification on the WebSocket upgrade;
  - rate limits;
  - CSP without `'unsafe-inline'` (debt);
  - robust import rewriting in the release build (debt);
  - a kill switch, designed and tested locally;
  - a written threat model.
- **Dependencies:** 2E.
- **Deliverables:** the prototype, its tests, the threat model, and a cost model with stated assumptions.
- **Acceptance:**
  - the transport conformance tests pass against both the Node relay and the local Durable Object;
  - an unauthenticated request is refused in tests;
  - nothing is deployed.
- **Risks:** the local emulator may not match production limits. These are listed as unverified.
- **Advances:** readiness for an authorised hosted trial, when and if rights allow.

**After Phase 2 (not proposed now):**
- **Provider selection and contract.** JP's commercial decision, with written rights.
- **Then the provider adapter and a private live trial** through practice sessions.
- **Then Phase 3** (telemetry), which builds on 2C's keyed panels.

**Sequencing at a glance:**

```
2.0 → 2A → 2B → 2C ─┐
            └→ 2H   ├→ 2D → 2E → 2F
                    │         └→ 2G
                    └────────→ 2I (after 2E)
```

2H can run alongside 2C to 2E. 2F and 2G can run in either order.

---

## 6. Technical debt mapping

Nothing is dropped. Where this plan proposes moving an item, the reason is given; the move takes effect
only if JP approves.

| Item (source) | Current milestone | Proposed | Reason for any change |
|---|---|---|---|
| 1. Panels rebuild HTML every frame (REVIEW-1F §5) | Phase 3 | **2C** | Live and long sessions make it matter before telemetry |
| 2. Race-control list not virtualised (REVIEW-1F §5) | Phase 6 | **2C** | A live session with rewind grows it without limit; measured in 2C, not left to go-live |
| 3. Message types from keyword rules (REVIEW-1F §5) | Phase 6 | Provider milestone, with an adapter-kit interface in **2H** | The rules belong to a provider's wording; the kit makes them a per-adapter table |
| 4. Local times unconverted (REVIEW-1F §5) | Phase 2 | **2A** (field) + **2H** (data) | Unchanged in substance |
| 5. Map labels, residual: tags hidden in packs (REVIEW-1F §5) | Phase 2 | **2F**, if JP wants it | Optional; interface decision |
| CSP `'unsafe-inline'` | Public release gate | **2I** | Any hosted trial, even private, should not carry it |
| Release build rewrites imports with a regex | Public release gate | **2I** | Same |
| Browser checks in one script | Start of Phase 2 | **2.0** | Unchanged |
| Brotli rebuilt every time | Phase 2 | **2.0** | Unchanged |
| Test hooks in `main.mjs` | Phase 2 | **2.0** (moved), **2D** (controller) | Unchanged |
| Per-driver best sectors | Phase 3 | Phase 3 | Unchanged |
| Tower columns defined in three places | Phase 2 | **2.0** | Unchanged |
| Label placement at 10 per second | No action | No action | Unchanged |
| Pit-lane entry times derived; stationary times may be filled later (COMMAND_CENTRE) | Known limit | **2H** (causal rules), **2G** (finalisation) | Live changes what is knowable when |
| No headshots or team logos (licensing) | Known limit | Unchanged | Licensing, not engineering |
| Untested: real devices, Safari and Firefox, accessibility, touch gestures (REVIEW-1F §4) | — | Before any hosted trial (after 2I); touch gestures in **2F** | Live is watched on phones; real-device testing can't stay deferred past a hosted trial |
| Untested: sprint, wet and safety-car-finish sessions | — | **2E** simulator scenarios (invented), plus real sessions privately when available | — |
| Untested: three-hour session | — | **2C** | — |
| New: corrections leak into earlier replay moments (this review) | — | **2B** | Weakness 1 |
| New: no retry backoff (this review) | — | **2D** | Weakness 11 |
| New: live clock would use placeholder segment lengths (this review) | — | **2A** + **2H** | Weakness 8 |
| New: position grading not causal (this review) | — | **2H** | Weakness 6 |
| New: immutable manifest (this review) | — | **2A** + **2B** | Weakness 4 |
| New: race-control ids hash the text (this review) | — | **2A** | Weakness 12 |
| New: browser and relay clocks compared directly (this review) | — | **2E** | Weakness 2 |
| HOSTING.md §6 blockers (licence, repo hygiene, access control, package Worker, circuit-trace licensing, takedown) | Public release gate | Unchanged; 2I prototypes access control and the takedown path | — |

---

## 7. Licensing and infrastructure

**The technical architecture and the commercial decision are separate.** Phase 2 as proposed needs no
rights beyond those we already rely on for private work, because it uses simulated feeds and keeps
OpenF1-derived data on this machine.

| Can be done privately now | Must wait for written rights |
|---|---|
| Everything in milestones 2.0 to 2I | Choosing, contracting or connecting a live provider |
| Simulated feeds with invented data (committed) | Any hosted deployment carrying real session data, live or replay |
| Replaying held OpenF1 sessions through the local relay on this machine | Storing a provider's raw or processed live data on any third-party platform |
| Local emulation of the hosting platform | Showing live or replayed data to anyone other than JP |
| Geometry learnt from held sessions, kept private | Using that geometry in anything published (it must be re-derived from licensed data) |

**Questions any provider agreement must answer before integration.** These are not assumptions; each
needs a written answer:
1. Display to whom: JP alone, named users, or the public?
2. Archive: may we store the feed and replay it later, and for how long?
3. Derived data: may we publish derived values (locations, classifications, clocks)?
4. Positions: are car positions included, at what rate, and in what coordinate frame?
5. Corrections: how are they signalled (ids, revisions)?
6. Clock: what is the provider's time base, and is there a heartbeat?
7. Backfill: can a missed interval be re-requested?
8. Latency: what is the guaranteed delay from the track?
9. Pricing: per viewer, per session or flat?

A paid subscription to any service is not treated as permission to redistribute.

**Circuit traces** on the public site come from F1 live-timing circuit data via the MultiViewer API
(stated in each file). Their licensing has not been reviewed (HOSTING.md blocker 5). This affects the live
product equally.

**Infrastructure.** Cloudflare remains the preferred future platform (HOSTING.md), now with a Durable
Object per live session. Costs, limits and connection durations are unverified until 2I, and even then
only against a local emulator.

**Operations.** A live product has an on-call dimension that replay doesn't: race weekends, time zones
and provider outages.
- For a one-person project the design must fail safe: disconnection is shown honestly and the archive
  holds the holes.
- Monitoring and alerting for the relay belong in the trial that follows Phase 2.

---

## 8. Interface direction for live

The existing identity stays:
- the dark surface, the gold accents and the serif event title;
- the map as the main element;
- the tower and panels in their current places;
- the header's mode badge in the position where HISTORICAL REPLAY already sits.

Live changes states, not layout.

**Mode state machine (controller):**

| State | Meaning | What the screen shows |
|---|---|---|
| REPLAY | An archived or historical session | As today: HISTORICAL REPLAY badge, full timeline |
| LIVE | Connected, following the live edge | **LIVE** badge (a dot plus "LIVE"; its colour must not be mistaken for the flag chip beside it, which already uses green, yellow and red); timeline grows, with the live edge marked; speed controls hidden |
| LIVE, BEHIND | The viewer rewound within the live session | Badge "LIVE · 2:13 BEHIND" with a **Go live** button; replay controls available up to the edge |
| DELAYED | Connected, but a stream is past its delay threshold | Badge stays LIVE; affected cells and cars fade and say "delayed" (the existing per-car and gap-stale states); a small freshness note names the stream |
| RECONNECTING | Connection lost | Banner: "Connection lost: showing the session as of 14:03:21 UTC (12 s ago). Reconnecting…". The cursor freezes; positions age into "delayed" then "lost" by the existing rules; clocks stop with a label, never counting on from a guess |
| UPSTREAM DOWN | Our relay is connected but the provider is not | Same as above, worded as the provider's outage, not the viewer's connection |
| ENDED | The session finished; archive in progress | Badge "SESSION ENDED"; the final state stays on screen; a note says when the replay is ready |
| ARCHIVED | The archive exists | Offer to switch to REPLAY, with "as shown live" and "as finalised" |

**Principles:**
- Indicators appear when something is wrong. A healthy live session looks calm.
- Nothing stale is ever presented as current. This rule is already in the store; live makes it visible.
- Provisional results are labelled provisional until final.
- Corrections that matter (a deleted lap, a changed result) get a brief notice in race control's panel, as
  a JP Pit Wall note, clearly separate from official messages.
- Time-shifting is "replay inside live": the same timeline and the same controls, bounded by the live
  edge.
- Phones get the same states, compact. The phone header from the Phase 1 closure has room for the badge
  and one status word.

---

## 9. Risks, dependencies and open decisions

**Risks:**
1. **Rights may be unobtainable at a sensible cost.** The product would then remain a private replay tool,
   and Phase 2's live work would sit unused. Mitigation: most of Phase 2 improves replay too (2.0, 2B,
   2C, 2D, 2G's coverage), and the live-specific work (2E, 2F, 2I) is last in each chain.
2. **Simulated faults differ from a real provider's.** The design may meet surprises at integration.
   Mitigation: fault scenarios reviewed against provider documentation at selection, and a private trial
   through practice sessions before any race.
3. **Causal grading is weaker than batch grading.** Live positions may be less clean than replay. This is
   measured in 2H, shown honestly, and corrected in the archive's finalisation layer.
4. **Geometry coverage.** Live needs every circuit's pit lane in advance. We hold six. Licensed data must
   supply the rest, and the quality of learnt geometry for new or changed circuits is unknown.
5. **Engine changes at the core (2B, 2C).** The snapshot comparison harness is the guard. It must exist
   first (2.0).
6. **Platform limits** (Durable Object memory, CPU, connection time) are unverified until 2I, and only
   locally.
7. **One-person operations** during live sessions.

**Dependencies outside engineering:**
- JP's approval of this plan, then of the JPSF 1.3 text (2A) before any engine change.
- The provider agreement: after Phase 2; it gates any live integration.
- The circuit-trace licensing review: gates any publication.

**Open decisions for JP:**
1. Approve Phase 2 as "one foundation, two modes, proven on simulated feeds", with the provider as a
   separate later milestone?
2. Approve the proposed debt moves: items 1 and 2 to 2C; the CSP and import rewriting to 2I?
3. Should recorded live sessions replay "as shown live" by default (recommended), with "as finalised" as
   the option?
4. Is a live "time-shift" (rewind within a live session) wanted? It costs 2C and 2D work that pure live
   viewing would not need.
5. Which live audience to design for first: JP alone, or named users? It changes 2I's access-control
   work and, more importantly, the rights question.
6. Should tight-pack labelling on the map (debt 5, residual) be part of 2F?
7. The Node relay alongside the Cloudflare design: keep both (recommended, for local development and
   reversibility), or Cloudflare only?
