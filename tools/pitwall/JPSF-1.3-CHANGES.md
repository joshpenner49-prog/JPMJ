# JPSF 1.3 draft: change log

> **Status: DRAFT — NOT APPROVED.** Documentation only. Nothing has been implemented, and no file other than
> `JPSF-1.3-DRAFT.md`, `JPSF-1.3-REVIEW.md` and this log has been changed. `JPSF.md` (1.2) is untouched.

## Revision 2 to revision 3

Every substantive change, with the review finding it answers. Rule numbers refer to revision 3 of the draft; the
reasoning and evidence for each are in the review pack, §1 and §2.

### Findings R3-01 to R3-08

| # | Finding | Change |
|---|---|---|
| C18 | R3-01 order independence | V6 is now **deterministic selection** from a fixed admitted set (guaranteed). New **V17**: live histories depend on arrival, by design. New **V18**: the final outcome per fact is the same for equivalent revisions (equal in content and `rev`, and in the `rx` order of same-`rev` pairs), with exactly two declared exceptions (rule 2; pending expiry). R8 is split into R8a–c. §9.10 is rewritten with a conflict received in opposite orders (the histories differ at cursors +497 400 to +497 550 and agree after) and a rule-2 case whose final outcome differs. New decision D25 (keep rule 2; live adapters derive `rev` from provider sequence information). |
| C19 | R3-01, found while checking | **V3** no longer rejects a mislabelled update at acceptance. Revision 2's check was order-dependent: the same revisions could be kept in one order and rejected in the other. V3 now reclassifies and counts over the admitted set. New decision D26. |
| C20 | R3-02 guard loopholes | **E9 withdrawn.** Both loopholes were reproduced: a ratchet of stamps each J further ahead produced unbounded optimism, and a stamp after an empty window was admitted unchecked. Replaced by **E11**, the M-th order statistic of apparent offsets (stateless). E7 (reset, now also at every epoch), E8 (stall with fewer than M) and E10 (establishment at M observations) are revised accordingly, and §1.4.4 has a new worked example with a faulty stamp. D21 is replaced. |
| C21 | R3-03 mathematics | §1.4.3 re-derived. **Theorem 1:** `raw − π` is the M-th largest of `X_i − d_i − ε_i`, with general bound `< X₍M₎ + ρ_max·W`. **Corollary 1:** non-optimism under A3, A9 and A10. **Theorem 2:** the clamp, with catch-up time. **Theorem 3:** a backward step gives optimism ≤ Δ, ending within `W + (2Δ + ρ_max·W)/(1 − ρ_max)`; revision 2's "W + Δ" was wrong. **Theorem 4:** lag is the M-th smallest delay. Assumption changes: the rate is bounded rather than constant (A3); **A10 corrected** to `d_floor ≥ ρ_max·W/(1 − ρ_max)`, which was checked to be tight; A9 redefined as at most M − 1 faulty observations per window. E6 is now explicitly conditional on the absence of backward steps. The cases table is rebuilt, with the coordinated-stamp limit as LM9. |
| C22 | R3-04 clock mapping | New **§1.10**. S is defined in epochs, `S = s₀ + (m − m₀)`, with a persisted anchor pair (K15). A new epoch begins at log open, at every process start, after a reboot, on a clock change, on a detected discontinuity and on a regression (K20). `s₀ = max(U, a_prev)`, recorded (K21). No S arithmetic across epochs (K22). `rx` uses the authority's epoch clock, and events with `rx > a` or `rx < s₀` are rejected (K23). Periodic `server_clock` records with tolerance Z; UTC is informative (K24). New record types `epoch` and `server_clock`, with the anchor in `open`; L7 and L8 cover epochs and truncated tails. D24 is revised. The guarantees table separates guaranteed from conditional properties. |
| C23 | R3-05 pending | New **G35** (order by pending offset, which breaks ties), **G36** (expiry wins at the deadline), **G37** (count bounds; refuse on arrival, never evict), **G38** (causes `epoch_end`, `close`, `duplicate`) and **G39** (retained fields and a signature digest, no content). The `pending` record gains `kind`, `driver`, `t`, `reasons` and `sig`; new record `pending_refused`; an outcome table. G25 now releases in a deterministic loop (cascades included); G25 and G34 are preserved in substance. D22 is revised. |
| C24 | R3-06 information time | **K16** redefined: τ is the earliest cursor at which the fact's display differs before and after the revision. This covers corrections that change `t` (`τ = min(t_old, t_new)` for a fact displayed from its `t`), conflicts and retractions. Revisions with no visible effect have no τ. Display stays defined by the gates; the lateness text is rewritten accordingly. New example **§9.12** (a lap start corrected from +60 000 to +59 800: τ = +59 800, λ = 100 600). |
| C25 | R3-07 backfill | New **P5** (recovered and unrecovered intervals for each outcome; the new state `timed_out` after `B_max`; recovered-empty as evidence of absence). **Q6** rewritten: complete evidence gets the batch rules, incomplete evidence is never accepted (`evidence_unrecovered`). **Q7 narrowed** to checks batch never makes for a lap's class; revision 2's "after a reconnection without backfill" exemption was a defect and is removed. New **Q10** (late data after a timeout) and **Q11** (session end). An outcome table; **M9**; **QC9** revised; the `backfill` record gains `request` and `covered`. New decision D27. §9.3 now shows the held sample accepted after the `completed` record. |
| C26 | R3-08 zero denominator | New **MZ**: an empty denominator is `null` with `status: "no_denominator"`; the numerator side is still reported; aggregates are pooled; consumers must not substitute numbers. M1 refers to it. |

### Consistency changes

| # | Change |
|---|---|
| C27 | §9 common model: heartbeats each second, W = 60 000, M = 2. §9.3 is re-derived: re-establishment now needs a second observation after reconnection. E's live-view table and the R1 cursors are updated (+3 043 000). |
| C28 | §9.7: the `pending` record is shown in full; the deadline, and expiry winning at the deadline, are illustrated. |
| C29 | §1.2 and §1.3: the monotonic reading `m` and epochs are added; S comparisons are allowed within one epoch only. K13 freshness works within the epoch. |
| C30 | §6.2 capture record: `server_clock`, `edge.order`, `backfill.timeout_ms`, `summary.epochs`, `summary.edge` and `summary.pending`. Revision 2's guard fields are removed. |
| C31 | V11 counters: `mislabelled_update`, `no_visible_effect`, and pending outcomes by cause. |
| C32 | §10: AM10 is updated, AM12–AM18 are added; A2, A3, A9 and A10 are rewritten; A11 (single writer) and A12 (`rx` at receipt) are added; LM5 is widened; LM8–LM13 are added. §11: the field index and rule index are rebuilt (K1–K24, E1–E11, V1–V18, L1–L8, G1–G39, P1–P5, Q1–Q11, M1–M9, MZ). |
| C33 | A duplicate rule label (K15 in §1.1 and in §1.10) is removed; §1.1 now points to §1.10. |
| C34 | Review pack rewritten: disposition of each finding; reasoning and numerical evidence (§2); traceability including the findings; decision register (D3 and D22 revised, D21 replaced, D24 revised, D25–D27 new; D7, D17, D20 and D23 approved; D8 approved in principle); the validation strategy is rebuilt so that tests of conditional properties check stated bounds and declared dependencies are tested as documented (E-1 to E-10, C-1 to C-6, A-1, A-2, T-5a–d, T-10 to T-18, CG-1 to CG-14, the MZ test); checks performed and their limits (§9). |

---

## Revision 1 to revision 2 (history)

> Kept as it was written. Statements **superseded in revision 3**: C1's "E9 plausibility guard" (withdrawn,
> C20); C2's "constant rate", its A10 wording and its step bound (corrected, C21); C6's "order independence …
> holds with no exception" (replaced by V6, V17 and V18, C18); C10's Q7 "unchecked laps at batch parity" for
> reconnections (removed, C25); C12's single anchor (replaced by epochs, C22); C14's single R8 (split, C18).

Every substantive revision, with the review item it answers. Section and rule numbers refer to revision 2.

### Responses to JP's decisions

| # | Item | Change |
|---|---|---|
| C1 | **D3** estimator | Rewrote §1.4. Requirements split into **guaranteed** (E1 causal, E2 monotone, E3 rate, E5 recorded) and **conditional** (E6 not optimistic, now explicitly dependent on A3, A9, A10). Added E7 window reset on reconnection, E8 stall on an empty window, E9 plausibility guard, E10 establishment. |
| C2 | **D3** / revision 2: mathematics | New §1.4.3: error bound of the raw estimate (`raw − π ≤ ρ(s − s_j) − (1 − ρ)d_j`), non-optimism condition `d_floor ≥ ρ_max·W/(1 − ρ_max)`, lag, and a proof that the clamp preserves but does not create non-optimism and cannot undo an optimistic value. Case table: jitter, delay floor rising and falling, drift, provider clock steps both ways, a wrong stamp, outage, silence. New §1.4.4 worked numeric example showing a stall and a jump. New §1.4.5: what is and is not measurable (absolute lag is not, LM1). |
| C3 | **D7** persistence of `a` | New §3 "The canonical log": record types, contiguous offsets, non-decreasing `a` (L1–L2); every accepted revision is exactly one `event` record whose `a` is its acceptance time (L3); `kt = E(a)` over lower-offset records, offsets break ties (L4); finalisation after `close` (L5); pending ordering (L6); on-disk `log.jsonl` (§3.3); a six-step independent audit (§3.4). Clock observations and upstream transitions moved from `capture.json` into the log so their order relative to acceptances is unambiguous; `capture.json` now holds configuration and re-derivable summaries (§6.2). Confirmation requested in D7. |
| C4 | **D8** / revision 3: out-of-order entries | New §5.6: pending set at the authority (G19), release with `a` and `kt` at the release moment (G25), expiry after `P_max` and bounds (G30, D22), retroactive entry changes never remove facts (G31), batch whole-file resolution (G32), viewers resynchronise (G33), finalisation may recover expired revisions (G34). Pending and expiry are log records. Example §9.7. |
| C5 | **D12** | QC4 and QC5 now have no threshold; reported in 2H for JP to set. |
| C6 | **D17** | First-arrival-wins removed. New selection over maximal admitted revisions (§2.2): conflicts are withheld (V12), judged at K (V13), sampled kinds become unknown (V14), resolved only by a superseding revision (V15). Selection is now a function of the admitted set alone, so order independence (V6, R8, test T-5) holds with no exception. The change from 1.2 behaviour is declared, with V-5 to confirm no held session is affected. Example §9.10. |
| C7 | **D20** | New §8.2: must-understand manifest field `requires` (B3), reader refusal rule (B4), storage that current code cannot open (B5: `log.jsonl` or `events.req.jsonl`, `PACK_VERSION` 2), and a table of what today's 1.2 code actually does with such sessions, read from the source (B6): the app's loader refuses version-2 packages; the tools fail without `events.jsonl`; the store rejects log records. The one path left open (purpose-written code unwrapping a live log into a 1.2 store) is documented as LM4, with a major version as D20's alternative. |

### Additional required revisions

| # | Item | Change |
|---|---|---|
| C8 | Revision 1: substitution | `entry` gained `withdraw`; `replaces` is now active (it withdraws the replaced car at the same `t`, G28); explicit entry state (G16); row rule: active cars or cars with facts, so entry changes never hide facts (G17); one driver per car number (G29, A8). New decision D23. Example §9.6 rewritten. |
| C9 | Revision 5: D, H and latency | New §1.7: information time τ (K16) so lateness is measured from when content became revealable; K17 says D is chosen from a measured distribution and **guarantees nothing**; K18 approximate decomposition into delivery lateness and hold; K19 relationship of D and H as a guideline. `presentation_delay_basis` and on-time summaries added to `capture.json`. Revision 1's wording "accepted samples are normally on time" removed. LM2. |
| C10 | Revision 4: grading boundaries | Q4 decide only after the hold; Q6 holes (hold until backfill outcome, then decide as batch would); Q7 unchecked laps at batch parity; Q8 out-of-order samples and late same-`t` duplicates; Q9 timing revisions. QC1 rescoped to *timely* evidence (revision 1 claimed zero FA for classes whose evidence can arrive late, which no causal grader can promise); QC2 attribution covers delayed evidence; QC9 added. Review pack §4.6 lists eleven boundary scenarios CG-1 to CG-11 and perturbed held-session replays. |
| C11 | Revision 6: examples | All timelines re-derived under the final rules; log records added where `a` matters (§9.1, §9.3, §9.7). Errors found in revision 1 and corrected: (a) K6 gave pre-edge revisions the first observation's `kt`, contradicting `kt = E(a)`: they are now pending until the edge exists; (b) λ was `kt − t`, which for a lap update measured from the lap start (30 s) instead of from the sector (0.4 s): now `kt − τ`; (c) K11 said the as-known equality was exact "except where E is flat, when nothing is received", but E is also flat during clamps and stalls while revisions arrive: R1 now compares with the last live state at each displayed cursor value; (d) E3 said E always advances at the server rate, false under the clamp; (e) E6 claimed non-optimism without stating its conditions; (f) the outage example's connection start (t₀ − 10 s) contradicted the pre-session substitution example: the connection now starts at t₀ − 3 600 s; (g) the held-sample example now states its acceptance time. |

### Other consequential changes

| # | Change |
|---|---|
| C12 | K15 / D24: server time from a monotonic clock anchored to UTC, so `a` is non-decreasing by construction and the estimator cannot be disturbed by system-clock steps. |
| C13 | V11 counters extended (`conflicted`, `pending_released`, `pending_expired`). |
| C14 | R6 restated for conflicts; R8 (order independence) added as a reading criterion. |
| C15 | Sections renumbered (revision 1's §6 grading → §7, §7 compatibility → §8, §8 timelines → §9, §9 → §10, §10 → §11). Field index and rule index updated (§11). |
| C16 | New limitations section §10.3 (LM1–LM7); assumptions A9, A10 added. |
| C17 | Review pack: decision register with status (approved, revised, new: D21–D24); traceability to JP's review items; rule-to-test map; new tests for the audit, the estimator's guaranteed and conditional properties, pending, entries, conflicts and fail-closed behaviour of the existing code. |
