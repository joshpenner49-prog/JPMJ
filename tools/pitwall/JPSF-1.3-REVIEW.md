# JPSF 1.3 draft: review pack

> Companion to `JPSF-1.3-DRAFT.md`. **For review. Nothing here is implemented or approved.** No file under
> `src/`, `adapters/`, `app/` or `test/`, no data format and `JPSF.md` itself have been changed. This pack
> holds what the specification deliberately does not: traceability to the approved Phase 2 plan, the effect of
> each change on the existing engine, the outstanding decisions and the proposed validation strategy. It
> describes effects and checks, not an implementation plan.

---

## 1. Traceability

### 1.1 JP's eight required topics

| # | Topic | Draft sections |
|---|---|---|
| 1 | Knowledge time, late arrivals, corrections | §1.5 (K3–K8), §1.7, §2 |
| 2 | Clock mapping: event, receipt, server and replay time | §1.1–§1.4, §1.6, §1.8 |
| 3 | As known versus as finalised | §3 (R1–R7), §1.6 table |
| 4 | Corrections and revisions without destroying knowledge | §2 (V1–V11) |
| 5 | Causal position grading: measurable criteria; live versus historical | §6 (Q1–Q5, M1–M7, QC1–QC8) |
| 6 | Growing facts: pit entry, session clocks, schedules, entry lists, provisional results | §4 (G1–G24) |
| 7 | Provenance, coverage, missing data, expected rates, confidence | §5 (P1–P4) |
| 8 | Backward compatibility | §7 (B1–B2) |

JP's plan-approval clarifications are each answered: event, receipt and knowledge time and the live edge are
defined in §1.2; the cursor-to-knowledge cutoff is K11 (K = T + D); presentation delay, late arrivals,
backfill and corrections are defined in §1.6 and §1.7; the two readings have independent criteria R1–R6;
causal grading has metrics and a comparison with batch grading on held sessions (§6.4), including
disagreements (M1), rejected positions (M3), false-acceptance risk (M2, QC1–QC4) and the effect on displayed
positions (M4), with withholding preferred to inaccuracy (Q2, QC8).

### 1.2 The approved proposals A–L (PHASE2-PLAN.md §3)

| Plan | Proposal | In the draft | As planned? |
|---|---|---|---|
| A | Knowledge time and revision history | §1.5, §2.4 | **Made concrete**: the plan said "semantics of `rev` extended"; a precise, reproducible definition needs a stored value, so the draft adds the envelope field `kt` and the capture record's clock observations (D1, D7). |
| B | `amend`: update or correction | §2.1 | **Extended** with `retraction` (D5). |
| C | `pit_entry` | §4.2 | Yes |
| D | `session_clock` | §4.3 | Yes; the race time-limit reading is D10. |
| E | `schedule` | §4.4 | Yes |
| F | `entry` | §4.5 | Yes; ordering rule D8. |
| G | `session.utc_offset_min` and source | §5.6 | Yes |
| H | Race-control identity from provider ids | §2.3 V8, §5.4 `id_basis` | Yes, plus the declared `id_basis` field. |
| I | `result.provisional` | §4.6 | Yes |
| J | `provenance.capture` and coverage | §5.1–§5.3 | **Moved**: the plan put coverage in the manifest; the draft puts it in a separate capture record, because the manifest is sent first and never changes while coverage grows (D7). |
| K | `streams.<s>.expected_interval_ms` | §5.4 | **Narrowed**: informative only; freshness thresholds unchanged (D11). |
| L | Causal grading obligation; archive may re-grade | §6, §3.3 | Yes, with measurable criteria. |

### 1.3 Additions beyond A–L (flagged, each needs JP's approval)

| Addition | Why it is needed | Decision |
|---|---|---|
| Envelope `kt` | Proposal A cannot be reproduced or audited without a recorded knowledge time. | D1 |
| `amend: "retraction"` | Topic 4 requires deletions; 1.2 has no way to withdraw a fact. | D5 |
| Envelope `layer: "final"` | The finalisation pass (plan §2.2 Archiver step 3) must be distinguishable from live knowledge. | D6 |
| Capture record (`capture.json`) | Holds D, the edge estimator and its observations, coverage and backfill (topics 2 and 7). | D7 |
| Snapshot fields for live captures only (`coverage`, `limit_remaining_s`, reading label) | Make holes, time limits and the reading visible; omitted for batch so the harness is unaffected. | D14, D10 |

Nothing else is added. No new requirement is placed on historical (batch) sessions.

---

## 2. Effect on the existing session engine

"Batch effect" is the effect on every session held today. Every row must satisfy B1: **none**.

| Change | Engine today (`src/`) | Effect when implemented | Batch effect |
|---|---|---|---|
| Revision history (V1) | `ingest` replaces the old event in `byId` and in its series list. | Each fact keeps its revisions; series hold facts, each resolving to `selected(K)`. | None: one revision per fact. |
| Knowledge cutoff K (§1.6) | `snapshot(T)` has one argument; every lookup (`_lastAt`, `_upTo`, `_lapsAt`, `_first`, `_lastWhere`) uses `t ≤ T` only. | `snapshot(T, K)`; every lookup resolves each fact at K before the `t ≤ T` test. For sampled kinds, "latest `t ≤ T`" is taken over facts present at K. | None: K7 makes every revision admitted. |
| Signature and duplicates | `signature()` covers kind, t, driver, data, derived. | Unchanged; `amend`, `layer` and `kt` are not content, so a re-send is still a duplicate. | None. |
| `amend` accounting (V11) | One `corrected` counter. | Separate counters; `corrected` kept as their sum. | None: counters stay 0. |
| Retraction (§2.1) | Not possible; the validator would reject `data: {}`. | Validator exemption for retractions; selection can yield "absent". | None. |
| Compaction and keyframes (V10) | `compact()` keeps the newest event before the cut of latest-only kinds; keyframes use the same rule; `buildPackage` refuses duplicate ids. | The rule is applied per (fact, revision) for live captures; packages of live captures need a new `PACK_VERSION` (Phase 2G). | None: `PACK_VERSION` 1 unchanged. |
| `pit_entry` (G4–G7) | `_row` derives in-pit only from `pit` events; `availableAt` in `pack.mjs` uses `entry_t`. | In-pit also from unclosed `pit_entry`; `availableAt(pit_entry) = t`. | None: no `pit_entry` events. |
| `session_clock` (G8–G11) | `_clock` derives from segments or the scheduled end. | Prefers the provider clock when present; new basis `provider_clock`; races gain `limit_remaining_s` only when present. | None. |
| `schedule` (G12–G15) | Lap total and clock use manifest values. | Scheduled values resolved at T. | None. |
| `entry` (G16–G20) | `this.drivers` and `ctx.drivers` fixed from the manifest; rows iterate the manifest's drivers. | Entry list resolved at (T, K); validation set widened by accepted `add`s; rows only for entered cars at T. | None: row order and content unchanged. |
| `result.provisional` (G23) | Row's `result` is `{...result.data}`. | Carries the field when present. | None: absent. |
| Freshness in S (K13) | `_freshness` compares `lastRx` with `this.now()` (the browser clock by default). | `now()` must return the server-time estimate (the transport supplies it). | None: only live mode reads `now()`. |
| Coverage (P1–P3) | Batch `gap` flag by age. | Live captures add `coverage` per stream and a `withheld_because` reason. | None: fields omitted for batch. |
| Race-control identity (V8) | `race_control/<t>/<hash>`; `_rcMemo` keyed by id, rev and message. | Provider ids for new data; memo already keyed on rev and text, so an edit re-derives car references. | None. |
| Validator (`src/jpsf.mjs`) | 15 kinds; no `kt`/`amend`/`layer`; manifest without capture fields. | 19 kinds; new envelope and manifest checks; the doc-validator parity test extended. | Every 1.2 file still validates (validation strategy V-1). |
| Batch OpenF1 adapter (Python) | Writes `"jpsf": "1.1"`. | Unchanged. It may later declare 1.3 with `capture: "batch"`; no output changes. | None. |
| Views and controller | Read the snapshot; replay only. | Not changed by 1.3 itself. The reading choice and labels are Phase 2D/2F/2G work. | None. |

---

## 3. Outstanding decisions

Each needs JP's answer before the specification can be approved. The recommendation is listed first.

| # | Decision | Recommendation | Alternative(s) |
|---|---|---|---|
| **D1** | Where knowledge time lives. | `kt` in the JPSF envelope (set once by the authority); acceptance time `a` in the canonical log wrapper (transport/archive), for audit. | Store only `a` and recompute `kt` from the recorded clock map when replaying (smaller events, but every reader must reimplement E exactly). |
| **D2** | Presentation delay. | A constant per session, chosen per provider from measurement (λ distribution plus grading hold), recorded in the capture record. No default value is set now. | A delay that may change during a session by slewing (more complex; breaks the simple cutoff K = T + D). |
| **D3** | Live-edge estimator. | "Minimum offset" over a window W, clamped monotone, frozen while disconnected (§1.4). W and the observation source measured in 2E/2H. | A provider-supplied clock without estimation (if a provider offers one); or a smoothed (averaging) estimator, which can be optimistic. |
| **D4** | Knowledge cutoff for a time-shifted live viewer. | As known (K = T + D): rewinding shows exactly what was shown live, consistent with the approved default reading. | "Latest known" (K = E(now)): rewinding shows everything learnt since, including corrections. Could be offered as a toggle later. |
| **D5** | Retraction. | Approve `amend: "retraction"`, not in the approved A–L list. | No retraction: provider deletions become corrections to an empty message (dishonest), or are ignored. |
| **D6** | Marking finalisation revisions. | `layer: "final"` on the revision, with no `kt`. | A separate finalisation file beside the events (clean separation, but two event sources to merge). |
| **D7** | Where coverage and clock observations live. | A separate `capture.json`, because the manifest is immutable and coverage grows. This deviates from plan J's wording. | Written into the manifest by the archiver at the end (the live manifest would then differ from the archived one). |
| **D8** | Events for a car not yet entered. | The authority guarantees `entry add` before any event for that car; a store rejects unknown cars as today. | The store holds such events pending until an entry arrives (order-independent, but adds buffering to the store). |
| **D9** | Bests under coverage holes. | Keep 1.2's withholding; add the reason "coverage hole" for live captures. | Keep marks but label them incomplete (plan §2.4 wording); honest, but a purple mark could later prove wrong. |
| **D10** | Provider clock in races (time limit). | Report as `clock.limit_remaining_s`, only when present. | Defer to a later minor version. |
| **D11** | Use of `expected_interval_ms`. | Informative in 1.3; thresholds stay as 1.2 §6 until measured against a real feed. | Derive freshness thresholds from it now (unvalidated). |
| **D12** | Causal-grading thresholds. | QC1, QC2, QC3, QC6, QC7 mandatory as drafted; JP sets QC4 (total lap-scale false acceptance) and QC5 (over-rejection) after the first measurement in 2H, where the numbers will be reported. | Fix numeric thresholds now (no evidence yet). |
| **D13** | Revisions after the session ends. | Finalisation layer only; the as-known reading is the session exactly as shown. | Extend the as-known span to include post-session decisions. |
| **D14** | Snapshot additions for live captures. | Omit `coverage`, `limit_remaining_s` and the reading label for batch captures, so snapshots of held sessions stay byte-identical. | Always emit them (the harness would then need approved allowlist entries for every held session). |
| **D15** | The JPSF Live Transport document. | A separate draft, reviewed after this specification is approved and before 2A closes, because `kt`, E and K13 depend on its clock messages. | Defer it to Phase 2E. |
| **D16** | What 2A implements after approval. | As the plan says for 2A: the `JPSF.md` 1.3 text, validator support and its tests only; no store behaviour (that is 2B). Started only on JP's explicit go-ahead. | Fold the validator into 2B. |
| **D17** | Two different revisions with the same `id`, `rev` and `rx`. | Keep 1.2 (first held wins, the other counted stale) and forbid it as an adapter obligation. | Reject both and flag the fact as conflicting. |
| **D18** | A corrected time inside an id (`pit`, `pit_entry`). | Retraction of the old id plus a new fact. | Live adapters use ids without times (e.g. `pit/<driver>/<n-th stop>`), which changes the 1.2 pattern for new data. |
| **D19** | How a retracted race-control message appears as known after its retraction. | Absent from the list from its `kt` (the spec's rule); how the interface mentions withdrawn messages is 2F. | Keep it listed with a `retracted_t` marker in the snapshot. |
| **D20** | Old readers and live captures. | Live captures declare `"jpsf": "1.3"`. The safeguard is procedural: the 1.2 store is this project's only reader and is replaced by the 1.3 store before any live capture exists; no format mechanism is added. | Add a manifest field that a 1.2 validator would reject (a breaking signal inside a minor version); or rely on "ignore unknown fields" alone, which would leak corrections (§7.3). |

---

## 4. Proposed validation strategy

All committed tests use invented data only. Anything derived from OpenF1 stays on this machine and is never
committed, published or deployed. Nothing below is built until the specification is approved (D16).

### 4.1 Specification checks (2A, after approval)

| ID | Check | Pass |
|---|---|---|
| V-1 | Every held 1.2 session, manifest and event, validates unchanged under the 1.3 validator. | All nine, zero new rejections. |
| V-2 | The doc-validator parity test (every documented kind is known to the validator and vice versa) extended to the four new kinds and the new envelope fields. | Passes. |
| V-3 | Each numbered rule with a validation consequence (V2, V3, G19, G20, K3, F1) has a positive and a negative invented example. | Each example accepted or rejected as the rule says. |
| V-4 | The examples in the draft's §8 are machine-checked: every JSON example validates, and every table's AK/AF row is reproduced by a reference evaluation of the selection and reveal rules. | All rows reproduced. |

### 4.2 Backward compatibility (2B onwards)

| ID | Check | Pass |
|---|---|---|
| B-1 | The 2.0 snapshot harness, FULL mode, all nine held sessions, **as known and as finalised**, against the frozen baseline. | Zero differences in both readings; per-session digests and run digest equal to the baseline's (`abb79db4…` for the current moment set). |
| B-2 | Whole, chunked and package comparisons (as 2.0). | Zero differences. |
| B-3 | Unit tests (343) and browser checks (53) unchanged. | Same counts, same names, all pass. |
| B-4 | Harness self-test: the existing 15 mutants still detected; new mutants for the new rules (4.4). | All detected. |

### 4.3 Time-model and reading properties (invented sessions)

| ID | Property | Rule |
|---|---|---|
| T-1 | **No future knowledge**: for random T, deleting or altering every revision with `kt > T + D` and every finalisation revision leaves AK(T) identical. | R2 |
| T-2 | **Finalised is latest**: AF(T) equals a 1.2 store holding only final revisions. | R3 |
| T-3 | **Attribution**: every AK/AF difference is explained by a revision. | R4 |
| T-4 | **Monotone knowledge** in K. | R6 |
| T-5 | **Order independence**: any ingestion order and any duplication of revisions gives identical AK and AF at every moment. | V6 |
| T-6 | **Edge properties**: E causal, monotone, frozen while down, forward jump on reconnection; `kt = E(a)` recomputed from the capture record equals the stored `kt` for every revision. | E1–E5, K3 |
| T-7 | **Clock independence**: shifting the server clock by ±30 s, or a viewer's clock by ±30 s, changes no `kt`, no AK snapshot and no freshness label (the server-time estimate absorbs it). | K1, K13 |
| T-8 | **Live equality**: a simulated live run (2E) records live snapshots at sampled server times; the archive's AK at C(s) equals each exactly. | R1 |
| T-9 | **Keyframe exactness with revisions**: keyframe + tail equals the whole store in both readings. | V10 |

### 4.4 Growing-fact and correction scenarios (invented, committed)

Each scenario is a small invented session with expected snapshots at named moments, in both readings:

1. A lap arriving sector by sector, on time and late (§8.1).
2. A correction issued after the fact, absent before its knowledge time (§8.2).
3. An outage with backfill received, partial and refused (§8.3).
4. A car in the pit lane with no exit yet; a car retiring in the pit lane (§8.4, G5).
5. A race-control message edited and withdrawn, with provider ids and with hashed ids (§8.5).
6. A substitute driver and a corrected colour (§8.6).
7. A delayed start and a shortened race (§8.7).
8. A provider clock through a red flag, and a segment with no provider clock (§8.8).
9. A provisional result corrected and made final (§8.2, G21–G22).
10. Duplicates, stale corrections and same-rev conflicts (V6, V7, D17).

New harness mutants, one per rule family, each of which the scenarios must detect: cutoff off by D; `kt`
ignored; retraction ignored; finalisation revision admitted as known; `pit_entry` never closed; provider clock
ignored; schedule applied before its `t`; entry applied before its `t`.

This follows the Phase 2.0 finding that held data cannot exercise live-only rules (the M8 limitation):
every new rule has invented scenarios, because the held sessions contain none of these kinds.

### 4.5 Causal grading (2H; private and local only)

| ID | Check | Pass |
|---|---|---|
| G-1 | Replay each held session's raw position samples as a simulated live feed with invented delivery delays; run the causal and the batch grader. | Metrics M1–M7 reported per car and session. |
| G-2 | QC1, QC2, QC3, QC6, QC7. | As drafted (mandatory). |
| G-3 | QC4, QC5 against the thresholds JP sets (D12). | JP's thresholds. |
| G-4 | Display effect M4 at the harness moments, with every differing car listed. | Reported; each difference attributed to FA or OR. |

The raw samples are OpenF1-derived, so G-1 to G-4 run only on this machine; only the aggregate numbers
appear in a report, and no sample, position or derived location is committed.

### 4.6 Evidence

As in Phase 2.0: raw outputs kept privately under `data/` (git-ignored); a completion report per milestone;
no automatic progression.

---

## 5. What this draft does not do

- It does not change `JPSF.md`, `src/`, `adapters/`, `app/`, `test/` or any data format.
- It does not start 2A's implementation step, 2B or any later milestone.
- It does not choose a provider, set D, W or H, or assume any redistribution right.
- It does not specify the transport, the interface or hosting.
