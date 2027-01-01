# JPSF 1.3 draft, revision 3.2: review pack

> **Status: DRAFT — NOT APPROVED.** Companion to `JPSF-1.3-DRAFT.md` (revision 3.2). Nothing here is implemented
> or approved for implementation. No file under `src/`, `adapters/`, `app/` or `test/`, no existing data
> format, and `JPSF.md` (1.2, in force) have been changed. This pack records how each review finding was
> handled and why, traceability, the effect on the existing engine, the decision register and the validation
> strategy. It describes effects and checks, not an implementation plan. `JPSF-1.3-CHANGES.md` lists what changed.

---

## 0. Revisions 3.1 and 3.2: targeted reviews (R31-01 to R31-08; R32-01 to R32-04)

Revision 3.2 (§0.11) is a narrow mathematical correction of 3.1. It changes only the draft's §1.4 (E6 and the
analysis of §1.4.3) and the statements in this pack and the change log that depend on it. §0.1 to §0.10 record
revision 3.1 and are amended in place only where 3.2 found them wrong, marked "(3.2)".

### Revision 3.1

Revision 3 (5dc48ee) was reviewed again against eight findings. §1 and §2 below record revision 3's own
dispositions; where 3.1 changed something they are amended in place and marked "(3.1)". Settled decisions (D21,
D26, the three-part order statement, refusal rather than eviction, incomplete evidence never accepted, epochs) were
kept; two concrete contradictions found while reviewing were fixed (duplicate identity, §0.9; the domain wording of
the regression rule, R31-03).

### 0.1 Status of each finding

| Finding | Status | Where |
|---|---|---|
| R31-01 Estimator mathematics (D3, D21) | **Resolved**, with the proofs **still unproven by independent review** | Draft §1.4.2–§1.4.3 |
| R31-02 Pending state transitions (D22) | **Resolved** | Draft §5.6 (G25, G38, G40, G41, transition table) |
| R31-03 Server clock and epochs (D24) | **Resolved** for the core specification; the connector handshake is **deferred** to the Live Transport document | Draft §1.10 |
| R31-04 Rule 2 and provider revisions (D25) | **Resolved in principle**: the rules are defined; which basis any real provider stream can have is **deferred** to the adapter specification (2E) | Draft §2.6 (V19–V21), V18 |
| R31-05 Backfill completeness (D27) | **Resolved in principle**; the evidence intervals are an explicit **deferred** condition for approving any grading implementation | Draft P5, §7.1, §7.2, §7.7 |
| R31-06 Audit guarantees | **Resolved**: claims narrowed to consistency; integrity protection is absent and stated as a limitation | Draft §3.5, LM10, LM14; this pack A-2, A-3 |
| R31-07 Order-independence test precision | **Resolved** | Draft V18, R8a–c; this pack T-5a–c, T-7, E-8a, E-8b |
| R31-08 Remaining validation | **Resolved** for arithmetic: all eight timelines recomputed (§0.10); parts not machine-checkable are listed | This pack §0.10, §9 |

### 0.2 R31-01: estimator mathematics

I re-derived every step from the definitions rather than from revision 3's summaries.

**Changed.**
- *Theorem 1* now separates an exact identity (no assumptions) from the bound. The bound needs only that there is
  no **backward** step in the window: a forward step only lowers the terms. (3.2: "in the window" was wrong; the
  condition is per observation, over `(σ_i, s]`, §0.11.2.) This was not stated before, and it is
  what justifies "forward step: no optimism" in the cases table.
- *Strictness.* Revision 3 wrote the bounds as strict. They are strict only when ρ_max > 0, because the strictness
  comes from `s − s_i < W`; with ρ_max = 0 equality can hold. They are now written "≤", with strictness stated.
  (3.2: 3.1's draft text said both inequalities of the first line are strict when ρ_max > 0; the first of them is
  not, §0.11.4.)
- *Ties, boundaries, prefixes.* The window is half-open: an observation leaves **at** `s_i + W`. The order
  statistic is over a multiset, so equal offsets or equal `a` need no tie-break. For a record's `kt`, only records
  with lower offsets count. A9 is stated for every window `(s − W, s]`, and therefore holds for every prefix of
  one.
- *A9 and A10 were circular.* A9 defined "faulty" as "violates A10", and A10 required a floor for non-faulty
  observations. Now A10 is the threshold `d* = ρ_max·W/(1 − ρ_max)` and A9 carries the single assumption. The
  meaning is unchanged with the weakest floor.
- *Tightness of A10 is now derived, not cited.* Take truthful heartbeats, constant delay d, the provider slow at
  exactly `1 − ρ_max`, and M observations received together. Just before they expire, the term is
  `ρ_max·(s − r) − (1 − ρ_max)d → ρ_max·W − (1 − ρ_max)d`. That is positive exactly when `d < d*`. Revision 3 had
  cited the numerical runs as the check; they are now corroboration only.
- *Theorem 2* uses sup, not max, because raw can fall at an expiry instant (the worked example reaches its
  supremum only as a left limit). The catch-up statement now names `x = E(u_L) − π(u_L)`; revision 3's wording
  ("ahead by x at u") was imprecise. It also says which parts hold across epochs: the magnitude holds on P, but the
  S-duration needs one epoch.
- *Theorem 3.* The hypothesis "A3, A9 and A10 hold with respect to the continuation π̃" is replaced by the plain
  assumptions, with a proof that A9 against π implies A9 against π̃ (leads only decrease).
  - (a) is proved for **any number** of steps: `E ≤ π + Σ(s)`.
  - (b) re-checked. It covers pre-step observations received after the step (they are classified by σ against
    s_b), and it uses the window boundary only as the expiry instant.
  - (c), separated steps act independently, is **new and proved by induction**. A first version of its proof
    had a gap: an earlier step larger than W broke one inequality. It was replaced before commit by an argument
    through E's monotonicity at the instant L.
  - (d), closely spaced steps, is **new and proved**, with the (weak) sum of all earlier steps.
- *Cases table.* "Delay floor rises: stall ≤ δ + ρ_max·W" is now marked **approximate, not proved**. I could not
  bound it without bounding E by the most recent raw, which Theorem 2 does not give. The "wrong stamp after
  silence" row is split into a guaranteed part (fewer than M observations cannot move E, for any M) and a
  conditional part. It now also states that with M = 1 a single stamp can move E.

**Not changed.** The estimator (E11), the clamp, W and M, and D21.

**Evidence classification.**

| Statement | Mathematical proof | Deterministic reference evaluator | Randomised numerical runs | Unverified |
|---|---|---|---|---|
| Theorem 1 identity and bound | Yes (§1.4.3) | — | No violation found | Independent review |
| Corollary 1 (non-optimism) | Yes (3.2: its stated condition was wrong; corrected to C1, §0.11.2) | Worked example, M = 2 | No violation (M = 1, 2, 3) | Independent review |
| d* sufficient and tight | Yes (both directions) | — | Supremum matched exactly | Independent review |
| Theorem 2 (clamp, catch-up) | Yes | Worked example, M = 1 | — | Independent review |
| Theorem 3 (a), (b) one step | Yes | — | Within bounds (Δ = 200, 500, 1 000, 5 000 ms) | Independent review |
| Theorem 3 (a) several steps, (c), (d) | Yes | — | Within bounds (§2.1, four scenarios) | Independent review |
| Theorem 4 (lag) | 3.1 said yes; **3.2: the statement was wrong** (§0.11.3) and is replaced | Worked example lags | — | Independent review |
| "Delay floor rises: stall about δ + ρ_max·W" | **No** | — | — | **Approximate, not proved** |
| A3, A9 hold for a real provider | — | — | — | **Unverified**: to be measured (A6) |

**Unresolved proof steps.** None known to me in Theorems 1–4 as now written. The only unproved statement is the
one marked approximate. The proofs have had no independent review, and this pack cannot supply one. (3.2: that
claim was wrong. Revision 3.2 found two errors in statements 3.1 called proved, Corollary 1's condition and
Theorem 4, and one wrong strictness remark. See §0.11.)

### 0.3 R31-02: pending transitions (D22)

**Changed.**
- A complete transition table (draft §5.6): nine transitions, each with its condition, record, counter, whether
  content is retained, whether finalisation can recover it, and whether it is deterministic under replay.
- `duplicate` is no longer a pending **expiry**. On re-examination it could not occur at release once duplicates
  are dropped on arrival against the pending set as well (new G40): an identical later arrival is dropped, and an
  identical earlier one would have made this arrival the duplicate. So it is a separate transition (dropped on
  arrival), with no pending record and no expiry record.
- Bound order (new G41): `N_car` before `N_total`; revisions with no car count towards `N_total` only.
- The audit re-runs the release loop instead of assuming releases come in pending order. A cascade can release a
  later-offset revision first: an `entry` released before the lap that waited for it.

**Not changed.** Offset order (G35), expiry precedence at the deadline (G36), refusal rather than eviction (G37),
retention without content (G39), and G25 and G34 in substance.

### 0.4 R31-03: server clock and epochs (D24)

**Changed.**
- The clock domains are named: host-monotonic (m, m₀, m_last), S (s₀, a, rx, a_prev) and host UTC (U).
- *Regression* is now a comparison of two monotonic readings of one clock in one epoch (`m < m_last`).
  Revision 3's K20 (vi) wording, and the review pack's C-3 ("a monotonic reading below the previous a"), compared
  across domains. The draft's old wording was only imprecise; C-3's was wrong.
- `s₀ = max(U, a_prev)` is stated to be a choice of label, not a comparison of clocks.
- *UTC unavailable:* `utc` null, `s₀ = a_prev`, no log opened without UTC, and the δ check off.
- *A stop or suspend* is detected only at the next `server_clock` record, if δ changes by more than Z. The exposure
  (up to one sync interval of mis-stamped records) is stated as LM16.
- *Crash during downtime:* pending revisions whose deadline passed while no process ran expire as `epoch_end`,
  never by comparing deadlines across epochs. Outstanding backfill requests become `timed_out` at a new epoch.
- *Connector clocks:* **until the Live Transport document defines and verifies a mechanism, no connector
  timestamp is ever used as `rx`** (K23).
- A "what happens when" table covers restart, reboot, regression, stop or suspend, UTC step, UTC unavailable and
  an unverified connector, and a paragraph separates what is guaranteed now from what is deferred.

**Not changed.** Epochs, K15, the max rule, K22's consequences and Z.

### 0.5 R31-04: rule 2 and provider revisions (D25)

**Changed.** New draft §2.6. Every stream declares a **revision basis**:
- `provider`: versions established by documentation or recorded evidence;
- `content`: a documented function of the content alone;
- `arrival`: the default, under which rule 2 applies.

V19 forbids `rev` derived from arrival order, receipt time or adapter counters. V20 gives the permitted behaviour
for each of the six cases of provider version information (available and reliable, absent, duplicated, reset,
inconsistent, present but not demonstrably monotonic). V21 covers `amend` under the `arrival` basis. V18's
exception 1 now names the streams it affects. §9.10 B is reworded to match: both statements carry the fact's
first `rev`.

**Not changed.** Rule 2 itself, and 1.2's meaning for batch captures.

**Deferred.** No provider is assumed to supply usable versions; which basis any OpenF1 stream can have is for the
adapter specification (2E), with evidence. Until then every stream is `arrival` (LM8).

### 0.6 R31-05: backfill completeness (D27)

**Changed.**
- P5 now recovers an interval only for a stream with a **completeness basis** defined by the adapter
  specification. Without one, `completed` and `covered` are recorded but prove nothing, and every hole stays
  unrecovered.
- New draft §7.7 lists what must be defined for every batch rule (EV1–EV6: interval, boundaries, coverage
  records, representation of missing records, partial versus complete, and confirmed absence versus missing
  evidence).
- It lists the 1.2 OpenF1 rules and, for each, what is and is not known from 1.2. Only "drop `0,0`" needs no
  interval. **No interval is invented.**
- Defining EV1–EV6 is an explicit condition for approving any grading implementation.
- §9.3 now states that its invented provider has a completeness basis.

**Not changed.** Q6 (b), Q7, Q10, Q11, QC9 and the outcome table (which is annotated).

### 0.7 R31-06: audit guarantees

**Changed.** New draft §3.5 separates three properties:
- consistency: established completely;
- integrity and authenticity: **not** established, because there is no hash chain, signature or checkpoint;
- completeness: **partly** established. Interior removal is caught without renumbering, and orphaned `pending`
  records and backfill requests are caught; tail truncation and unlogged duplicates are not.

LM10 is narrowed and LM14 is new. Test A-2 now claims detection only of *inconsistent* modifications, and a new
A-3 documents that a consistent rewrite passes. Integrity protection is not proposed here; it would be a separate
decision.

### 0.8 R31-07: order-independence test precision

**Changed.**
- V18 defines **equivalence** of admitted sets: a matching that preserves signature, `rev` and `layer`, and the
  `rx` order within equal `rev`. It makes three separate statements: final selection (a); as known at a cutoff
  where the admitted sets are equivalent (b); and nothing at other cutoffs, **with `kt`, τ and change cursors
  explicitly outside the equivalence** (c).
- R8a–c and T-5a–c now assert exactly that. T-5c's "and nothing else does" is narrowed to the causes that are
  defined and tested.
- T-7 is restated as invariance under a constant shift of each epoch's S labels, which follows from the rules. The
  viewer-clock part is deferred to the Live Transport document.
- E-8 is split into E-8a (guaranteed) and E-8b (conditional).

### 0.9 A contradiction found while reviewing: duplicate identity

Revision 3 defined a duplicate as "identical content signature". 1.2's `signature()` (`src/jpsf.mjs`) covers
kind, `t`, driver, `data` and `derived`, but **not `rev` or `rx`**. Keeping every revision (V1) and dropping any
later one with an earlier signature would turn a correction back to an earlier value (A → B → A, with rising
`rev`) into a dropped duplicate, leaving B selected. It would do the same to a rule-2 re-publication (A, B, A at
equal `rev`). 1.2's store compares only with the current winner, so it selects A in both cases.

3.1 defines a duplicate as the same `id`, `rev`, `rx` and signature (draft §2.2, G40). Batch captures are
unaffected: no held session repeats an id (V-5).

### 0.10 R31-08: the remaining timelines, recomputed

A scratch evaluator written for this review (outside the repository) computes E by the order statistic over an
invented heartbeat log, then `kt`, λ, admission and the reveal rules of each case. Expected values were transcribed
from the draft by hand.

**Result: 46 of 46 comparisons agree.**

| Timeline | Recomputed | Not machine-checked |
|---|---|---|
| §9.1 | τ, `rx`, `kt`, λ of all four revisions; selected revision at four cursors; the D = 300 variant | The log record's other fields (read) |
| §9.2 | Both `kt`, λ of the correction, the order at four (cursor, reading) points | — |
| §9.4 | Both `kt`; the first in-pit cursor without `pit_entry` (+1 819 900); the 2.6 s | — |
| §9.5 | Three `kt`; AK at three cursors; AF | — |
| §9.6 | `rx`, `kt`, admission and λ of the substitution; the colour update's `kt`, admission and `t` | The entry-list table (checked by reading G28) |
| §9.8 | Admission of the lap change before its `t`; both ids' times | The start-delay consequences (no arithmetic stated) |
| §9.9 | All three remaining-time values, and the 612 s consistency | — |
| §9.11 | `a`, `kt`, λ, display time; late with H = 3 000 | The fault episode's ranges (invented batch outcome; no arithmetic to check) |

Together with revision 3's checks (§1.4.4, §9.3, §9.7, §9.10, §9.12), **every §9 timeline's arithmetic has now
been recomputed by an evaluator.** This is not a committed test. V-4 specifies the committed equivalent.

---

### 0.11 Revision 3.2: targeted mathematical corrections (R32-01 to R32-04)

Starting point: commit 3c006e7 on `claude/redesign-phase-1-rhd0hg`, equal to the remote branch, clean tree.
Only the draft's E6 and §1.4.3 changed in substance; everything else in 3.2 follows from those changes.

#### 0.11.1 Status of each finding

| Finding | Status | Where |
|---|---|---|
| R32-01 Corollary 1: backward-step condition | **Resolved**: the 3.1 condition is false as worded (counterexample); replaced by the per-observation count condition C1, proved, with its threshold shown not to be lowerable. **Still unproven by independent review.** | Draft Corollary 1, E6, Theorem 3 (b), (c) citations; this pack E-4, E-11 |
| R32-02 Theorem 4: historical maximum | **Resolved**: the 3.1 theorem is wrong (its condition for raw's lag was wrong, and its E part held only as a one-sided inequality that the draft used as a two-sided one); counterexample given; replaced by parts (a)–(e). **Still unproven by independent review.** | Draft Theorem 4, cases table, "what E's errors can do", cost of M; this pack §1.3, E-12 |
| R32-03 Theorem 1 strictness | **Resolved**: each inequality's equality case stated; the bound itself unchanged | Draft Theorem 1 derivation; this pack E-6 |
| R32-04 E-10 classification | **Resolved**: E-10 split into a proved conditional part and an approximate, unproved part | This pack E-10a, E-10b, §0.2 table; draft cases table |

#### 0.11.2 R32-01: the exact condition for Corollary 1

*Derivation.* By Theorem 1, `raw(s) − π(s)` is the M-th largest of the terms `X_i − d_i − ε_i` over Obs(s).
For one observation, A3 and A3b give `π(s) − π(σ_i) ≥ (1 − ρ_max)(s − σ_i) − Δ_i(s)`, where `Δ_i(s)` sums the
backward steps in `(σ_i, s]` (forward steps only increase the advance). With `s − σ_i = (s − s_i) + d_i`:

```
term_i ≤ X_i + Δ_i(s) + ρ_max·(s − s_i) − (1 − ρ_max)·d_i
```

This is ≤ 0 whenever `X_i ≤ 0` and `d_i ≥ d* + Δ_i(s)/(1 − ρ_max)`, because then it is at most
`ρ_max·((s − s_i) − W) ≤ 0` (strictly < 0 when ρ_max > 0). Call an observation failing this **exposed**. The
M-th largest term is ≤ 0 as soon as at most M − 1 observations are exposed: among the M largest terms at least
one is then not exposed, and the M-th largest is at most it. That is **C1(s)**.

*Answers to the finding's questions.*
- **Interval.** `(σ_i, s]` for each observation separately: from its own send time to the evaluation time. This
  reaches back before the receipt window by that observation's delay, and possibly before the epoch's start
  (where A3 is assumed on the extended scale, as before).
- **Weakest condition.** Exactly, raw ≤ π iff fewer than M terms are positive; that is not checkable. In terms of
  leads, delays and step sizes, C1 is the weakest: for a truthful observation with delay below
  `d* + Δ_i(s)/(1 − ρ_max)`, a provider clock allowed by A3 (slow at exactly `1 − ρ_max`) makes the term positive
  as `s − s_i → W` (checked exactly below). A condition using other information (for example the actual rate)
  could be weaker; none is available from the feed.
- **Which observations.** Neither every observation nor a particular one. It is a count: at most M − 1 exposed.
  The proof does not identify which observation supplies the M-th largest term, so it cannot rely on particular
  ones.
- **A9.** Faulty observations are exposed whatever the steps. With no backward step in any observation's
  interval, C1 is A9. A9 alone is not enough once a backward step lies in some non-faulty observation's interval;
  A9 with some slack (fewer than M − 1 faulty) tolerates that many exposed non-faulty observations. Theorem 3 (b)
  is now a direct use of C1: after `s_L`, every pre-step observation still in the window has delay at least
  `d* + Δ/(1 − ρ_max)`, so only faulty ones are exposed.

*Why 3.1's wording was wrong.* "No backward step in the window" (the receipt window `(s − W, s]`) is neither
sufficient nor necessary:
- not sufficient: ρ_max = 0, M = 1, W = 100; a truthful heartbeat sent at 0 with delay 150; a step back of 300 at
  50. At s = 200 the window holds no step and A9 holds, but raw − π = +150;
- not necessary: a step inside the window does no harm to observations sent after it, nor to earlier ones whose
  delay exceeds the adjusted threshold.
  Theorem 1 itself had always stated the condition over `(σ_i, s]`; the corollary's hypothesis did not match it.

#### 0.11.3 R32-02: Theorem 4 re-derived

*Is revision 3.1's Theorem 4 false as written?* Yes, in two respects.
1. Its condition for raw's lag ("no step at all in the window") is the same error as R32-01: in the R32-01
   example, raw's lag is −150, not the delay of 150.
2. "E lags by at most raw's lag" is true, but only as `lag_E ≤ lag_raw`, which follows from `E ≥ raw` with no
   assumption. It gives no lower bound on E's lag. The draft used it as though E's lag were about the M-th
   smallest delay (the cases table's jitter row, "cost of M", the "lag + D behind" row). That reading is false.

*Counterexample* (the finding's adversarial case: a prior backward step followed by recovery). ρ_max = 0, M = 1,
W = 1 000; truthful heartbeats every 10 with delay 50; π(u) = u with a step back of 500 at 10 000. Exact values:

| s | Earliest send in window | raw | E | π | lag_raw | lag_E |
|---|---|---|---|---|---|---|
| 11 039 | 9 990 (before the step) | 10 989 | 10 989 | 10 539 | −450 | −450 |
| 11 040 | 10 000 (at the step, so after it, A3b) | 10 490 | 10 990 | 10 540 | 50 | −450 |
| 11 100 | 10 060 | 10 550 | 10 990 | 10 600 | 50 | **−390** |
| 11 490 | 10 450 | 10 940 | 10 990 | 10 990 | 50 | 0 |
| 11 540 | 10 500 | 10 990 | 10 990 | 11 040 | 50 | 50 |

From 11 040 on, no observation in the window has any step in its interval, so even the corrected current-window
condition holds; raw's lag is exactly the delay; but E is ahead by up to 450 ms, because it keeps the supremum
reached before. The optimism ends at 11 490, which is `u_L + x/(1 − ρ_max)` with `x = 450`, as Theorem 2(3)
predicts; raw catches E at 11 540.

*Replacement, with its conditions.*
- (a) `lag_raw(s)` = M-th smallest of `d_i − X_i + ε_i`: exact, no assumption.
- (b) Lower bound `(1 − ρ_max)·d₍M₎ − ρ_max·W` if every observation of Obs(s) has `X_i ≤ 0` and no backward step
  in `(σ_i, s]`. Upper bound `(1 + ρ_max)·d₍M₎ + ρ_max·W` if every observation is a truthful heartbeat with no
  step of either sign in `(σ_i, s]`. Both follow from the per-term bounds, because each is monotone in d_i.
- (c) `lag_E ≤ lag_raw`, always.
- (d) `lag_E(s) = inf over u ≤ s of [lag_raw(u) + π(s) − π(u)]`, from E's definition. So `lag_E(s) ≥ 0` **iff**
  `raw(u) ≤ π(s)` for all earlier u. A sufficient condition is historical, not current: no backward step in
  `(u, s]` and C1(u) at every earlier u at which raw was defined. With steps, `lag_E ≥ −Σ(s)` (Theorem 3 a).
- (e) No condition on the current window alone bounds E's lag from below.

*Epochs.* E is a supremum over the whole log and is not reset at a new epoch; only the window is. (d) uses π at
real instants, so it holds across epochs, and historical optimism carries into a new epoch (checked: emptying the
window at 11 060 gives the same values at 11 100). Only the S-duration of a catch-up is epoch-scoped, as already
stated in Theorem 2(3).

*Dependent statements updated.* E6 (the condition is historical); the cases table (a preface saying the
non-step rows assume no backward step at any time, and the jitter row now distinguishes raw's lag from E's); "the
live view is about lag + D behind" (conditional on the whole history); "cost of M"; this pack's §1.2 limits
paragraph and §1.3 lag row; tests E-4 and new E-12. Theorems 2 and 3 are unchanged: they were already stated
over the history (Theorem 2 uses the supremum; Theorem 3 bounds E, not raw).

#### 0.11.4 R32-03: strictness in Theorem 1

The displayed chain has three inequalities, now numbered in the draft:
- (1) `X_i − d_i − ε_i ≤ X_i − (1 − ρ_max)·d_i + ρ_max·(s − s_i)` is A3's rate bound. **Equality** holds when π
  advances at exactly `1 − ρ_max` over `(σ_i, s]` with no step, for any ρ_max. Checked exactly: ρ_max = 1/100,
  d = 20, s − σ = 300: both sides are −17.
- (2) `… ≤ X_i + ρ_max·W − (1 − ρ_max)·d_i` uses `s − s_i < W`: **strict when ρ_max > 0** (in the same example,
  −17 < −14.8), equality when ρ_max = 0.
- (3) `raw − π ≤ X₍M₎ + ρ_max·W`: strict when ρ_max > 0, because termwise strict inequality survives the M-th
  order statistic (argument in the draft); equality attainable when ρ_max = 0 (truthful, zero delay, rate 1).

Downstream: Corollary 1's "< 0 when ρ_max > 0" rests on (2), as now stated; the tightness argument's supremum is
a limit as `s − s_i → W` and is not attained when ρ_max > 0, consistent with (2); E-6 said "below X + ρ_max·W",
which is wrong for ρ_max = 0 and is now "at most, strictly below when ρ_max > 0". The bound itself is unchanged.

#### 0.11.5 R32-04: E-10 and the delay-floor-rise bound

E-10 classified both halves as "Bound". They have different standing:

| Statement | Class | Basis |
|---|---|---|
| Delay floor falls: E's jump is at most the lag before it | **Proved, conditional** (E ≤ π just after the jump, which holds under Theorem 4 (d)'s historical condition: A9 throughout and no backward step at any earlier time) | After the jump E ≤ π (Corollary 1 and Theorem 4 d), so the jump is at most `π − E` before it |
| Delay floor rises by δ: stall about δ + ρ_max·W | **Approximate, not proved, and not numerically checked** | "Floor" is not defined precisely enough to state a theorem; E can also stall after jitter alone, because it keeps a supremum set by a brief group of fast observations |

E-10 is split into E-10a and E-10b. E-10b may record the stall in a test run but must not assert the bound. Every
mention of the bound in the three documents now says approximate and unproved; none calls it a bound without that
label.

#### 0.11.6 Evidence for revision 3.2

| Statement | Mathematical proof | Exact (rational) evaluation of a fixed example | Randomised runs | Unverified |
|---|---|---|---|---|
| Corollary 1 with C1 | Yes, in the draft (not independently reviewed) | R32-01 counterexample; the threshold `d* + Δ/(1 − ρ_max)`: a delay 0.1 below it gives raw − π = +0.099, at it −0.000 (ρ_max = 0.01, W = 500, Δ = 40) | 8 000 instants with up to four backward and forward steps, M = 1–3, ρ_max = 0, 1e-3, 1e-2: no instant with C1 true and raw > π; 2 079 instants with C1 false and raw > π. 1 063 further instants with exposed non-faulty observations but C1 true: raw ≤ π at all | Independent review |
| 3.1's Corollary 1 wording false | Counterexample | Reproduced | — | — |
| Theorem 4 (a)–(e) | Yes, in the draft | The table in §0.11.3 | 2 000 instants, no steps, arbitrary delays: (b) bounds and (c) held at all. With A9 imposed (delays ≥ d*) and forward steps: 2 000 instants, 0 ≤ lag_E ≤ lag_raw at all. Without A9, lag_E < 0 occurred (17 instants), as expected | Independent review |
| 3.1's Theorem 4 false as used | Counterexample | Reproduced, including the epoch-reset variant | — | — |
| Strictness of (1)–(3) | Yes | Equality in (1) and strictness in (2) for ρ_max = 1/100; equality in (3) for ρ_max = 0 | — | — |
| Delay-floor-rise bound | **No** | — | — | **Approximate, not proved** |

The evaluators are scratch scripts outside the repository (exact rational arithmetic for the fixed examples,
floating point for the randomised runs). They sample the assumptions; they prove nothing.

---

## 1. Disposition of the revision 3 findings (revision 3; amended where marked 3.1)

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
step (LM9). The cost is a lag of about the M-th smallest delay (raw's lag; E's is at most that, 3.2), and M
observations before each recovery.

### 1.3 R3-03: mathematics

What changed, and why:

| Item | Revision 2 | Revision 3 | Reason |
|---|---|---|---|
| Estimator | Minimum + guard J/M | M-th order statistic | §1.2 |
| Rate model | "Constant rate" used in the derivation | Rate bounded in `[1 − ρ_max, 1 + ρ_max]` | Constant rate was stronger than needed and was not assumed elsewhere |
| A10 | "A delay floor above ρ_max·W" | `d_floor ≥ ρ_max·W/(1 − ρ_max)` for non-faulty observations. (3.1: restated as the threshold d*, with A9 the single assumption, §0.2.) | This is the derived condition; revision 2's assumption disagreed with its own derivation |
| Non-optimism (E6) | Conditional on A3, A9, A10 | The same, **and no backward step**; A9 redefined (at most M − 1 faulty per window) | A backward step makes E optimistic; the old E6 ignored this while A3b allowed steps |
| Backward step | "Optimism ≤ Δ for at most W + Δ" | Theorem 3: ≤ Δ (proved via the continuation π̃); ends within `W + (2Δ + ρ_max·W)/(1 − ρ_max)` | The old duration ignored pre-step observations still in flight after the step |
| Wrong-stamp bound | "≤ X if X ≤ J" | Up to M − 1 stamps: no optimism. M or more: up to the M-th largest lead + ρ_max·W | Follows from Theorem 1 |
| Lag | "About the least delay" | The M-th smallest delay, within ρ_max·(W + d) (Theorem 4). (3.2: that is raw's lag, with the step condition per observation; E's lag is at most raw's and can be negative after a past backward step, §0.11.3.) | Follows from Theorem 1 |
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
- **Causes:** `timeout`, `epoch_end` and `close` (expired); `bound_car` and `bound_total` (refused). (3.1: revision 3
  also listed `duplicate` as an expiry cause; it is now a separate transition on arrival, §0.3.)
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

All numerical checks below were run in scratch evaluators outside the repository. They are evidence for this
review, not committed tests; the committed equivalents are specified in §6. (3.1) Each row is classified: **D**, a
deterministic reference evaluation of a fixed example; **R**, randomised runs, which sample the assumptions and
prove nothing. The proofs are in the draft's §1.4.3 and are classified in §0.2.

### 2.1 The estimator

| Check | Result |
|---|---|
| D: §1.4.4 worked example, every row (3.1: including the exclusion of #4 at exactly +9 400, where raw is 6 500 and E is the left-limit supremum 7 000) | Reproduced: E, raw and π at all ten listed times. M = 2 is never ahead; M = 1 is ahead by 1 100 ms from s = +5 400. |
| R/D: tightness of the threshold (ρ_max = 1e-4, W = 60 s, provider slow, constant delay d) | max(E − π) = ρ_max·W − (1 − ρ_max)·d exactly: d = 7.0006 → −0.9999; d = 6.0006 (the threshold) → 0.0000; d = 5.0006 → +0.9999; d = 0 → +6.0000 ms. |
| R: M = 1, 2, 3; ρ = ±1e-4; delay floor just above the threshold; at most M − 1 faulty stamps per window (lead 3 000 ms) | max(E − π) ≤ 0 in every run (largest −0.017 ms); no violation of Theorem 1's general bound. |
| R: the same with M faulty stamps per window (collusion) | E ahead by 2 980–2 994 ms, below lead + ρ_max·W, as Theorem 1 predicts. This demonstrates LM9; it is not a pass. |
| R: delays below the threshold (floor 0), no faulty stamps | max(E − π) = 5.97 ms (M = 1) and 5.27 ms (M = 3), below ρ_max·W = 6 ms. |
| R: backward step Δ = 500 ms | max(E − π) = 499.96 ms (M = 1) and 498.72 ms (M = 3): ≤ Δ. |
| R: backward-step duration (Δ = 200, 1 000, 5 000 ms; M = 1) | 59 950, 60 750 and 64 757 ms, against bounds of 60 406, 62 006 and 70 007 ms. |
| R (3.1): several backward steps (ρ_max = 1e-3, W = 2 s, provider slow at the worst rate, delays just above d*, heartbeats every 5 ms) | Separated steps of 100 and 300 ms: optimism 99.5 and 299.5 ms (not 400), ending 2 086 and 2 285 ms after each step, against bounds of 2 202 and 2 603 (Theorem 3 c). Steps 100 ms apart: optimism 399.5 ms, last positive 2 279 ms after the second step against 2 903 (Theorem 3 d); M = 3 gave the same. Three irregular steps (50, 400, 200 ms): within (a) and (d). In every run `E − π − Σ(s) ≤ −0.24` ms (Theorem 3 a). |

**Not established.** The randomised runs sample the assumptions; they do not prove anything. The proofs are the
draft's Theorems 1–4. I checked them step by step, but nobody else has reviewed them. (3.1: several backward steps
are now both proved, Theorem 3 a, c and d, and simulated, in the row above.)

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
| Revision basis per stream (V19–V21, `revisions` in `capture.json`) | R31-04 | D25 | Revised (3.1) |
| Completeness basis and evidence specification (P5, §7.7, `backfill.completeness`) | R31-05 | D27 | Revised (3.1) |
| Audit reach (§3.5) | R31-06 | — | A statement of limits; no decision needed |
| Duplicate identity (same `id`, `rev`, `rx`, signature; G40) | Found in 3.1 review (§0.9) | — | A correction; no decision needed |

No new requirement is placed on historical (batch) sessions.

---

## 4. Effect on the existing session engine

"Batch effect" is the effect on every session held today; B1 requires it to be none.

| Change | Engine today | Effect when implemented | Batch effect |
|---|---|---|---|
| Revision history (V1) | `ingest` replaces the old event | Facts keep revisions; series resolve each fact at K | None |
| Cutoff K (§1.6) | `snapshot(T)` | `snapshot(T, K)` | None (K7) |
| Duplicate identity (§2.2, G40) | Same content as the current winner: dropped | Same `id`, `rev`, `rx` and content: dropped; other revisions kept | None: no repeated ids |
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

| # | Decision | Status | Position (revision 3.1) | Alternative |
|---|---|---|---|---|
| D1 | `kt` in the envelope; `a` in the canonical log | Approved | Unchanged | — |
| D2 | D constant per session, measured | Approved | Unchanged (K17: it guarantees nothing) | — |
| D3 | Live-edge estimator | **Revised**; **not recommended for approval until an independent review of §1.4.3 has taken place**; ready for that review | M-th order statistic, clamped (E11). Theorems 1–4 re-derived in 3.1. 3.2: Corollary 1's condition corrected to the per-observation count C1; Theorem 4 replaced (E's lag depends on the whole history); strictness stated per inequality. One statement remains approximate and unproved. | A provider clock used directly, if one exists |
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
| D21 | Robustness of the edge against wrong stamps | **Replaced** (settled); recommended: approve | M-th order statistic (E11), M measured in 2E/2H. No change in 3.1. | Revision 2's guard with provisional floors (bound 2J, more state, special cases; not recommended) |
| D22 | Pending parameters and policy | **Revised**; recommended: approve | `P_max`, `N_car`, `N_total` from measurement in 2E; refuse at a bound, never evict; expiry wins at the deadline. 3.1: full transition table; `duplicate` removed as an expiry and made a transition on arrival (G40); bound order (G41); release order re-derived by the audit. | Evict the oldest at a bound |
| D23 | Entry-list semantics | Approved | — | — |
| D24 | Server time | **Revised**; recommended: approve for the core specification | Epochs with persisted anchors; a new epoch per process start; `server_clock` checks with tolerance Z. 3.1: clock domains named; regression compares monotonic readings only; UTC unavailable defined; suspend exposure stated (LM16); no connector timestamp used as `rx` until the Live Transport document verifies one. Condition: that document (D15) for connectors and viewer `now()`. | Continue an epoch across restarts on one host (unverifiable; not recommended) |
| D25 | Rule 2 and the revision basis | **Revised (3.1)**; recommended: approve the rules; each stream's basis is decided in 2E | Keep rule 2 (1.2's meaning), declared (V18 1). Every stream declares a basis: `provider` (with evidence), `content` (a documented content rule) or `arrival` (the default). No `rev` from arrival order or adapter counters (V19); defined behaviour for absent, duplicated, reset, inconsistent and unproven provider versions (V20). Condition: evidence for any `provider` basis in the adapter specification. | Treat every same-`rev`, different-content pair as a conflict (order-independent, but withholds every re-published fact) |
| D26 | Mislabelled updates | **New** (settled); recommended: approve | Keep and count them (V3), so acceptance does not depend on order. No change in 3.1. | Reject at acceptance (order-dependent; revision 2) |
| D27 | Backfill deadline and missing evidence | **New, revised (3.1)**; recommended: approve in principle; no grading implementation before §7.7 is met | `B_max` from measurement; outcome `timed_out`; incomplete evidence rejected (`evidence_unrecovered`). 3.1: recovery only under a completeness basis defined by the adapter specification; EV1–EV6 to be defined for every batch rule; `timed_out` also at a new epoch. | Hold until finalisation (no live display at all) |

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
| E-4 | With A3 and A9 constructed to hold (random delays at or above d*, drift up to ±ρ_max, up to M − 1 faulty stamps of any lead per window, forward steps allowed) and **no backward step at any time**: E ≤ π throughout. | Conditional |
| E-5 | A9 broken only through delays (delays below d*, leads ≤ 0): optimism at most ρ_max·W. With truthful heartbeats, constant delay d, worst-case drift and M observations received together, the supremum equals `ρ_max·W − (1 − ρ_max)·d` (the tightness derivation of §1.4.3). | Bound |
| E-6 | M faulty stamps in one window, the M-th largest lead X₍M₎: optimism at most X₍M₎ + ρ_max·W (strictly below when ρ_max > 0), then a stall until π catches up, within x/(1 − ρ_max) of the last instant raw is ahead, where x ≤ X₍M₎ + ρ_max·W is E's lead then. | Declared limit (LM9) |
| E-7 | A ratchet (stamps each further ahead, fewer than M per level per window): no optimism. | Conditional; adversarial |
| E-8a | Fewer than M observations since a reset, stall or new epoch, of any content (including one far ahead after silence): E does not move. | Guaranteed; adversarial; any M |
| E-8b | Once M observations are present after such a reset, with at most M − 1 faulty: no optimism. With M = 1, one stamp ahead after silence moves E, as documented. | Conditional (A9); declared for M = 1 |
| E-9 | One backward step Δ: optimism ≤ Δ, ending within `W + (2Δ + ρ_max·W)/(1 − ρ_max)`. Several steps: ≤ Σ(s) at all times (Theorem 3 a); separated by more than each B_k, each ≤ its own Δ_k and ending within its own bound (c); closely spaced, ending within (d)'s bound. Observations sent before a step but received after it are included. | Bound (Theorem 3) |
| E-10a | Delay floor falls: E's jump is at most the lag just before it (no backward step at any time; A9). | Proved, conditional |
| E-10b | Delay floor rises by δ: record the stall; compare with δ + ρ_max·W for information only. The test must not assert that bound. | **Approximate, not proved**; observation only |
| E-11 | Corollary 1's condition: a backward step before the receipt window but after an observation's send time makes raw ahead even though the window holds no step and A9 holds (draft counterexample); the computed C1 fails there. Randomised: wherever C1 holds, raw ≤ π. | Conditional; adversarial |
| E-12 | Theorem 4 (d), (e): after a backward step whose observations have all left the window, raw's lag equals the delay while E is still ahead (the §0.11.3 table, exactly); `lag_E ≤ lag_raw` at every instant; `lag_E = inf over u of (lag_raw(u) + π(s) − π(u))`; the same with a new epoch in between. | Guaranteed (c), (d); the example is exact |

### 6.4 Server clock and audit

| ID | Check | Kind |
|---|---|---|
| C-1 | Anchors: `s = max(utc, a_prev)` and `adjusted` correct, including with a UTC clock behind `a_prev`. | Guaranteed |
| C-2 | A restart, a reboot and a clock change each produce an `epoch` record; pending revisions expire with `epoch_end`, including one whose deadline passed during the downtime; outstanding backfill requests become `timed_out`; freshness ages are unknown until the first receipt; the window is empty. | Guaranteed |
| C-3 | Within one epoch, a monotonic reading below the last one used in that epoch (`m < m_last`, the same clock): the reading is not used; a new epoch with reason `regression`; `a` is still non-decreasing. | Guaranteed |
| C-4 | A simulated suspension (the monotonic clock stops while UTC advances) beyond Z is detected at the next `server_clock` record: new epoch `discontinuity`. A UTC step beyond Z does the same, documented as a false alarm. | Detection above Z guaranteed; LM12 |
| C-5 | Events with `rx > a` or `rx < s₀` are rejected and counted. A connector-supplied timestamp is never used as `rx` (K23). | Guaranteed |
| C-6 | No computation uses S values from two epochs (instrumented property test). | Guaranteed |
| C-7 | UTC unavailable at an epoch start: `utc` null, `s₀ = a_prev`; the δ check is skipped for that stretch and the summary says so. Opening a log without UTC is refused. | Guaranteed |
| A-1 | The audit (§3.4, all eight steps) recomputes every `kt`, anchor, pending outcome and summary of invented captures exactly. | Guaranteed |
| A-2 | **Inconsistent** modifications make the audit fail and name the record: change one `a`, one `kt`, one anchor `m` or one `server_clock` record without recomputing what depends on it; remove a `clock` or `pending_expired` record; remove a record without renumbering; reorder two records; release after a deadline; refuse below the bound. | Guaranteed (consistency only, §3.5) |
| A-3 | A **consistent** rewrite (new `a` values with every `kt` recomputed) and a truncation after a complete record both **pass** the audit. The test documents this limit; it does not assert detection. | Declared limit (LM14) |

### 6.5 Readings, revisions, entries, pending and information time

| ID | Property | Rules |
|---|---|---|
| T-1 | No future knowledge. | R2 |
| T-2 | Finalised is latest (reduced-session comparison). | R3 |
| T-3 | Every AK/AF difference is attributed. | R4 |
| T-4 | Monotone knowledge, with conflicts appearing and resolving. | R6, V13, V15 |
| T-5a | Deterministic selection: every permutation and duplication of the `event` records of a recorded log (with their `kt` and `rx`), ingested into a store, conflicts included, gives identical snapshots at every (T, K). | V6, R8a |
| T-5b | Final outcome: simulated live runs of the same provider messages with reordered and retimed delivery, constructed so that each fact's final admitted sets are equivalent (V18: matched signature, `rev`, `layer`, and `rx` order within equal `rev`). Assert: identical as finalised at every T; and, at each cutoff K at which a fact's admitted sets are equivalent in both runs, identical as-known selection at `T = K − D`. Do **not** assert equal `kt`, τ, or as-known equality at cutoffs where the admitted sets differ. | V18, R8b |
| T-5c | Declared dependence: in the same runs, every as-known difference is at a fact whose admitted sets at that cutoff are not equivalent, and every as-finalised difference is explained by rule 2 (a rule-2 pair in opposite orders, §9.10 B) or by a pending expiry or refusal. Only these defined causes are tested; nothing is claimed about other perturbations. | V17, V18, R8c |
| T-5d | A mislabelled update in either order: kept, counted, same selection. | V3 |
| T-6 | Conflicts: withheld while both are admitted; not before the second's `kt` in AK; sampled kinds unknown; resolved by a higher `rev`. | V12–V15 |
| T-7 | Label shift: adding a constant to every S value of one epoch (as a shifted UTC reading at its anchor would, where K21's maximum does not take effect) changes no `kt`, τ, snapshot, pending or backfill outcome, or freshness age; `a` values and `adjusted` may change. A UTC step inside an epoch changes no S value (and triggers C-4 above Z). The viewer-clock part depends on the Live Transport document and is not tested here. | K1, K13, K21, K22 |
| T-8 | Live equality: the last authority snapshot per displayed cursor value equals AK. | R1, K11 |
| T-9 | Keyframe exactness with revisions. | V10 |
| T-10 | Pending order and release: lowest offset first, equal `rx` ordered by offset, cascades, `kt(released) ≥ kt(releasing record)`, content unchanged (`sig` matches). | G25, G35, L6 |
| T-11 | Pending expiry: a release at exactly the deadline loses to the expiry; several expiries due together are written in deadline then offset order; expiries at `epoch_end` and `close`. | G30, G36, G38 |
| T-12 | Bounds: arrivals beyond `N_car` or `N_total` are refused, with `bound_car` when both are exceeded; a revision with no car counts towards `N_total` only; no pending revision is ever evicted; each pending outcome is unchanged when later arrivals are added or removed. | G37, G41 |
| T-13 | Entry state machine: add, withdraw, `replaces`, re-add, no-op transitions, ties at one `t`. | G16, G28 |
| T-14 | Rows: active cars, or cars with facts; a retroactive withdrawal never hides accepted facts. | G17, G31 |
| T-15 | Batch entry resolution is independent of line order. | G32 |
| T-16 | A viewer meeting an unknown car requests a resync. | G33 |
| T-17 | τ for updates, corrections, retractions, conflicts, revisions superseded on arrival (no visible effect), and a change of `t` both earlier and later (§9.12). | K16 |
| T-18 | Lateness: λ computed from τ; the on-time fractions in the summary equal those recomputed from the log; revisions with no visible effect are excluded. | K16, K17, MZ |
| T-19 | Duplicates: an exact re-delivery (same `id`, `rev`, `rx`, content) is dropped against an accepted and against a pending revision, and counted; A → B → A with rising `rev`, and A, B, A at equal `rev` with rising `rx`, both select A. | §2.2, G40 |
| T-20 | Revision basis: a validator or adapter-test check that every live stream declares a basis; an adapter fixture with provider versions duplicated, reset without a signal, and regressing produces the V20 behaviour and counters, and never a `rev` derived from arrival. | V19–V21 |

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
- window not reset on reconnection or at a new epoch; observation kept at exactly `s_i + W`; minimum used
  instead of the M-th order statistic; clamp removed; S differences taken across epochs;
- duplicates detected by signature alone (drops A → B → A); a connector-supplied timestamp used as `rx`;
  `completed` treated as recovery without a completeness basis;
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
| CG-7h | `completed` and `partial` outcomes on a stream with **no** completeness basis: every sample whose evidence meets the hole is rejected | P5, Q6 b, §7.7 |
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
| E1–E11, Theorems 1–4, Corollary 1 (C1) | E-1 to E-9, E-10a, E-10b, E-11, E-12, V-4 |
| K15, K20–K24, L1, L7, L8 | C-1 to C-7, A-1, A-2, A-3, T-7 |
| K3–K19 | A-1, T-1, T-7, T-8, T-17, T-18 |
| L2–L6, §3.5 | V-2, V-3, A-1, A-2, A-3, T-10, T-11 |
| V1–V21 | V-3, V-5, T-2, T-5a–d, T-6, T-9, T-19, T-20 |
| R1–R8c | T-1 to T-5c, T-8, B-1 |
| G1–G41 | §9 scenarios, T-10 to T-16, T-19 |
| P1–P5, EV1–EV6 | CG-7a–h, §9.3 |
| Q1–Q11, QC1–QC9, M1–M9, MZ | CG-1 to CG-14, the metric tests, held replays |
| B1–B7 | B-1 to B-4, F-1 to F-5, V-1 |

---

## 7. Limitations carried forward

From the draft (§10.3): LM1–LM16. LM8–LM13 are new in revision 3: rule 2, coordinated stamps, the audit's
reach, backward steps, the cost of epochs and evidence losses. LM14–LM16 are new in 3.1: no integrity protection of
the log, grading blocked until the evidence specification exists, and the undetected exposure of a monotonic-clock
stop. LM8 and LM10 are narrowed in 3.1.

From the Phase 2.0 closure (unchanged): the limits of held data and the need for synthetic scenarios (M8); map
label placement debt (2F); the iPad hitch under observation; the unsaved release-cache logs; test hooks in the
release build (2I).

---

## 8. Outstanding dependencies and open points (3.1; 3.2 where marked)

| Depends on | What | Blocks |
|---|---|---|
| **Independent proof review** | Theorems 1–4 and Corollary 1 (draft §1.4.3), as corrected in 3.2, proved here and checked numerically, not reviewed by anyone else. Revisions 3.1 and 3.2 each found errors in statements previously called proved, which is a reason to require the review. The delay-floor-rise bound is approximate and is not proved. | D3; any claim in §1.4 beyond E1–E5 and E8–E11 |
| **OpenF1 (live) adapter specification, 2E/2H** | The revision basis of every stream (§2.6), with evidence for any `provider` basis; the completeness basis of every backfilled stream (P5); EV1–EV6 for every batch grading rule (§7.7); the exact meaning of `completed` and `covered` | Any `provider` or `content` basis; any recovery of a hole; **approval of any grading implementation** |
| **Live Transport document (D15)** | How, if ever, a connector is shown to share the authority's epoch clock (until then none does, K23); how a viewer estimates S for `now()` (K13); the version handshake (B7) | Connector-stamped `rx`; the viewer-clock part of T-7 |
| **Parameter measurement (A6)** | D, W, M, H, `P_max`, `N_car`, `N_total`, `B_max`, Z, the sync interval, and ρ_max (hence d*) | Every numeric bound; whether A9 holds for a real provider |
| **Future implementation milestones** | Every test in §6 (none exists); the audit tool; the reference evaluator of V-4 | Any claim that a test has passed |

Open points that no document listed above resolves:
- **Z cannot tell a stopped monotonic clock from a stepped UTC clock** (LM12), and it misses changes below Z
  (LM16). A better discriminator needs an external reference, which is out of scope.
- **Integrity of the log** (LM14). Whether to add a hash chain, a signature or external checkpoints is a possible
  future decision. It is not proposed here.
- **Closely spaced backward steps.** Theorem 3 (d) bounds them by the sum of **all** earlier steps. That is proved
  but weak for long sessions; a tighter general statement is not attempted.

---

## 9. Checks performed

### 9.1 For revision 3 (history)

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
  the revised rules. (3.1: revision 3 said their arithmetic "was checked" in revision 2; that is not something this
  pack can show. They have now been recomputed, §0.10.)

### 9.2 For revision 3.1

Every row below was actually run. "Scratch" means a script outside the repository, not a committed test.

| Check | Result |
|---|---|
| Starting state | Branch `claude/redesign-phase-1-rhd0hg`, HEAD 5dc48ee, equal to the remote branch, clean tree; all three documents read in full before editing |
| Derivations of §1.4.3 re-done by hand from the definitions | Findings in §0.2; no unresolved step known; one statement marked approximate; **no independent review** |
| Scratch: §1.4.4 worked example, including the exact expiry instant | At +9 400 the window holds #5 and #6 only, raw is 6 500 and E is 7 000 (the supremum); worst E − π over the run is −400 ms, as revision 3 reported |
| Scratch: several backward steps (four scenarios, §2.1) | No violation of Theorem 3 (a), (c) or (d) |
| Scratch: the eight remaining timelines (§0.10) | 46 of 46 values agree with the draft |
| Every JSON example in the draft parses; record types, `kt = a − 2 400` and `rx ≤ a` for every `event` record under the common model | 13 objects; all hold |
| Every `§` reference in the draft and the review pack resolves to a heading of the document it names | No failures |
| Every rule, assumption, limitation, ambiguity and evidence label cited in any of the three documents is defined in the draft | No failures |
| Every decision number used in the draft or the change log has a row in the register (§5) | No failures (27 rows) |
| Test identifiers cited are defined in §6 | Only deliberate historical mentions of the old E-8 and T-5 remain |
| Status line "DRAFT — NOT APPROVED" in the header of all three documents | Present |
| Stale wording scan (`duplicate` as an expiry cause, "A3, A9 and A10" in live rules, "nothing else does", "in pending order", "tampering", the cross-domain regression wording) | Only historical mentions in §1, §2 and the change log's earlier sections |
| Files changed against 5dc48ee | The three documents only; `JPSF.md`, `src/`, `app/`, `test/`, `adapters/` and `PHASE2-PLAN.md` unchanged (`git diff`) |

Not done: an independent proof review; any committed or executed test of the specification (none exists; §6
describes tests to be written after approval); any check against real provider data.

### 9.3 For revision 3.2

Every row below was actually run unless it says otherwise. "Scratch" means a script outside the repository
(`r32.py` and `r32b.py` in the session scratchpad), not a committed test.

| Check | Result |
|---|---|
| Starting state | Branch `claude/redesign-phase-1-rhd0hg`; HEAD 3c006e7, equal to `origin` after a fetch; clean tree |
| Derivations of Corollary 1 (C1), Theorem 1's equality cases and Theorem 4 (a)–(e), by hand from the definitions | Written out in the draft; **reasoning, not machine-checked, not independently reviewed** |
| Scratch, exact arithmetic: R32-01 counterexample | raw − π = +150 at s = 200 with no step in the receipt window and A9 holding |
| Scratch, exact: threshold of C1 | 0.1 below `d* + Δ/(1 − ρ_max)`: +0.099; at it: −0.000 (ρ_max = 0.01, W = 500, Δ = 40) |
| Scratch, randomised: C1 sufficient | 8 000 instants, no counterexample; 2 079 instants where C1 failed and raw was ahead; 1 063 instants with exposed non-faulty observations and C1 true, raw ≤ π at all |
| Scratch, exact: Theorem 4 counterexample | The §0.11.3 table, every value; the epoch-reset variant gives the same values at 11 100 |
| Scratch, randomised: Theorem 4 (b), (c); (d) with A9 | 2 000 + 2 000 instants, no violation; lag_E < 0 appears only when A9 is not imposed (17 instants), as expected |
| Scratch, exact: strictness | (1) equality and (2) strict at ρ_max = 1/100; (3) equality at ρ_max = 0 |
| Every JSON example parses; `kt = a − 2 400`, `rx ≤ a` | 13 objects; all hold |
| Section references in the draft, the review pack and the change log | All resolve (one automatic flag was a false positive of the checker's context rule: §0.11.3 is in this pack) |
| Rule, assumption and decision labels cited in any document are defined (draft) or in the register (§5) | No failures |
| Test identifiers | All defined; the bare "E-8", "T-5" and "E-10" that remain are historical mentions |
| Stale wording ("step in the window" as a condition, "Lag is the M-th smallest", "lags by at most", "both inequalities", the floor-rise bound without its label) | Only quoted or historical mentions remain |
| Status "DRAFT — NOT APPROVED" in all three headers | Present |
| Files changed | The three documents only; `JPSF.md`, `src/`, `app/`, `test/`, `adapters/`, `data/` and `PHASE2-PLAN.md` unchanged (`git diff`) |

Not done: an independent review of any proof; any test of the specification (none exists); a proof or a numerical
check of the delay-floor-rise bound.

---

## 10. What this revision does not do

- It does not change `JPSF.md`, `src/`, `adapters/`, `app/`, `test/` or any existing data format.
- It does not begin 2A's implementation step, 2B or any later milestone.
- It does not choose a provider or set any parameter.
- It does not draft the Live Transport document (D15).
- (3.2) It does not change any decision other than D3's text, and no rule outside §1.4 of the draft.
