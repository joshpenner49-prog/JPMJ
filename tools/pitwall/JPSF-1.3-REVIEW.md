# JPSF 1.3 draft, revision 2: review pack

> Companion to `JPSF-1.3-DRAFT.md` (revision 2). **For review. Nothing here is implemented or approved for
> implementation.** No file under `src/`, `adapters/`, `app/` or `test/`, no existing data format and `JPSF.md`
> itself have been changed. This pack holds traceability, the effect on the existing engine, the decision
> register and the validation strategy. It describes effects and checks, not an implementation plan. What
> changed since revision 1 is in `JPSF-1.3-CHANGES.md`.

---

## 1. Traceability

### 1.1 JP's eight topics

| # | Topic | Draft sections |
|---|---|---|
| 1 | Knowledge time, late arrivals, corrections | §1.5, §1.7, §1.8, §2, §5.6 |
| 2 | Clock mapping | §1.1–§1.4, §1.6, §1.9, §3 |
| 3 | As known versus as finalised | §4 |
| 4 | Corrections and revisions | §2, §3 |
| 5 | Causal position grading | §7 |
| 6 | Growing facts | §5 |
| 7 | Provenance and coverage | §6, §3 |
| 8 | Backward compatibility | §8 |

### 1.2 JP's review of revision 1

| Item | Where answered |
|---|---|
| D3: revisit the estimator; monotonicity is not conservativeness | §1.4.2–§1.4.5; E6 now conditional; clamp analysis §1.4.3 |
| D7: persist `a` so every `kt` can be audited | §3 (L1–L6, audit §3.4) |
| D8: explicit pending, buffering or rejection policy | §5.6 (G19, G25, G30–G34) |
| D12: defer QC4/QC5 numbers | §7.5 |
| D17: no first-arrival-wins; resolve the conflict with T-5 | §2.2 (V6, V12–V16) |
| D20: technical fail-closed safeguard | §8.2 (B3–B7) |
| Revision 1: substitution must deactivate the replaced driver | §5.5 (G16, G17, G28) |
| Revision 2: estimator mathematics | §1.4.3 (delay, drift, expiry, monotonicity, reconnection), guaranteed vs conditional |
| Revision 3: out-of-order entry events; effect on `a` and `kt` | §5.6, §9.7, L6 |
| Revision 4: grading boundary conditions | §7.2 (Q4–Q9), §7.5 (QC9), §4.6 below |
| Revision 5: D, H and latency honestly | §1.7 (K16–K19), §6.2 `presentation_delay_basis`, LM2 |
| Revision 6: worked examples consistent | §9, re-derived; corrections listed in `JPSF-1.3-CHANGES.md` |

### 1.3 The approved proposals A–L (PHASE2-PLAN.md §3)

| Plan | Proposal | In revision 2 | Relation to plan |
|---|---|---|---|
| A | Knowledge time and revision history | §1.5, §2, §3 | Made concrete: `kt`, acceptance time in the canonical log (D1, D7) |
| B | `amend` | §2.1 | Extended with `retraction` (D5, approved) |
| C | `pit_entry` | §5.2 | As planned |
| D | `session_clock` | §5.3 | As planned; race time limit (D10, approved) |
| E | `schedule` | §5.4 | As planned |
| F | `entry` | §5.5, §5.6 | Extended: `withdraw`, active `replaces`, pending policy (D8, D23) |
| G | `utc_offset_min` | §6.6 | As planned |
| H | Race-control provider ids | §2.3, §6.4 | As planned, with `id_basis` |
| I | `result.provisional` | §5.7 | As planned |
| J | Capture and coverage | §6.1–§6.3, §3 | Moved from the manifest to `capture.json` and the log (D7, approved) |
| K | Expected rates | §6.4 | Informative only (D11, approved) |
| L | Causal grading | §7, §4.3 | As planned, with criteria and boundary rules |

### 1.4 Additions beyond A–L

| Addition | Needed for | Decision | Status |
|---|---|---|---|
| Envelope `kt` | Proposal A, auditable | D1 | Approved |
| `amend: "retraction"` | Topic 4 | D5 | Approved |
| `layer: "final"` | Finalisation | D6 | Approved |
| `capture.json` | Topics 2, 7 | D7 | Approved |
| Canonical log records (§3) | D7's audit requirement | D7 | Persistence defined; awaiting confirmation |
| Snapshot fields for live captures only | Holes, time limits, reading | D14, D10 | Approved |
| Monotonic server clock (K15) | Stable S for E and the audit | D24 | New |
| Plausibility guard (E9) | Bounding optimism the clamp cannot undo | D21 | New |
| Conflict quarantine (V12–V16) | D17 | D17 | Revised |
| Pending set and its log records (G19–G34) | D8, revision 3 | D8, D22 | Revised / new |
| `entry` `withdraw`, active `replaces`, row rule | Revision 1 | D23 | New |
| Manifest `requires`; `events.req.jsonl`; `PACK_VERSION` 2 | D20 | D20 | Revised |

Definitions added without new fields: information time τ (K16), the lateness rules K17–K19, the revised R1,
R8. No new requirement is placed on historical (batch) sessions.

---

## 2. Effect on the existing session engine

"Batch effect" is the effect on every session held today; B1 requires it to be none.

| Change | Engine today | Effect when implemented | Batch effect |
|---|---|---|---|
| Revision history (V1) | `ingest` replaces the old event | Facts keep revisions; series resolve each fact at K | None |
| Cutoff K (§1.6) | `snapshot(T)`; lookups use `t ≤ T` | `snapshot(T, K)`; each lookup resolves facts at K first | None (K7) |
| Conflict withholding (V12) | Same rev, no rx: first arrival kept, later counted `stale_correction` | Both kept; fact withheld while both admitted; sampled kinds unknown (V14) | None: no held session has a repeated id (V-5) |
| `amend` accounting (V11) | one `corrected` counter | separate counters | Counters 0 |
| Retraction | impossible | validator exemption; selection may yield absent | None |
| Pending (§5.6) | unknown car: rejected | authority: pending set with release and expiry; batch: entry state resolved from the whole file first (G32); viewer: resync | None: no `entry` events |
| Entry state and rows (G16–G17, G28) | rows for every manifest driver at every T | rows for active cars and cars with facts | None: every manifest car is active at every T |
| Canonical log (§3) | none | the authority appends records; archive keeps `log.jsonl` | None |
| Compaction, keyframes (V10) | latest-only rule; `buildPackage` refuses repeated ids | per (fact, revision) for live captures; `PACK_VERSION` 2 | None: `PACK_VERSION` 1 |
| `pit_entry`, `session_clock`, `schedule`, `result.provisional` | absent | as §5 | None |
| Freshness in S (K13) | `now()` defaults to the browser clock | `now()` is the server-time estimate | None: replay does not read `now()` |
| Coverage (§6.3) | batch `gap` flag | live captures add `coverage` and a `withheld_because` reason | Omitted for batch |
| `requires` (B3–B5) | not read | 1.3 reader refuses unknown features; storage forms as B5 | Absent: no effect |
| Validator | 15 kinds | 19 kinds; new envelope, manifest and log-record checks; parity test extended | Every 1.2 file validates (V-1) |
| Batch OpenF1 adapter | writes `"jpsf": "1.1"` | unchanged | None |
| Views, controller | replay only | not changed by 1.3 itself (2D, 2F, 2G) | None |

---

## 3. Decision register

Status: **Approved** (JP, review of revision 1); **Revised** (changed in response; awaiting approval);
**New** (raised by revision 2; awaiting approval). Recommendation first.

| # | Decision | Status | Revision 2 position | Alternative |
|---|---|---|---|---|
| D1 | `kt` in the envelope; `a` in the canonical log | Approved | As approved; association defined (L3) | — |
| D2 | D constant per session, measured | Approved | As approved; K17 states it guarantees nothing | — |
| D3 | Live-edge estimator | **Revised** | Windowed minimum offset, clamped; reset on reconnection (E7); stall on empty window (E8); plausibility guard (E9, D21); establishment (E10). Properties split into guaranteed and conditional (§1.4.3) | A provider-supplied clock used directly (if one exists); an averaging estimator (can be optimistic; not recommended) |
| D4 | Time-shift cutoff K = T + D | Approved | — | — |
| D5 | Retraction | Approved | — | — |
| D6 | `layer: "final"` | Approved | — | — |
| D7 | `capture.json` | Approved, persistence required | `a` persisted as the `a` of each log record; every input to E is a log record ordered by offset; `capture.json` holds configuration and re-derivable summaries only. **Please confirm** that clock observations and upstream transitions live in the log (needed for an unambiguous order), not in `capture.json` as revision 1 said | Keep observations in `capture.json` and define a tie-break between files (more fragile) |
| D8 | Out-of-order entry events | **Revised** | Authority pending set: release on activation with `a`/`kt` at release; expiry after `P_max`; bounded; logged. Batch: whole-file entry resolution. Viewers: resync | Reject immediately (loses facts on any reordering); unbounded buffering (denial-of-service risk) |
| D9 | Bests under coverage holes | Approved | — | — |
| D10 | `limit_remaining_s` in races | Approved | — | — |
| D11 | `expected_interval_ms` informative | Approved | — | — |
| D12 | Grading criteria | Approved; numbers deferred | QC1–QC3, QC6, QC7 mandatory; QC9 added (**please approve**); QC4, QC5 numbers after 2H | — |
| D13 | Post-session revisions are finalisation | Approved | — | — |
| D14 | Live-only snapshot fields | Approved | — | — |
| D15 | Separate Live Transport document | Approved | Not yet drafted; follows approval of this spec | — |
| D16 | 2A implementation = `JPSF.md` text, validator and its tests only, on explicit go-ahead | Approved | — | — |
| D17 | Conflicting revisions | **Revised** | First-arrival-wins removed. Conflicts are withheld (quarantined) while both are admitted, judged at K, resolved only by a superseding revision; sampled kinds become unknown. T-5/R8 now hold without exception | Reject the second arrival (order-dependent: rejected); pick by content hash (deterministic but arbitrary, would show a possibly wrong value) |
| D18 | Corrected time inside an id | Approved | — | — |
| D19 | Retracted message absent | Approved | — | — |
| D20 | Version safety | **Revised** | `requires` must-understand list; 1.3+ readers refuse unknown major or feature; sessions with required features never stored as `events.jsonl` and packaged as `PACK_VERSION` 2, which today's `ReplaySource` already refuses. Residual risk LM4 documented | A major version (`"2.0"`) for live captures: closes LM4, but breaks the "additions only" versioning and the claim that 1.3 is minor |
| D21 | Plausibility guard J, M | **New** | Adopt E9; J and M measured on the provider (2E/2H) | No guard (a single bad stamp shifts the edge until it expires, §1.4.3) |
| D22 | Pending timeout and bounds | **New** | `P_max`, per-car and total bounds set from measurement in 2E and recorded in `capture.json` | Fixed values now (no evidence) |
| D23 | Entry-list semantics | **New** | `add`/`withdraw`/`update`; `replaces` withdraws the replaced car; rows for active cars and cars with facts; entry changes never hide facts | `replaces` informative and an explicit `withdraw` required (two events to get one meaning right) |
| D24 | Server time from a monotonic clock anchored to UTC (K15) | **New** | Adopt | The system clock (can step; would break a non-decreasing `a` and the estimator) |

---

## 4. Validation strategy

All committed tests use invented data only. Anything derived from OpenF1 stays on this machine and is never
committed, published or deployed. Nothing below is built until the specification is approved (D16).

### 4.1 Specification checks (2A implementation step, after approval)

| ID | Check | Pass |
|---|---|---|
| V-1 | Every held session validates unchanged under the 1.3 validator. | All nine; zero new rejections. |
| V-2 | Doc-validator parity extended to 19 kinds, the new envelope fields, the manifest fields and the log record types. | Passes. |
| V-3 | Each rule with a validation consequence (V2, V3, V16, G20, K3, F1, L1–L6, B3) has a positive and a negative invented example. | As the rule says. |
| V-4 | Every example in the draft's §9 and the table in §1.4.4 is machine-checked by a reference evaluator of E, selection and the reveal rules, written independently of the store. | Every row reproduced. |
| V-5 | No held session contains two events with the same id (so V12 cannot change them). | Zero on all nine. |

### 4.2 Backward compatibility and version safety

| ID | Check | Pass |
|---|---|---|
| B-1 | 2.0 harness, FULL, all nine held sessions, as known and as finalised, against the frozen baseline. | Zero differences; digests equal to the baseline's. |
| B-2 | Whole, chunked and package comparisons. | Zero differences. |
| B-3 | Unit tests (343) and browser checks (53). | Same names, all pass. |
| B-4 | Harness self-test: the 15 existing mutants and the new ones (§4.5). | All detected. |
| F-1 | Today's `ReplaySource` given an invented `PACK_VERSION` 2 package. | Refuses with "Unsupported package version 2". |
| F-2 | Today's `build_pack.mjs` and `derive_locations.mjs` given an invented live-capture directory. | Fail; no package written. |
| F-3 | Today's `SessionStore` given invented `log.jsonl` records. | Every record rejected; empty snapshot. |
| F-4 | The 1.3 reader given unknown major, unknown `requires` feature, and a higher minor with no unknown feature. | Refuses, refuses, opens. |
| F-5 | The residual path LM4 (unwrapped live events into a 1.2 store) demonstrated and documented, not hidden. | Behaviour recorded in the report. |

F-1 to F-3 run unchanged 1.2 code against invented inputs; they change no code.

### 4.3 Live edge and audit

Invented clock sequences with a known ground truth π (the simulation knows it):

| ID | Check | Kind |
|---|---|---|
| E-1 | E never decreases; E(s) is unchanged by any record after s (prefix invariance). | Guaranteed: must always pass, under adversarial inputs |
| E-2 | Freeze while down; reset on reconnection; stall on an empty window; establishment. | Guaranteed |
| E-3 | Rate 0 or 1 between admitted observations; forward jumps only at admitted observations. | Guaranteed |
| E-4 | With A3, A9 and A10 true (random delays above a floor, drift within ρ_max): E ≤ π throughout. | Conditional: must pass when its assumptions hold |
| E-5 | Backward provider step Δ: optimism ≤ Δ and lasts ≤ W + Δ. Single stamp ahead by X ≤ J: optimism ≤ X. Stamp ahead by X > J: excluded unless confirmed by M. | Bounds of §1.4.3 |
| E-6 | Floor rise δ: stall ≤ δ; floor fall: jump ≤ current lag. | Bounds |
| E-7 | A-1 audit (§3.4) recomputes every `kt` of invented captures exactly. | Guaranteed |
| E-8 | Tampering (change one `a`, one `kt`, remove a `clock` record, reorder two records, drop a `pending_expired`): the audit fails, naming the record. | Guaranteed |

### 4.4 Readings, revisions, entries and pending (invented sessions)

| ID | Property | Rules |
|---|---|---|
| T-1 | No future knowledge. | R2 |
| T-2 | Finalised is latest (reduced-session comparison). | R3 |
| T-3 | Every AK/AF difference attributed. | R4 |
| T-4 | Monotone knowledge, with conflicts appearing and resolving. | R6, V13, V15 |
| T-5 | Order independence: every permutation and duplication, **including conflicting pairs**, gives identical snapshots in both readings. No exception. | V6, R8 |
| T-6 | Conflicts: withheld while both admitted; not before the second's `kt` in AK; sampled kinds unknown; resolved by a higher rev. | V12–V15 |
| T-7 | Clock independence: shifting server or viewer clocks by ±30 s changes no `kt`, snapshot or freshness label. | K1, K13, K15 |
| T-8 | Live equality: last authority snapshot per displayed cursor value equals AK. | R1, K11 |
| T-9 | Keyframe exactness with revisions. | V10 |
| T-10 | Pending release: `kt(released) ≥ kt(releasing record)`, `a` after it in offset order, content unchanged. | G25, L6 |
| T-11 | Pending expiry and bounds: expired revisions never shown; counted; logged. | G30 |
| T-12 | Entry state machine: add, withdraw, `replaces`, re-add, no-op transitions, ties at one `t`. | G16, G28 |
| T-13 | Rows: active cars, or cars with facts; a retroactive withdrawal never hides accepted facts. | G17, G31 |
| T-14 | Batch entry resolution independent of line order. | G32 |
| T-15 | Viewer meeting an unknown car requests resync. | G33 |
| T-16 | Lateness: λ computed from τ; on-time fractions in the summary equal those recomputed from the log. | K16, K17 |

### 4.5 Growing-fact scenarios and mutants (invented, committed)

Scenarios with expected snapshots at named moments in both readings: the eleven timelines of §9, plus a car
retiring in the pit lane, a segment with no provider clock, hashed race-control ids, partial and refused
backfill, and a pending revision that expires.

New mutants, each of which some scenario must detect: cutoff off by D; `kt` ignored; retraction ignored;
finalisation admitted as known; `pit_entry` never closed; provider clock ignored; schedule applied before its
`t`; entry applied before its `t`; `replaces` ignored; conflict resolved by first arrival; pending released
with the receipt time instead of the release time; window not reset on reconnection; clamp removed.

This responds to the Phase 2.0 finding that held data cannot exercise live-only rules (the M8 limitation).

### 4.6 Causal grading (2H)

**Boundary scenarios, invented feeds, committed.** Each states the expected decision for every sample and the
criterion it exercises:

| # | Scenario | Exercises |
|---|---|---|
| CG-1 | Outlier evidence (return to course) arrives within H | Q2, QC1 |
| CG-2 | The same evidence delayed beyond the point of decision | Q4 (held longer, never accepted early), QC1 |
| CG-3 | A same-`t` duplicate arriving after the first was emitted | Q8, V16, QC2 |
| CG-4 | A bad crossing found at lap start, after the lap was shown | Q5, QC2, QC3 |
| CG-5 | Two candidate crossings near the line, the nearer arriving out of order | Q8, QC2 |
| CG-6 | A lap-start revision corrected after decisions were made | Q9 |
| CG-7 | An outage inside the hold window, backfill received / refused / unsupported | Q6, QC9 |
| CG-8 | Reconnection without backfill: the first lap cannot be checked | Q7 (batch parity) |
| CG-9 | Samples reordered within H and beyond H | Q8, M6 |
| CG-10 | Session end during a hold | Q6 (decided as batch would with what is held) |
| CG-11 | A grader mutant that decides before the hold, one that ignores holes, one that retracts in the live layer | QC1, QC9, Q1 (must be detected) |

**Held-session replays, private and local only.** Each held session's raw position samples replayed through
the causal grader under several invented delivery models (constant; jitter; heavy-tailed; bursts), with
injected outages and reordering. Report M1–M8 per car and session; QC1–QC3, QC6, QC7 and QC9 must pass; QC4 and
QC5 are reported as evidence for JP's thresholds (D12). Only aggregate numbers appear in the report; no sample,
position or derived location is committed.

### 4.7 Rule-to-test map (revised semantics)

| Rules | Tests |
|---|---|
| E1–E10 | E-1 to E-6, V-4 (§1.4.4) |
| K3–K19 | E-7, T-1, T-7, T-8, T-16 |
| L1–L6 | V-3, E-7, E-8, T-10 |
| V1–V16 | V-3, V-5, T-2, T-5, T-6, T-9 |
| R1–R8 | T-1 to T-5, T-8, B-1 |
| G1–G34 | §4.5 scenarios, T-10 to T-15 |
| P1–P4 | §4.5 scenarios (outage timelines) |
| Q1–Q9, QC1–QC9 | CG-1 to CG-11, held replays |
| B1–B7 | B-1 to B-4, F-1 to F-5, V-1 |

---

## 5. Limitations carried forward

From this draft (§10.3 of the draft): LM1 the edge's absolute lag is unobservable; LM2 D guarantees nothing;
LM3 attributed false acceptances are unavoidable; LM4 the residual 1.2 path; LM5 pending expiry can lose
revisions; LM6 conflict withholding can hide a fact; LM7 parameters unmeasured.

From the Phase 2.0 closure (unchanged): held-data limits and the need for synthetic scenarios (M8); map label
placement debt (2F); the iPad hitch under observation; the unsaved release-cache logs; test hooks in the
release build (2I).

---

## 6. What this revision does not do

- It does not change `JPSF.md`, `src/`, `adapters/`, `app/`, `test/` or any existing data format.
- It does not begin 2A's implementation step, 2B or any later milestone.
- It does not choose a provider or set D, W, J, M, H or `P_max`.
- It does not draft the Live Transport document (D15: after this specification is approved).
