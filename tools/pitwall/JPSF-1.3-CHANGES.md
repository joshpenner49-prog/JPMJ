# JPSF 1.3 draft: changes from revision 1 to revision 2

Every substantive revision, with the review item it answers. Section and rule numbers refer to revision 2 of
`JPSF-1.3-DRAFT.md`. Documentation only: nothing implemented, no existing file other than these three drafts
changed.

## Responses to JP's decisions

| # | Item | Change |
|---|---|---|
| C1 | **D3** estimator | Rewrote §1.4. Requirements split into **guaranteed** (E1 causal, E2 monotone, E3 rate, E5 recorded) and **conditional** (E6 not optimistic, now explicitly dependent on A3, A9, A10). Added E7 window reset on reconnection, E8 stall on an empty window, E9 plausibility guard, E10 establishment. |
| C2 | **D3** / revision 2: mathematics | New §1.4.3: error bound of the raw estimate (`raw − π ≤ ρ(s − s_j) − (1 − ρ)d_j`), non-optimism condition `d_floor ≥ ρ_max·W/(1 − ρ_max)`, lag, and a proof that the clamp preserves but does not create non-optimism and cannot undo an optimistic value. Case table: jitter, delay floor rising and falling, drift, provider clock steps both ways, a wrong stamp, outage, silence. New §1.4.4 worked numeric example showing a stall and a jump. New §1.4.5: what is and is not measurable (absolute lag is not, LM1). |
| C3 | **D7** persistence of `a` | New §3 "The canonical log": record types, contiguous offsets, non-decreasing `a` (L1–L2); every accepted revision is exactly one `event` record whose `a` is its acceptance time (L3); `kt = E(a)` over lower-offset records, offsets break ties (L4); finalisation after `close` (L5); pending ordering (L6); on-disk `log.jsonl` (§3.3); a six-step independent audit (§3.4). Clock observations and upstream transitions moved from `capture.json` into the log so their order relative to acceptances is unambiguous; `capture.json` now holds configuration and re-derivable summaries (§6.2). Confirmation requested in D7. |
| C4 | **D8** / revision 3: out-of-order entries | New §5.6: pending set at the authority (G19), release with `a` and `kt` at the release moment (G25), expiry after `P_max` and bounds (G30, D22), retroactive entry changes never remove facts (G31), batch whole-file resolution (G32), viewers resynchronise (G33), finalisation may recover expired revisions (G34). Pending and expiry are log records. Example §9.7. |
| C5 | **D12** | QC4 and QC5 now have no threshold; reported in 2H for JP to set. |
| C6 | **D17** | First-arrival-wins removed. New selection over maximal admitted revisions (§2.2): conflicts are withheld (V12), judged at K (V13), sampled kinds become unknown (V14), resolved only by a superseding revision (V15). Selection is now a function of the admitted set alone, so order independence (V6, R8, test T-5) holds with no exception. The change from 1.2 behaviour is declared, with V-5 to confirm no held session is affected. Example §9.10. |
| C7 | **D20** | New §8.2: must-understand manifest field `requires` (B3), reader refusal rule (B4), storage that current code cannot open (B5: `log.jsonl` or `events.req.jsonl`, `PACK_VERSION` 2), and a table of what today's 1.2 code actually does with such sessions, read from the source (B6): the app's loader refuses version-2 packages; the tools fail without `events.jsonl`; the store rejects log records. The one path left open (purpose-written code unwrapping a live log into a 1.2 store) is documented as LM4, with a major version as D20's alternative. |

## Additional required revisions

| # | Item | Change |
|---|---|---|
| C8 | Revision 1: substitution | `entry` gained `withdraw`; `replaces` is now active (it withdraws the replaced car at the same `t`, G28); explicit entry state (G16); row rule: active cars or cars with facts, so entry changes never hide facts (G17); one driver per car number (G29, A8). New decision D23. Example §9.6 rewritten. |
| C9 | Revision 5: D, H and latency | New §1.7: information time τ (K16) so lateness is measured from when content became revealable; K17 says D is chosen from a measured distribution and **guarantees nothing**; K18 approximate decomposition into delivery lateness and hold; K19 relationship of D and H as a guideline. `presentation_delay_basis` and on-time summaries added to `capture.json`. Revision 1's wording "accepted samples are normally on time" removed. LM2. |
| C10 | Revision 4: grading boundaries | Q4 decide only after the hold; Q6 holes (hold until backfill outcome, then decide as batch would); Q7 unchecked laps at batch parity; Q8 out-of-order samples and late same-`t` duplicates; Q9 timing revisions. QC1 rescoped to *timely* evidence (revision 1 claimed zero FA for classes whose evidence can arrive late, which no causal grader can promise); QC2 attribution covers delayed evidence; QC9 added. Review pack §4.6 lists eleven boundary scenarios CG-1 to CG-11 and perturbed held-session replays. |
| C11 | Revision 6: examples | All timelines re-derived under the final rules; log records added where `a` matters (§9.1, §9.3, §9.7). Errors found in revision 1 and corrected: (a) K6 gave pre-edge revisions the first observation's `kt`, contradicting `kt = E(a)`: they are now pending until the edge exists; (b) λ was `kt − t`, which for a lap update measured from the lap start (30 s) instead of from the sector (0.4 s): now `kt − τ`; (c) K11 said the as-known equality was exact "except where E is flat, when nothing is received", but E is also flat during clamps and stalls while revisions arrive: R1 now compares with the last live state at each displayed cursor value; (d) E3 said E always advances at the server rate, false under the clamp; (e) E6 claimed non-optimism without stating its conditions; (f) the outage example's connection start (t₀ − 10 s) contradicted the pre-session substitution example: the connection now starts at t₀ − 3 600 s; (g) the held-sample example now states its acceptance time. |

## Other consequential changes

| # | Change |
|---|---|
| C12 | K15 / D24: server time from a monotonic clock anchored to UTC, so `a` is non-decreasing by construction and the estimator cannot be disturbed by system-clock steps. |
| C13 | V11 counters extended (`conflicted`, `pending_released`, `pending_expired`). |
| C14 | R6 restated for conflicts; R8 (order independence) added as a reading criterion. |
| C15 | Sections renumbered (revision 1's §6 grading → §7, §7 compatibility → §8, §8 timelines → §9, §9 → §10, §10 → §11). Field index and rule index updated (§11). |
| C16 | New limitations section §10.3 (LM1–LM7); assumptions A9, A10 added. |
| C17 | Review pack: decision register with status (approved, revised, new: D21–D24); traceability to JP's review items; rule-to-test map; new tests for the audit, the estimator's guaranteed and conditional properties, pending, entries, conflicts and fail-closed behaviour of the existing code. |
