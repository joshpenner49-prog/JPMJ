# JPSF 1.3 draft, revision 3: review pack

> **Status: DRAFT — NOT APPROVED.** Companion to `JPSF-1.3-DRAFT.md` (revision 3). Nothing here is implemented
> or approved for implementation. No file under `src/`, `adapters/`, `app/` or `test/`, no existing data
> format, and `JPSF.md` (1.2, in force) have been changed. This pack records how each review finding was
> handled and why, traceability, the effect on the existing engine, the decision register and the validation
> strategy. It describes effects and checks, not an implementation plan. `JPSF-1.3-CHANGES.md` lists what changed.

---

## 1. Disposition of the revision 3 findings

| Finding | Disposition | Draft |
|---|---|---|
| R3-01 Order independence overclaimed | **Accepted.** The claim is split into three statements: deterministic selection (guaranteed); live histories (not); the final outcome (guaranteed per fact, with two declared exceptions). A second order dependence found while checking (V3 rejected updates at acceptance) is removed. | V3, V6, V17, V18, R8a–c, §9.10 |
| R3-02 Plausibility guard loopholes | **Accepted; both loopholes reproduced** (§2.2). The guard is withdrawn and replaced by a stateless order statistic with a proved bound. | E7, E8, E10, E11, §1.4 |
| R3-03 Mathematics and assumptions | **Accepted.** Re-derived independently. A10's expression is corrected: the derived condition `ρ_max·W/(1 − ρ_max)` is right and tight. Non-optimism is restricted to step-free intervals, with a bounded-optimism theorem for backward steps. Revision 2's step duration bound (W + Δ) was wrong and is replaced. | §1.4.3, A3, A9, A10 |
| R3-04 Clock mapping underdefined | **Accepted.** Server time is defined in epochs with a persisted anchor pair. A new epoch begins at every process start; there is no S arithmetic across epochs; the clock is checked periodically; UTC is informative. | §1.10, K15, K20–K24, L1, L7, L8 |
| R3-05 Pending expiry not deterministic | **Accepted.** Order, ties, count and age bounds, refusal instead of eviction, expiry precedence, causes and retained fields are defined; G25 and G34 are preserved. | G19, G25, G30, G35–G39 |
| R3-06 Information time and changes of `t` | **Accepted.** τ is redefined as the earliest cursor at which the fact's display changes, which covers changes of `t`; display stays defined by the two gates. Worked example added. | K16, §9.12 |
| R3-07 Partial backfill outcomes | **Accepted.** Recovered and unrecovered intervals and complete and incomplete evidence are defined; incomplete evidence is never accepted; Q7 is narrowed, and a defect in revision 2's Q7 is removed. | P5, Q6, Q7, Q10, Q11, QC9 |
| R3-08 M1 with an empty denominator | **Accepted.** A general rule for every ratio metric: not applicable, `null` with a status, pooled aggregates, and consumer obligations. | MZ, M1 |

### 1.1 R3-01: order independence

**Analysis.** I listed every place where an outcome could depend on arrival order:

| Place | Depends on arrival? | Treatment |
|---|---|---|
| Selection from an admitted set (top, conflict) | No | V6, guaranteed |
| `a`, `kt`, τ | Yes, inherently | V17, declared as by design |
| Supersession rule 2 (same `rev`, later `rx`) | Yes: `rx` is arrival | V18 (1), declared; D25 |
| Pending expiry and refusal | Yes: whether a revision enters the set | V18 (2), declared |
| V3 in revision 2 (update rejected at acceptance, against the revision superseded *then*) | **Yes, not previously noticed** | Fixed: V3 no longer rejects; it reclassifies over the admitted set (D26) |
| Duplicates dropped | No | — |
| Batch entry resolution | No | G32 |

**Resolution.** Three rules replace the single claim:
- **V6**, deterministic selection;
- **V17**, live histories can differ;
- **V18**, the final outcome per fact for equivalent revisions, equal in content and `rev` and in the `rx`
  order of same-`rev` pairs, with exactly two declared exceptions.

R8 is split into R8a–c, so the tests check those statements and nothing broader. §9.10 gives the opposite-order
example with numbers: the histories differ at cursors +497 400 to +497 550, agree from +497 550 on, and agree as
finalised everywhere. Its part B shows rule 2 changing the final outcome.

**Challenge considered.** Could the rule-2 dependence be removed? Only by treating every same-`rev`,
different-content pair as a conflict whatever their `rx`. A provider that re-publishes facts without version
numbers would then have every changed fact withheld. That is order-independent but unusable. It is offered as
D25's alternative, not recommended.

### 1.2 R3-02: the plausibility guard

**Analysis.** Both loopholes were reproduced with a scratch model of revision 2's rule (§2.2). I first
designed a patched guard, in which each admitted observation that lowers the floor stays provisional until M
later observations corroborate it. Its best provable bound was 2J. It still needed special rules after silence,
reconnection and epoch changes, which is exactly where the loopholes were. I rejected it in favour of the M-th
order statistic (E11), which:

- **has no state.** An observation counts only while it is in the window, so nothing can be "admitted after
  its supporting evidence expired": support is simultaneous by construction;
- **always needs M observations** at establishment, after a reconnection, after a new epoch and after a stall, so
  a single stamp after silence can never move E;
- **has a proof** (Theorem 1). At most M − 1 faulty observations per window cause no optimism, whatever their
  lead. A ratchet must place M ahead stamps in one window to have any effect, and that effect is bounded by the
  M-th largest lead.

JP's list, answered rule by rule:

| Behaviour | Rule |
|---|---|
| Initial establishment | E10: when the window first holds M observations |
| Reconnection | E7 reset, then E10's condition again |
| Recovery after an empty or thin window | E8 stall, then E10's condition again |
| Suspect handling, expiry, confirmation, rejection | None exist. Every observation counts while it is in the window (E11). |
| Admission after the supporting evidence has expired | Impossible: o₍M₎ at s uses only observations in the window at s |
| Auditability | E is a function of the `clock`, `upstream` and epoch records, W and M (§3.4 step 3) |

**Limits, stated.** M or more coordinated ahead stamps in one window cannot be told from a genuine forward
step (LM9). The cost is a lag equal to the M-th smallest delay, and M observations before each recovery.

### 1.3 R3-03: mathematics

What changed, and why:

| Item | Revision 2 | Revision 3 | Reason |
|---|---|---|---|
| Estimator | Minimum + guard J/M | M-th order statistic | §1.2 |
| Rate model | "Constant rate" used in the derivation | Rate bounded in `[1 − ρ_max, 1 + ρ_max]` | Constant rate was stronger than needed and was not assumed elsewhere |
| A10 | "A delay floor above ρ_max·W" | `d_floor ≥ ρ_max·W/(1 − ρ_max)` for non-faulty observations | This is the derived condition; revision 2's assumption disagreed with its own derivation |
| Non-optimism (E6) | Conditional on A3, A9, A10 | The same, **and no backward step**; A9 redefined (at most M − 1 faulty per window) | A backward step makes E optimistic; the old E6 ignored this while A3b allowed steps |
| Backward step | "Optimism ≤ Δ for at most W + Δ" | Theorem 3: ≤ Δ (proved via the continuation π̃); ends within `W + (2Δ + ρ_max·W)/(1 − ρ_max)` | The old duration ignored pre-step observations still in flight after the step |
| Wrong-stamp bound | "≤ X if X ≤ J" | Up to M − 1 stamps: no optimism. M or more: up to the M-th largest lead + ρ_max·W | Follows from Theorem 1 |
| Lag | "About the least delay" | The M-th smallest delay, within ρ_max·(W + d) (Theorem 4) | Follows from Theorem 1 |
| Clamp | Stated | Theorem 2, with the catch-up time `x/(1 − ρ_max)` | Made quantitative |

The checks behind these statements are in §2.1; the derivations are in the draft's §1.4.3.

### 1.4 R3-04: server clock and UTC

**Analysis.** A monotonic clock only promises that its readings do not decrease within its own lifetime. A
process may use a clock whose origin is its own start; a reboot restarts the clock; another host has another
clock. Revision 2 anchored once per log and persisted no monotonic reading, so none of this could be audited.

**Resolution.**
- **K15:** S is defined in epochs as `S = s₀ + (m − m₀)`, with the anchor pair in the epoch's record.
- **K20 (ii):** every process start begins a new epoch, even on the same host. The design never relies on
  continuity across processes, which could not be verified.
- **K21:** `s₀ = max(U, a_prev)`, with U and the adjustment recorded, so `a` never decreases.
- **K22:** no S value is compared across epochs. That is why the estimator, freshness, pending and holds stay
  correct without continuity. E and `kt` are on P and continue as a running maximum.
- **K23:** `rx` is a reading of the current epoch's clock. A connector on another host cannot stamp it, so its
  hop counts as delay.
- **K24:** `server_clock` records and the divergence δ let the auditor check the mapping, and a divergence jump
  beyond Z forces a new epoch. The check cannot tell a stopped monotonic clock from a stepped UTC clock, so it
  accepts false alarms (LM12).

The guarantees are listed in the draft's §1.10 table. Continuity across epochs is neither guaranteed nor needed.

### 1.5 R3-05: pending expiry

Decisions made explicit:
- **Order:** by `pending` record offset, which is arrival order; this also breaks ties between equal `rx`.
- **Release:** always the acceptable pending revision with the lowest offset first, repeated until none is
  acceptable; this handles cascades.
- **Bounds:** by count (`N_car`, `N_total`) and by age (`P_max`).
- **At a bound:** the arriving revision is **refused**; nothing is evicted. I weighed both choices. Evicting the
  oldest lets later arrivals decide the fate of earlier ones (a flood could push out valid revisions) and makes
  each outcome depend on the future. Refusal keeps each pending revision's outcome a function of its own deadline
  and of releases.
- **Precedence:** expiry wins at the deadline. The expiry record is written before any record at or after the
  deadline, so a release at the deadline is impossible.
- **Causes:** `timeout`, `epoch_end`, `close` and `duplicate` (expired); `bound_car` and `bound_total` (refused).
- **Retained:** identity, kind, driver, `t`, reasons, cause and a signature digest; not the content (G39).

G25 (release-time acceptance) and G34 (finalisation recovery) are unchanged in substance.

### 1.6 R3-06: information time

**Analysis.** Revision 2 defined τ per changed value ("the reveal time of the earliest value it changes"). That
is undefined when `t` itself changes, because every value's reveal time moves, and it left open whether τ uses
the old or the new `t`.

**Resolution.**
- τ is the earliest cursor at which the fact's display differs between its selection just before and just
  after the revision (K16).
- For a fact displayed from its `t`, a change of `t` gives `τ = min(t_old, t_new)` (§9.12).
- Revisions with no visible effect have no τ and are excluded from on-time statistics.
- Display is not defined through τ: it follows from the two gates. As known keeps the old view until `kt − D`;
  as finalised uses the new view everywhere.

All earlier examples were re-derived under this definition, and their τ values are unchanged (§9.1, §9.2,
§9.5). The conflict case now has τ at the fact's `t` (§9.10).

### 1.7 R3-07: backfill outcomes

**Defect found in revision 2.** Q7 exempted "laps after a reconnection without backfill" from crossing checks
"as batch treats them". Batch would have had that evidence, so this let missing evidence become accepted
results, which is exactly what QC9 forbids. It is removed.

**Resolution.**
- **P5** defines recovered and unrecovered intervals for every outcome: completed, partial with or without
  `covered`, refused, unsupported, timed out (new, bounded by `B_max`), and recovered-empty (evidence of absence).
- **Q6 (a)** applies the batch rules when the evidence is complete.
- **Q6 (b)** never accepts incomplete evidence: the sample is rejected with `evidence_unrecovered`, or with a
  batch rule's reason.
- **Q7** now covers only checks that batch never makes for a lap's class.
- **Q10** covers late data after a timeout; **Q11** covers the session's end.
- The §7.2 outcome table gives one row per case, and **M9** counts what the rule costs.

### 1.8 R3-08: empty denominators

MZ covers every ratio, not only M1:
- **Representation:** `null` with `status: "no_denominator"` and the count; never 0 % or 100 %.
- **Numerator side:** still reported. For M1 with A_B empty, every causal acceptance appears in M2.
- **Aggregates:** pooled, so not-applicable units do not affect them; averages of per-unit ratios exclude those
  units and say how many.
- **Consumers:** must not substitute a number, and any criterion on a ratio must say how not-applicable units
  count.

---

## 2. Technical reasoning and evidence

All numerical checks below were run in a scratch evaluator outside the repository. They are evidence for this
review, not committed tests; the committed equivalents are specified in §6.

### 2.1 The estimator

| Check | Result |
|---|---|
| §1.4.4 worked example, every row | Reproduced: E, raw and π at all ten listed times. M = 2 is never ahead; M = 1 is ahead by 1 100 ms from s = +5 400. |
| Tightness of A10 (ρ_max = 1e-4, W = 60 s, provider slow, constant delay d) | max(E − π) = ρ_max·W − (1 − ρ_max)·d exactly: d = 7.0006 → −0.9999; d = 6.0006 (the threshold) → 0.0000; d = 5.0006 → +0.9999; d = 0 → +6.0000 ms. |
| Randomised runs: M = 1, 2, 3; ρ = ±1e-4; delay floor just above the threshold; at most M − 1 faulty stamps per window (lead 3 000 ms) | max(E − π) ≤ 0 in every run (largest −0.017 ms); no violation of Theorem 1's general bound. |
| The same with M faulty stamps per window (collusion) | E ahead by 2 980–2 994 ms, below lead + ρ_max·W, as Theorem 1 predicts. This demonstrates LM9; it is not a pass. |
| A10 violated (floor 0), no faulty stamps | max(E − π) = 5.97 ms (M = 1) and 5.27 ms (M = 3), below ρ_max·W = 6 ms. |
| Backward step Δ = 500 ms | max(E − π) = 499.96 ms (M = 1) and 498.72 ms (M = 3): ≤ Δ. |
| Backward-step duration (Δ = 200, 1 000, 5 000 ms; M = 1) | 59 950, 60 750 and 64 757 ms, against bounds of 60 406, 62 006 and 70 007 ms. |

**Not established.** The randomised runs sample the assumptions; they do not prove anything. The proofs are the
draft's Theorems 1–3. I checked them step by step, but nobody else has reviewed them. Multiple backward steps
were reasoned about, not simulated.

### 2.2 Why E9 was withdrawn (reproduced)

Revision 2's rule: an observation is suspect if `o_i < o(s) − J`.

| Case (J = 200 ms) | Result under revision 2 |
|---|---|
| Ratchet: after a genuine window (o = 2 400), stamps each 200 ms further ahead than the last | Each passes, because each is compared with the floor the previous one lowered. E's optimism after successive stamps: −200, 0, +200, +400, +600, +800, +1 000 ms, without limit. |
| Silence: 16 s with no observation (the window empties), then one stamp 3 000 ms ahead | Admitted unchecked, because the guard applied only to a non-empty window: E is 2 600 ms ahead. |

Under E11 with M ≥ 2, the ratchet needs M stamps at each level in one window to move E at all, and the single
stamp after silence cannot move E.

### 2.3 Other reasoning

- **Why not continue an epoch across a restart on the same host?** The new process could in principle reuse the
  anchor if it reads the same system-wide monotonic clock, but that cannot be verified from the log, and the
  in-memory state (pending set, holds, window) is lost anyway. A new epoch costs one re-establishment and is safe.
- **Why `max(U, a_prev)` and not U?** If the host's UTC clock is behind, U alone would make `a` decrease. The
  maximum preserves L1, and `adjusted` records that it happened.
- **Why refusal rather than eviction at a pending bound?** See §1.5.
- **Why define τ by display difference?** It is the only definition I found that treats updates, corrections,
  retractions, conflicts and changes of `t` with one rule, and it measures lateness against what a viewer could
  first have seen.

---

## 3. Traceability

### 3.1 JP's eight topics

| # | Topic | Draft sections |
|---|---|---|
| 1 | Knowledge time, late arrivals, corrections | §1.5, §1.7, §1.8, §2, §5.6 |
| 2 | Clock mapping | §1.1–§1.4, §1.6, §1.9, §1.10, §3 |
| 3 | As known versus as finalised | §4 |
| 4 | Corrections and revisions | §2, §3 |
| 5 | Causal position grading | §7 |
| 6 | Growing facts | §5 |
| 7 | Provenance and coverage | §6, §3 |
| 8 | Backward compatibility | §8 |

### 3.2 JP's review of revision 1 (still traced)

| Item | Where answered in revision 3 |
|---|---|
| D3: estimator; monotonicity is not conservativeness | §1.4 (E6, Theorems 1–4) |
| D7: persist `a` so that every `kt` can be audited | §3 (L1–L8, audit §3.4) |
| D8: explicit pending policy | §5.6 (G19, G25, G30, G35–G39) |
| D12: defer the QC4 and QC5 numbers | §7.5 |
| D17: no first arrival wins | §2.2 (V6, V12–V18) |
| D20: fail-closed safeguard | §8.2 (B3–B7) |
| A substitution deactivates the replaced car | §5.5 (G16, G17, G28) |
| Estimator mathematics | §1.4.3 |
| Out-of-order entry events; effect on `a` and `kt` | §5.6, §9.7 |
| Grading boundary conditions | §7.2 (Q4–Q11), §6.3 (P5); this pack §6.6 |
| D, H and latency | §1.7 (K16–K19), LM2 |
| Consistent examples | §9, re-derived and partly machine-checked (this pack §9) |

### 3.3 The approved Phase 2 plan, proposals A–L (PHASE2-PLAN.md §3)

| Plan | Proposal | In revision 3 | Relation to plan |
|---|---|---|---|
| A | Knowledge time and revision history | §1.5, §1.10, §2, §3 | Made concrete: `kt`, acceptance time and clock epochs in the canonical log |
| B | `amend` | §2.1 | Extended with `retraction` (D5) |
| C | `pit_entry` | §5.2 | As planned |
| D | `session_clock` | §5.3 | As planned (D10) |
| E | `schedule` | §5.4 | As planned |
| F | `entry` | §5.5, §5.6 | Extended: `withdraw`, active `replaces`, pending policy (D8, D22, D23) |
| G | `utc_offset_min` | §6.6 | As planned |
| H | Race-control provider ids | §2.3, §6.4 | As planned |
| I | `result.provisional` | §5.7 | As planned |
| J | Capture and coverage | §6.1–§6.3, §3 | Capture record and log (D7); backfill outcomes (P5, D27) |
| K | Expected rates | §6.4 | Informative only (D11) |
| L | Causal grading | §7, §4.3 | As planned, with criteria, boundary rules and evidence completeness |

### 3.4 Additions beyond A–L

| Addition | Needed for | Decision | Status |
|---|---|---|---|
| Envelope `kt` | A, auditable | D1 | Approved |
| `amend: "retraction"` | Topic 4 | D5 | Approved |
| `layer: "final"` | Finalisation | D6 | Approved |
| `capture.json` and the canonical log | Topics 2 and 7; D7 | D7 | Approved |
| Server-clock epochs and `server_clock` records | R3-04 | D24 | Revised |
| Order-statistic edge | R3-02, R3-03 | D3, D21 | Revised / replaced |
| Conflict quarantine; V3 reclassification | D17, R3-01 | D17, D26 | Approved / new |
| Pending set with deterministic outcomes | D8, R3-05 | D8, D22 | Approved in principle / revised |
| Backfill outcomes, `B_max`, `evidence_unrecovered` | R3-07 | D27 | New |
| Entry semantics | Review of revision 1 | D23 | Approved |
| `requires`, `events.req.jsonl`, `PACK_VERSION` 2 | D20 | D20 | Approved |
| MZ | R3-08 | — | A definition; no decision needed |

No new requirement is placed on historical (batch) sessions.

---

## 4. Effect on the existing session engine

"Batch effect" is the effect on every session held today; B1 requires it to be none.

| Change | Engine today | Effect when implemented | Batch effect |
|---|---|---|---|
| Revision history (V1) | `ingest` replaces the old event | Facts keep revisions; series resolve each fact at K | None |
| Cutoff K (§1.6) | `snapshot(T)` | `snapshot(T, K)` | None (K7) |
| Conflict withholding (V12) | Same rev, no rx: first arrival kept | Withheld while both are admitted | None: no repeated ids (V-5) |
| V3 reclassification | No `amend` | Mislabelled updates kept and counted | None: no `amend` |
| `amend` accounting (V11) | One `corrected` counter | Separate counters | Counters are 0 |
| Pending (§5.6) | Unknown car: rejected | Authority: pending set with deterministic outcomes; batch: G32; viewer: resync | None: no `entry` events |
| Entry state and rows | Rows for every manifest driver | Rows for active cars and cars with facts | None |
| Canonical log and epochs (§3, §1.10) | None | The authority appends records; the archive keeps `log.jsonl` | None |
| Compaction, keyframes (V10) | Latest-only; `buildPackage` refuses repeated ids | Per (fact, revision) for live captures; `PACK_VERSION` 2 | None: `PACK_VERSION` 1 |
| New kinds | Absent | As §5 | None |
| Freshness in S (K13) | `now()` defaults to the browser clock | `now()` estimates server time within the epoch | None: replay does not read `now()` |
| Coverage (P1–P5) | Batch `gap` flag | Live: `coverage` and recovery | Omitted for batch |
| `requires` (B3–B5) | Not read | The 1.3 reader refuses unknown features | Absent: no effect |
| Validator | 15 kinds | 19 kinds; new envelope, manifest and log-record checks | Every 1.2 file validates (V-1) |
| Batch OpenF1 adapter | Writes `"jpsf": "1.1"` | Unchanged | None |

---

## 5. Decision register

Status: **Approved** (by JP); **Approved in principle** (direction approved, precision revised); **Revised**
(changed in response to review, awaiting approval); **Replaced**; **New** (awaiting approval). The
recommendation comes first.

| # | Decision | Status | Revision 3 position | Alternative |
|---|---|---|---|---|
| D1 | `kt` in the envelope; `a` in the canonical log | Approved | Unchanged | — |
| D2 | D constant per session, measured | Approved | Unchanged (K17: it guarantees nothing) | — |
| D3 | Live-edge estimator | **Revised** | M-th order statistic, clamped (E11); guaranteed and conditional properties separated; Theorems 1–4 | A provider clock used directly, if one exists |
| D4 | Time-shift cutoff K = T + D | Approved | — | — |
| D5 | Retraction | Approved | — | — |
| D6 | `layer: "final"` | Approved | — | — |
| D7 | Acceptance times and observations in the log | Approved | Record set extended (epochs, `server_clock`, `pending_refused`, backfill fields) | — |
| D8 | Pending policy | Approved in principle | Direction kept; the precision is in D22 | — |
| D9 | Bests under coverage holes | Approved | Now keyed to unrecovered intervals (P3) | — |
| D10 | `limit_remaining_s` in races | Approved | — | — |
| D11 | `expected_interval_ms` informative | Approved | — | — |
| D12 | Grading criteria | Approved; numbers deferred | QC9 revised (incomplete evidence is never accepted); QC5 includes M9 | — |
| D13 | Post-session revisions are finalisation | Approved | — | — |
| D14 | Live-only snapshot fields | Approved | — | — |
| D15 | Separate Live Transport document | Approved | Not drafted; follows approval of this spec | — |
| D16 | The 2A implementation is the `JPSF.md` text, the validator and tests only, on explicit go-ahead | Approved | — | — |
| D17 | Conflicting revisions withheld | Approved (selection); claims corrected | V6, V17, V18 | — |
| D18 | A corrected time inside an id | Approved | — | — |
| D19 | A retracted message is absent | Approved | — | — |
| D20 | `requires` and fail-closed storage | Approved | — | A major version (closes LM4) |
| D21 | Robustness of the edge against wrong stamps | **Replaced** | M-th order statistic (E11), M measured in 2E/2H | Revision 2's guard with provisional floors (bound 2J, more state, special cases; not recommended) |
| D22 | Pending parameters and policy | **Revised** | `P_max`, `N_car` and `N_total` from measurement in 2E; refuse at a bound, never evict; expiry wins at the deadline | Evict the oldest at a bound |
| D23 | Entry-list semantics | Approved | — | — |
| D24 | Server time | **Revised** | Epochs with persisted anchors; a new epoch per process start; `server_clock` checks with tolerance Z | Continue an epoch across restarts on one host (unverifiable; not recommended) |
| D25 | Rule 2 in live captures | **New** | Keep it (1.2's meaning) and declare its arrival-order dependence (V18 1); live adapters MUST derive `rev` from provider sequence or version information wherever it exists | Treat every same-`rev`, different-content pair as a conflict (order-independent, but withholds every re-published fact) |
| D26 | Mislabelled updates | **New** | Keep and count them (V3), so acceptance does not depend on order | Reject at acceptance (order-dependent; revision 2) |
| D27 | Backfill deadline and missing evidence | **New** | `B_max` from measurement; outcome `timed_out`; incomplete evidence rejected (`evidence_unrecovered`) | Hold until finalisation (no live display at all) |

Measured later (A6): D, W, M, H, `P_max`, `N_car`, `N_total`, `B_max`, Z and the sync interval.

---

## 6. Validation strategy

All committed tests use invented data only. Anything derived from OpenF1 stays on this machine and is never
committed, published or deployed. Nothing below is built until the specification is approved (D16).

**A rule for every test in this section.** A test of a **guaranteed** property must pass on every input,
including adversarial ones. A test of a **conditional** property must pass when its assumptions are constructed
to hold, and must be paired with a test that breaks an assumption and checks the **stated bound**, not the
property. A **declared dependence or limit** (V17, V18, LM9) is tested by showing that it occurs as documented.
No test asserts more than the draft claims.

### 6.1 Specification checks

| ID | Check | Pass |
|---|---|---|
| V-1 | Every held session validates unchanged under the 1.3 validator. | All nine; zero new rejections. |
| V-2 | Parity between the document and the validator for 19 kinds, the envelope and manifest fields, and every log record type and payload. | Passes. |
| V-3 | Each rule with a validation consequence (V2, V3, V16, G20, K3, K23, F1, L1–L8, B3) has a positive and a negative invented example. | As the rule says. |
| V-4 | Every example in the draft's §1.4.4 and §9 is machine-checked by a reference evaluator of E, selection, τ and the reveal rules, written independently of the store. | Every row reproduced. |
| V-5 | No held session contains two events with the same id (so V12 and V3 cannot change them). | Zero on all nine. |

### 6.2 Backward compatibility and version safety

| ID | Check | Pass |
|---|---|---|
| B-1 | 2.0 harness, FULL, all nine held sessions, as known and as finalised, against the frozen baseline. | Zero differences; digests equal to the baseline's. |
| B-2 | Whole, chunked and package comparisons. | Zero differences. |
| B-3 | Unit tests (343) and browser checks (53). | Same names, all pass. |
| B-4 | Harness self-test: the 15 existing mutants and the new ones (§6.5). | All detected. |
| F-1 | Today's `ReplaySource` given an invented `PACK_VERSION` 2 package. | Refuses with "Unsupported package version 2". |
| F-2 | Today's `build_pack.mjs` and `derive_locations.mjs` given an invented live-capture directory. | Fail; no package written. |
| F-3 | Today's `SessionStore` given invented `log.jsonl` records, of every record type. | Every record rejected; empty snapshot. |
| F-4 | The 1.3 reader given an unknown major version, an unknown `requires` feature, and a higher minor with no unknown feature. | Refuses, refuses, opens. |
| F-5 | The residual path LM4 (unwrapped live events into a 1.2 store) demonstrated and documented, not hidden. | Behaviour recorded in the report. |

F-1 to F-3 run unchanged 1.2 code against invented inputs; they change no code.

### 6.3 Live edge (E11, Theorems 1–4)

Invented clock sequences with a known ground truth π.

| ID | Check | Kind |
|---|---|---|
| E-1 | E never decreases; E(s) is unchanged by any record after s (prefix invariance); at equal `a`, only lower offsets count. | Guaranteed; adversarial inputs |
| E-2 | Freeze while down; reset on reconnection and at every epoch; stall with fewer than M; establishment at the M-th observation. | Guaranteed |
| E-3 | Shape: rate 1 or 0 between records; forward jumps only when observations are appended; raw falls only at expiry instants; the window `(s − W, s]` excludes `s − W` exactly. | Guaranteed |
| E-4 | With A3, A9 and A10 constructed to hold (random delays above the floor, drift up to ±ρ_max, up to M − 1 faulty stamps of any lead per window): E ≤ π throughout. | Conditional |
| E-5 | A10 broken (floor below the threshold): optimism below ρ_max·W. At the threshold with worst-case drift, the supremum equals `ρ_max·W − (1 − ρ_max)·d`. | Bound |
| E-6 | M faulty stamps in one window, ahead by X: optimism below X + ρ_max·W, then a stall until caught up within X/(1 − ρ_max). | Declared limit (LM9) |
| E-7 | A ratchet (stamps each further ahead, fewer than M per level per window): no optimism. | Conditional; adversarial |
| E-8 | A faulty stamp alone after silence, after a reconnection, or after a new epoch: E does not move. | Conditional (A9); adversarial |
| E-9 | Backward step Δ: optimism ≤ Δ, ending within `W + (2Δ + ρ_max·W)/(1 − ρ_max)`. Two steps: ≤ their sum. | Bound (Theorem 3) |
| E-10 | Delay floor falls by δ: jump ≤ the lag. Rises by δ: stall ≤ δ + ρ_max·W. | Bound |

### 6.4 Server clock and audit

| ID | Check | Kind |
|---|---|---|
| C-1 | Anchors: `s = max(utc, a_prev)` and `adjusted` correct, including with a UTC clock behind `a_prev`. | Guaranteed |
| C-2 | A restart, a reboot and a clock change each produce an `epoch` record; pending revisions expire with `epoch_end`; freshness ages are unknown until the first receipt; the window is empty. | Guaranteed |
| C-3 | A monotonic reading below the previous `a`: a new epoch with reason `regression`; `a` is still non-decreasing. | Guaranteed |
| C-4 | A simulated suspension (the monotonic clock stops while UTC advances) beyond Z is detected at the next `server_clock` record: new epoch `discontinuity`. A UTC step beyond Z does the same, documented as a false alarm. | Detection above Z guaranteed; LM12 |
| C-5 | Events with `rx > a` or `rx < s₀` are rejected and counted. | Guaranteed |
| C-6 | No computation uses S values from two epochs (instrumented property test). | Guaranteed |
| A-1 | The audit (§3.4, all eight steps) recomputes every `kt`, anchor, pending outcome and summary of invented captures exactly. | Guaranteed |
| A-2 | Tampering makes the audit fail and name the record: change one `a`, one `kt`, one anchor `m` or one `server_clock` record; remove a `clock` or `pending_expired` record; reorder two records; release after a deadline; refuse below the bound. | Guaranteed |

### 6.5 Readings, revisions, entries, pending and information time

| ID | Property | Rules |
|---|---|---|
| T-1 | No future knowledge. | R2 |
| T-2 | Finalised is latest (reduced-session comparison). | R3 |
| T-3 | Every AK/AF difference is attributed. | R4 |
| T-4 | Monotone knowledge, with conflicts appearing and resolving. | R6, V13, V15 |
| T-5a | Deterministic selection: every permutation and duplication of a recorded log, conflicts included, gives identical snapshots at every (T, K). | V6, R8a |
| T-5b | Final outcome: simulated live runs of the same provider messages with reordered and retimed delivery (equal-`rx` conflicting pairs, distinct `rev`s) are identical as finalised, and identical as known wherever both have admitted the fact's revisions. | V18, R8b |
| T-5c | Declared dependence: interim differences are confined as R8c states; a rule-2 pair delivered in opposite orders gives different final content (§9.10 B), and nothing else does. | V17, V18, R8c |
| T-5d | A mislabelled update in either order: kept, counted, same selection. | V3 |
| T-6 | Conflicts: withheld while both are admitted; not before the second's `kt` in AK; sampled kinds unknown; resolved by a higher `rev`. | V12–V15 |
| T-7 | Clock independence: shifting the server or viewer clocks by ±30 s between epochs changes no `kt`, snapshot or freshness label. | K1, K13, K22 |
| T-8 | Live equality: the last authority snapshot per displayed cursor value equals AK. | R1, K11 |
| T-9 | Keyframe exactness with revisions. | V10 |
| T-10 | Pending order and release: lowest offset first, equal `rx` ordered by offset, cascades, `kt(released) ≥ kt(releasing record)`, content unchanged (`sig` matches). | G25, G35, L6 |
| T-11 | Pending expiry: a release at exactly the deadline loses to the expiry; several expiries due together are written in deadline then offset order; expiries at `epoch_end` and `close`; `duplicate` at release. | G30, G36, G38 |
| T-12 | Bounds: arrivals beyond `N_car` or `N_total` are refused; no pending revision is ever evicted; each pending outcome is unchanged when later arrivals are added or removed. | G37 |
| T-13 | Entry state machine: add, withdraw, `replaces`, re-add, no-op transitions, ties at one `t`. | G16, G28 |
| T-14 | Rows: active cars, or cars with facts; a retroactive withdrawal never hides accepted facts. | G17, G31 |
| T-15 | Batch entry resolution is independent of line order. | G32 |
| T-16 | A viewer meeting an unknown car requests a resync. | G33 |
| T-17 | τ for updates, corrections, retractions, conflicts, revisions superseded on arrival (no visible effect), and a change of `t` both earlier and later (§9.12). | K16 |
| T-18 | Lateness: λ computed from τ; the on-time fractions in the summary equal those recomputed from the log; revisions with no visible effect are excluded. | K16, K17, MZ |

**Growing-fact scenarios and mutants (invented, committed).** Scenarios with expected snapshots at named
moments in both readings: the twelve timelines of §9, plus a car retiring in the pit lane, a segment with no
provider clock, hashed race-control ids, a pending revision that expires, one refused at a bound, and a restart
mid-session. New mutants, each of which some scenario must detect:
- cutoff off by D; `kt` ignored; retraction ignored; finalisation admitted as known;
- `pit_entry` never closed; provider clock ignored; schedule applied before its `t`; entry applied before its
  `t`; `replaces` ignored;
- conflict resolved by first arrival; mislabelled update rejected at acceptance;
- pending released with the receipt time instead of the release time; release allowed at the deadline; eviction
  instead of refusal;
- window not reset on reconnection or at a new epoch; minimum used instead of the M-th order statistic; clamp
  removed; S differences taken across epochs;
- τ computed from the old `t` only;
- Q7 applied to a hole.

This responds to the Phase 2.0 finding that held data cannot exercise live-only rules (the M8 limitation).

### 6.6 Causal grading (2H)

**Boundary scenarios, invented feeds, committed.** Each states the expected decision for every sample.

| # | Scenario | Exercises |
|---|---|---|
| CG-1 | Outlier evidence arrives within H | Q2, QC1 |
| CG-2 | The same evidence delayed beyond the point of decision | Q4, QC1, QC2 |
| CG-3 | A same-`t` duplicate arriving after the first was emitted | Q8, V16 |
| CG-4 | A bad crossing found at lap start, after the lap was shown | Q5, QC2, QC3 |
| CG-5 | Two candidate crossings near the line, the nearer arriving out of order | Q8, QC2 |
| CG-6 | A lap-start revision corrected after decisions were made | Q9 |
| CG-7a | An outage inside the hold window; backfill `completed` | Q6 a |
| CG-7b | Backfill `completed`, but the car has no data in the hole (it stopped) | Q6 a, recovered-empty parity |
| CG-7c | `partial`, with `covered` containing the sample's evidence interval | Q6 a |
| CG-7d | `partial`, with part of the evidence interval not in `covered` | Q6 b, QC9 |
| CG-7e | `partial`, with `covered` empty (the provider does not say which parts) | Q6 b |
| CG-7f | `refused`; `unsupported`; no outcome within `B_max` (`timed_out`) | Q6 b, P5, QC9 |
| CG-7g | Partial evidence on which a batch rule already rejects the sample | Q6 b, reason recorded |
| CG-8 | A reconnection without backfill: the first lap's samples that need crossing evidence from the hole | Q6 b (rejected), not Q7 |
| CG-9 | Lap 1 and an out lap with full coverage | Q7 (the parity exemption) |
| CG-10 | Samples reordered within H and beyond H | Q8, M6 |
| CG-11 | Session end during a hold, without a hole, and with a backfill outstanding | Q11 |
| CG-12 | Late backfill data after `timed_out` | Q10 |
| CG-13 | A restart during a hold (new epoch) | K22, Q6 |
| CG-14 | Mutants: decides before the hold; ignores holes; treats partial as complete; applies Q7 to a hole; retracts in the live layer | Each must be detected |

**Metrics, including the empty denominator (MZ).** M1–M9 per car and session. A test car whose batch-accepted
set is empty: (a) with no causal acceptances, and (b) with three. Expected:
- M1 is `null` with `status: "no_denominator"` in both cases;
- M2 reports 0 and 3 false acceptances;
- the pooled aggregate equals that of the other cars alone;
- an average of per-car ratios excludes this car and reports one exclusion.

In a session with no batch acceptances at all, the aggregate is also not applicable.

**Held-session replays, private and local only.** Each held session's raw samples are replayed under several
invented delivery models (constant, jitter, heavy-tailed, bursts), with injected outages, partial backfills and
reordering. Reported: M1–M9. QC1–QC3, QC6, QC7 and QC9 must pass; QC4 and QC5 are reported as evidence for JP's
thresholds. Only aggregate numbers are reported; no sample, position or derived location is committed.

### 6.7 Rule-to-test map

| Rules | Tests |
|---|---|
| E1–E11, Theorems 1–4 | E-1 to E-10, V-4 |
| K15, K20–K24, L1, L7, L8 | C-1 to C-6, A-1, A-2 |
| K3–K19 | A-1, T-1, T-7, T-8, T-17, T-18 |
| L2–L6 | V-2, V-3, A-1, A-2, T-10, T-11 |
| V1–V18 | V-3, V-5, T-2, T-5a–d, T-6, T-9 |
| R1–R8c | T-1 to T-5c, T-8, B-1 |
| G1–G39 | §9 scenarios, T-10 to T-16 |
| P1–P5 | CG-7a–g, §9.3 |
| Q1–Q11, QC1–QC9, M1–M9, MZ | CG-1 to CG-14, the metric tests, held replays |
| B1–B7 | B-1 to B-4, F-1 to F-5, V-1 |

---

## 7. Limitations carried forward

From the draft (§10.3): LM1–LM13. LM8–LM13 are new in revision 3: rule 2, coordinated stamps, the audit's
reach, backward steps, the cost of epochs and evidence losses.

From the Phase 2.0 closure (unchanged): the limits of held data and the need for synthetic scenarios (M8); map
label placement debt (2F); the iPad hitch under observation; the unsaved release-cache logs; test hooks in the
release build (2I).

---

## 8. Remaining ambiguities and open points

- **The proofs are not externally reviewed.** Theorems 1–4 were derived and numerically checked here (§2.1);
  nobody else has reviewed them.
- **Multiple backward steps** were reasoned about (the bounds add) but not simulated.
- **Z cannot tell a stopped monotonic clock from a stepped UTC clock** (LM12). A better discriminator would need
  an external reference, which is out of scope.
- **Evidence intervals** are defined as "the intervals the batch rules consult". The exact intervals for each
  OpenF1 batch rule must be written down when the live adapter is specified (2E/2H), and Q6 depends on them.
- **The connector–authority handshake** that shows a connector shares the epoch clock (K23) belongs to the Live
  Transport document (D15), which is not yet drafted.
- **The parameters** (A6) are unmeasured; every example value is illustrative.

---

## 9. Checks performed for revision 3

| Check | Result |
|---|---|
| Working tree before editing | Clean; HEAD 4bdc434, equal to the remote branch; all three documents read in full |
| Every JSON example in the draft parses; record types and payload fields match L2; `kt = E(a)` and `rx ≤ a` hold under the common model | 13 objects; all hold |
| §1.4.4 table, reproduced from the document's own numbers by a separate evaluator | 10 rows; all hold |
| §9.3 log excerpt, replayed through the order statistic | Freeze, stall, jump to +3 046 000, `kt` +3 047 000, event after `completed`: all hold |
| §9.7, §9.10 and §9.12 arithmetic | Holds |
| Estimator bounds (§2.1) | As reported there |
| Every `§` reference in the draft points to an existing heading; every cited rule is defined | No failures |
| Old wording removed (plausibility guard, J, suspect observations, the old A10, the old step bound, "after a reconnection without backfill" in Q7, first-arrival claims) | Only deliberate historical mentions remain |
| Files changed | The three draft documents only; `JPSF.md`, `src/`, adapters, app, tests and data untouched (checked with `git status` and `git diff`) |

Not checked:
- the proofs, by a second person;
- the §9 timelines not listed above (§9.1, §9.2, §9.4–§9.6, §9.8, §9.9, §9.11), beyond re-reading them against
  the revised rules. Their arithmetic is unchanged from revision 2, where it was checked.

---

## 10. What this revision does not do

- It does not change `JPSF.md`, `src/`, `adapters/`, `app/`, `test/` or any existing data format.
- It does not begin 2A's implementation step, 2B or any later milestone.
- It does not choose a provider or set any parameter.
- It does not draft the Live Transport document (D15).
