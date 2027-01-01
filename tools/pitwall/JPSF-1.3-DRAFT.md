# JP Session Format (JPSF) 1.3: DRAFT specification for review, revision 3.2

> **Status: DRAFT — NOT APPROVED. Revision 3.2. Not in force.**
> `JPSF.md` (version 1.2) remains the only specification in force. Nothing in this document is
> implemented: no source, adapter, application code, data format, validator or test has been changed.
> Phase 2A's implementation step and Phase 2B have not begun, and begin only after JP approves this text.
>
> Companion documents: `JPSF-1.3-REVIEW.md` (disposition of review findings, technical reasoning,
> traceability, effect on the engine, decision register, validation strategy) and `JPSF-1.3-CHANGES.md`
> (what changed in each revision, and why). This document is the specification only; it contains no
> implementation plan.

All examples are invented: no real session, driver, time or message. Times in examples are offsets from an
invented origin **t₀ = 1 900 000 000 000 ms**; JSON examples give the full integers.

---

## 0. How to read this draft

### 0.1 Conventions

- **MUST**, **MUST NOT**, **SHOULD** and **MAY** are requirements on the adapter, the session authority or the
  store, as each rule names.
- "**1.2**" means `JPSF.md` as it stands. "As 1.2" changes nothing.
- Rules are numbered (`K3`, `E4`, `L7`…) so that the review and, later, tests can cite them. Revision 1's
  numbers are kept where the rule survives; new rules take new numbers.
- **[Dn]** marks text that depends on an entry in the decision register (`JPSF-1.3-REVIEW.md` §3). Where JP
  has approved the entry, the text is the approved option; where the entry is revised or new, the text is the
  recommended option and awaits approval.
- Every property is labelled either **guaranteed** (it holds by construction, whatever the provider does) or
  **conditional** (it holds only under named assumptions, §10.2).

### 0.2 Roles

| Role | What it is | Exists today? |
|---|---|---|
| **Provider** | The source of facts (not chosen; no live provider is connected). | Historical only |
| **Adapter** | Translates provider data to JPSF. *Batch* adapters read finished sessions; *live* adapters stream. | Batch (Python) only |
| **Session authority** | The one server-side `SessionStore` for a live session. It accepts revisions, holds pending ones, assigns acceptance and knowledge time, and writes the canonical log. It is "the engine" in the definition of knowledge time. | No |
| **Store** | `SessionStore`: the same code in the authority and in each viewer. | Yes |
| **Viewer** | A browser showing snapshots. Never authoritative. | Yes (replay) |

### 0.3 Scope

In scope: the data model for knowledge time, clock mapping, the two readings, revisions and conflicts, the
canonical log and its audit, growing facts, the entry list, provenance and coverage, causal position grading
criteria, backward compatibility and version safety.

Not in scope: the **JPSF Live Transport** protocol (a separate document, [D15], approved); interface design
(Phase 2F); any provider, connector, hosting or deployment; performance (Phase 2C).

---

## 1. Time model

### 1.1 Clock domains

JPSF 1.3 recognises exactly three clocks. Values from different domains are never compared or subtracted
directly (rule **K1**).

| Domain | Symbol | Whose clock | Stamped with it |
|---|---|---|---|
| **Provider time** | P | The provider's reference timing clock. | `t`, every `*_t` data field, `kt`, `τ`, the cursor `T`, the cutoff `K`, the edge `E(s)` |
| **Server time** | S | The session authority's clock (K15). | `rx`, acceptance time `a`, every canonical-log record |
| **Browser time** | B | Each viewer's own clock. | Nothing. It is used only to estimate S, through the transport. |

Both P and S count milliseconds since 1970-01-01 UTC, so their values *look* comparable. They are not: the
difference `rx − t` mixes delivery delay with an unknown, changing offset between two clocks. 1.3 bridges
the two domains only through the live edge E (§1.4).

- **K2 One provider reference clock.** Every `t` in a session is on one clock, P. If a provider stream's
  timestamps come from a different clock (the batch adapter already meets one: a position clock that drifts
  from the timing clock), the adapter MUST NOT re-time them; it MUST grade them against the reference clock
  and reject what does not agree within its documented tolerance (as 1.2 §8.4).
- **Server time** (K15, K20–K24, §1.10). S is read from a monotonic clock through a persisted anchor pair, in **epochs**
  (§1.10). Within an epoch S never steps, provided the host's monotonic clock keeps its contract (checked
  periodically, K24); across epochs only that record times never decrease is guaranteed (L1). Nothing in
  JPSF's correctness depends on S agreeing with UTC (K24).

### 1.2 Quantities

| Symbol | Domain | Name | Definition |
|---|---|---|---|
| `t` | P | **Event time** | When the fact happened, by the provider's clock (as 1.2). |
| `τ` | P | **Information time** | The moment from which the new content of a revision can first be revealed (K16). For most revisions `τ = t`. |
| `rx` | S | **Receipt time** | When the connector received the provider message that carried this revision. `null` in batch captures. |
| `a` | S | **Acceptance time** | When the authority appended this revision to the canonical log (§3). `a ≥ rx`. |
| `E(s)` | S → P | **Live edge** | The authority's estimate, at server time s, of the provider's current time (§1.4). |
| `kt` | P | **Knowledge time** | `kt = E(a)` (§1.5). |
| `D` | duration | **Presentation delay** | The fixed distance between the live edge and the live cursor (§1.6). |
| `C(s)` | S → P | **Live cursor** | `C(s) = E(s) − D`. |
| `T` | P | **Cursor** | The moment a snapshot describes (as 1.2). |
| `K` | P | **Knowledge cutoff** | The latest knowledge time a snapshot may use (§1.6). |
| `λ` | duration | **Lateness** | `λ = kt − τ` (§1.7). |
| `π(s)` | S → P | **True provider time** | The provider clock's actual reading at server instant s. Unobservable; used only in the analysis of §1.4. |
| `m` | host | **Monotonic reading** | A reading of the authority host's monotonic clock, in whole ms. Persisted only in `open`, `epoch` and `server_clock` records (§1.10). |
| epoch | — | **Server-clock epoch** | A stretch of the log in which S is one clock (§1.10). |

### 1.3 Permitted comparisons (K1)

| Comparison | Allowed? | Used for |
|---|---|---|
| `t`, `τ` with `T` | Yes (P, P) | Reveal rules (as 1.2). |
| `kt` with `K` | Yes (P, P) | Knowledge admission (§1.5). |
| `kt` with `τ` | Yes (P, P) | Lateness λ (measurement only). |
| `rx`, `a` with server now, or with each other | Yes (S, S), **within one epoch only** (K22) | Freshness (§1.9), pending deadlines, hold durations. |
| `rx` or `a` with `t`, `T` or `kt` | **No** | Only through E. |
| Browser clock with anything | **No** | A viewer estimates S through the transport. |

### 1.4 The live edge E(s) [D3, revised; D21 replaced]

E is the only bridge between S and P. It exists only for live captures.

#### 1.4.1 Observations and notation

An **observation** is a `clock` record (§3.2): a provider message stating a provider time p_i, appended on
receipt, without any hold, at server time s_i (the record's `a`). The source is declared in the capture record
(§6.2):

- **Heartbeat** (preferred): p_i is the provider's clock reading when it sent the message.
- **Event time** (fallback): p_i is the `t` of an event on a declared high-rate stream stamped on the reference
  clock P (K2). An event is sent after it happens, so its stamp is never ahead of the provider's clock at sending.

Notation for the analysis only (these quantities are not observable): σ_i is the instant the provider sent
observation i, written on S (where σ_i precedes the epoch's start, on S extended backwards from the epoch's anchor at
the monotonic clock's rate; this extended scale is notation only and is never recorded); `d_i = s_i − σ_i ≥ 0` is its delivery
delay, including any connector hop and processing before the record is appended; π(s) is the provider clock's
reading at instant s; `θ(s) = s − π(s)` is the true offset; `X_i = p_i − π(σ_i)` is the observation's **lead**
(0 for a truthful heartbeat, ≤ 0 for an event time, > 0 for a stamp ahead of the provider's clock). The
observable **apparent offset** is

```
o_i = s_i − p_i = d_i + θ(σ_i) − X_i
```

Delay, offset and lead cannot be separated from the feed alone.

#### 1.4.2 The estimator: windowed order statistic, clamped

Parameters (recorded in the capture record; chosen from measurement, not here): window **W > 0**, order
**M ≥ 1**. Within one epoch (§1.10):

```
Obs(s)  = { observations i :  s − W < s_i ≤ s,
            with an offset above that of the latest `open`, `epoch` or `connected` record }
raw(s)  = s − o₍M₎(s)     where o₍M₎(s) is the M-th smallest o_i in Obs(s), counted as a multiset;
                          defined only while the upstream is connected and |Obs(s)| ≥ M
E(s)    = sup { raw(u) : u ≤ s, raw(u) defined }        (over the whole log, all epochs)
```

Precisely: the window is half-open, so an observation received at s_i leaves it **at** `s_i + W` (it is in
Obs(s) for `s_i ≤ s < s_i + W`). Observations with equal `a` or equal offsets each count. For the `kt` of the
record with offset k (L4), Obs and E are computed from the records with offsets below k only, evaluated at
`s = a_k`: a `clock` record with the same `a` as an event but a higher offset does not count for it. "Connected"
and "reset" are likewise decided by offset order (E7).

- **E11 Order statistic** [D21, replaced]. raw uses the M-th smallest apparent offset in the window, not the
  smallest. M = 1 is revision 2's plain minimum. There is no suspect state, no confirmation and no memory of
  individual observations: each observation counts while, and only while, it is in the window.
- **E2 Clamp.** E is the running maximum of raw, so it never decreases.
- **E4 Freeze.** While the upstream is down, raw is undefined and E holds.
- **E7 Reset.** On every reconnection, and at the start of every epoch, the window starts empty: earlier
  observations are never used again.
- **E8 Stall.** While connected with fewer than M observations in the window, raw is undefined and E holds.
- **E10 Establishment.** E is **established** at the first moment after the log opens at which raw is defined,
  that is, when the window first holds M observations. Before that E is undefined and revisions wait in the
  pending set (reason `no_edge`, §5.6). After a reconnection, a new epoch or a stall, E moves again only when the
  window again holds M observations, so with M ≥ 2 no single observation can move E on its own.
- **E9** (revision 2's plausibility guard) is **withdrawn**. It had two loopholes: a run of stamps each slightly
  further ahead ratcheted the reference it compared against, and a stamp arriving after the window emptied was
  admitted unchecked (review pack §2.2, reproduced there).

**E3 Shape (guaranteed).** Between records raw rises at rate 1. o₍M₎ can fall only when an observation
enters the window and can rise only when one leaves it (at s_i + W). So E rises at rate 1 while it equals raw,
jumps forward only when an observation is appended, and is held (rate 0) while raw is below it, undefined or
frozen. Because raw is piecewise linear, E at any moment is the largest of raw's values at the earlier record
times and immediately before the earlier expiry instants; all are computable from the log (§3.4).

**Requirements.**

- **E1 Causal** (guaranteed): E(s) depends only on records with `a ≤ s`; at a record with offset k, only on
  records with lower offsets (L4).
- **E2 Monotone** (guaranteed by construction).
- **E3 Shape** (guaranteed), above.
- **E5 Recorded** (guaranteed): every input to E is a log record, so E and every `kt` can be recomputed.
- **E6 Not optimistic** (**conditional**; §1.4.3): E(s) ≤ π(s) is guaranteed if A3 holds, there is no backward
  provider clock step at any time before s (in any epoch), and A9 holds at every earlier instant at which raw was
  defined (Theorem 4 d gives the exact condition). A backward step that lies outside the current window still
  counts: its effect can outlast every observation it touched (Theorem 4, counterexample). Monotonicity
  does not imply E6. With a backward step the guarantee is bounded optimism (Theorem 3), not non-optimism.
  [3.2: revision 3.1 did not say that the absence of steps must hold over the whole history.]

#### 1.4.3 Analysis

Assumptions (also listed in §10.2):

- **A3 Rate.** Between provider clock steps, π advances at a rate within `[1 − ρ_max, 1 + ρ_max]` of S,
  with 0 ≤ ρ_max < 1. The rate is relative, so it includes the error of the authority's own monotonic clock.
  Where σ_i precedes the epoch's start, S is extended backwards at the same rate (§1.4.1), and A3 is assumed on
  that extended scale.
- **A3b Steps.** The provider clock may step forwards or backwards. Steps are not excluded; their effect is
  bounded below. A step at instant s_b means π jumps there; a message sent at σ ≥ s_b is sent after the step.
- **A10 Delay threshold.** `d* = ρ_max · W / (1 − ρ_max)`. This is a number fixed by the parameters, not an
  assumption about the network; A9 uses it. (Revision 3 stated A10 as an assumption, "every non-faulty observation
  has d_i ≥ d_floor ≥ d*", while A9 defined "faulty" as violating A10, which was circular. The meaning is
  unchanged with `d_floor = d*`, the weakest value for which the results hold.)
- **A9 Faulty observations are fewer than M in every window.** An observation is **faulty** if its lead
  `X_i > 0` or its delay `d_i < d*`. For **every** s, the set Obs(s) (which excludes an observation received at
  exactly `s − W`, §1.4.2) contains at most M − 1 faulty observations. Observations with equal `a` or equal
  offsets count separately. This is the only assumption about wrong stamps and fast deliveries.

**Evidence status of this section.** The theorems below are proved here, by the author of this draft, step by
step; **nobody else has reviewed the proofs** (review pack §0). Separately, a deterministic reference evaluator
reproduced the worked example (§1.4.4), and randomised numerical runs found no violation of any bound; those runs
are corroboration only, not proof (review pack §2.1). Statements marked *approximate* below are not proved.
Revision 3.2 found that revision 3.1's Corollary 1 (its step condition) and Theorem 4 were wrong as stated, and
corrected them with counterexamples (review pack §0.11); that is a further reason the independent review is needed.

**Theorem 1 (error of raw).** Let raw(s) be defined. Then, exactly and with no assumption,

```
raw(s) − π(s) = θ(s) − o₍M₎(s) = the M-th largest, over i in Obs(s), of  ( X_i − d_i − ε_i )
    where  ε_i = θ(σ_i) − θ(s) = (π(s) − π(σ_i)) − (s − σ_i)
```

If the provider clock has no **backward** step in `(σ_i, s]` (forward steps are allowed), A3 gives
`π(s) − π(σ_i) ≥ (1 − ρ_max)(s − σ_i)`, so `−ε_i ≤ ρ_max·(s − σ_i)`. If there is no step at all in `(σ_i, s]`,
also `ε_i ≤ ρ_max·(s − σ_i)`.

*Derivation.* `raw − π = (s − o₍M₎) − (s − θ(s)) = θ(s) − o₍M₎`, and `θ(s) − o_i = X_i − d_i − ε_i` by the
definitions of §1.4.1. The M-th smallest `o_i` gives the M-th largest `θ(s) − o_i`, because subtracting from a
constant reverses order; ties do not matter, since an order statistic of a multiset is a value, whichever equal
element supplies it. Now take one observation i with no backward step in **`(σ_i, s]`**: the interval from its
send time to the evaluation time. It is longer than the receipt window: σ_i is `d_i` before the receipt instant
s_i, so it can lie before `s − W`, and before the epoch's start. Since `s − σ_i = (s − s_i) + d_i` with
`0 ≤ s − s_i < W` (the window is `(s − W, s]`):

```
(1)  X_i − d_i − ε_i  ≤  X_i − (1 − ρ_max)·d_i + ρ_max·(s − s_i)
(2)                   ≤  X_i + ρ_max·W − (1 − ρ_max)·d_i
(3)  raw(s) − π(s)    ≤  X₍M₎ + ρ_max·W        (X₍M₎: the M-th largest lead in Obs(s); needs (1) for every i in Obs(s))
```

Each inequality, with its equality cases [3.2: corrected]:

- **(1)** is A3's rate bound `−ε_i ≤ ρ_max·(s − σ_i)`, expanded. It is **an equality** whenever π advances at
  exactly `1 − ρ_max` over `(σ_i, s]` with no step, whatever ρ_max is. A forward step in `(σ_i, s]` makes it
  strict. It is not strict merely because ρ_max > 0.
- **(2)** uses `s − s_i < W`. It is **strict when ρ_max > 0**, for every observation, and an equality when
  ρ_max = 0.
- **(3)** follows from (2) by dropping `−(1 − ρ_max)·d_i ≤ 0` and taking the M-th largest of both sides: an order
  statistic is monotone, so if `a_i ≤ b_i` for every i, the M-th largest of the a_i is at most the M-th largest of
  the b_i. When ρ_max > 0 every term is strictly below its bound, and strictness survives the order statistic: the
  M observations with the largest terms all have bounds above the M-th largest term, so at least M bounds exceed it.
  So (3) is **strict when ρ_max > 0**. When ρ_max = 0 it can be an equality: truthful heartbeats with zero delay
  and π advancing at rate 1 give `raw − π = 0 = X₍M₎`.

So the chain as a whole is strict when ρ_max > 0, because of (2), and not because of (1). Revision 3 wrote every
inequality as strict; revision 3.1 said "both inequalities are strict when ρ_max > 0", which is wrong for (1).
Neither statement changes the bound.

**Corollary 1 (raw is not optimistic)** [3.2: condition corrected]. For an instant s at which raw is defined,
let `Δ_i(s)` be the total size of the backward provider clock steps in `(σ_i, s]` (0 if there are none), and call an
observation i of Obs(s) **exposed at s** if

```
X_i > 0    or    d_i < d* + Δ_i(s)/(1 − ρ_max)
```

**Condition C1(s):** at most M − 1 observations of Obs(s) are exposed at s. Under A3, if C1(s) holds, then
`raw(s) ≤ π(s)`, and `raw(s) < π(s)` when ρ_max > 0.

*Proof.* For any observation, A3 and A3b give `π(s) − π(σ_i) ≥ (1 − ρ_max)(s − σ_i) − Δ_i(s)`: each backward
step lowers the advance by its size, and forward steps only raise it. So, as in (1) and (2),
`X_i − d_i − ε_i ≤ X_i + Δ_i(s) + ρ_max·(s − s_i) − (1 − ρ_max)·d_i`. For an observation that is not exposed
(`X_i ≤ 0` and `(1 − ρ_max)·d_i ≥ ρ_max·W + Δ_i(s)`), the term is at most `ρ_max·(s − s_i) − ρ_max·W`, which is
`≤ 0`, and `< 0` when ρ_max > 0. By Theorem 1, `raw(s) − π(s)` is the M-th largest term. Among the M largest terms
at most M − 1 come from exposed observations, so at least one comes from an observation that is not exposed, and
the M-th largest term is at most that term. Hence `raw(s) − π(s) ≤ 0`, strictly when ρ_max > 0. ∎

*Which interval, and for which observations.* The step condition is per observation and runs over `(σ_i, s]`,
from that observation's send time to the evaluation time. It is **not** a condition on the receipt window, and it
need **not** hold for every observation: the proof never needs to know which observation supplies the M-th
largest term, only that at most M − 1 observations could have a positive one. So C1 is a count. Faulty
observations (A9) are exposed whatever the steps are; a non-faulty observation is exposed only if a backward step
in its own interval `(σ_i, s]` raises its threshold above its delay. An observation sent at or after a step
(σ_i ≥ s_b, A3b) is not affected by that step.

*Relation to A9.* With no backward step in `(σ_i, s]` for any observation of Obs(s), `Δ_i(s) = 0` and C1(s) is
exactly A9 at s. In general, each of the following implies C1(s):
- A9 at s, and no backward step in `(σ_i, s]` for each **non-faulty** observation of Obs(s) (faulty ones need
  nothing: they are already counted);
- A9 at s, and no backward step in `(σ_min, s]`, where σ_min is the earliest send time of an observation in
  Obs(s) (the simplest interval form: the window extended back by its longest delay);
- A9 at s with f faulty observations, and at most `M − 1 − f` non-faulty observations whose delay is below their
  step-adjusted threshold.

*Not sufficient: "no backward step in the window".* Revision 3.1 stated Corollary 1 "with no backward step in the
window". Read as the receipt window, that is false. Counterexample: ρ_max = 0 (so d* = 0), M = 1, W = 100. A
truthful heartbeat is sent at 0 with delay 150 and received at 150; the provider clock steps back by 300 at 50.
At s = 200 the window `(100, 200]` contains no step and A9 holds (no observation is faulty), yet
`raw(200) = 200 − 150 = 50` while `π(200) = −100`: raw is ahead by 150. The observation is exposed (Δ = 300 > its
delay of 150), so C1(200) fails, as it should. Nor is a backward step **inside** the window necessarily harmful:
observations sent after it are unaffected, and one sent before it with a long enough delay is not exposed.
(Reproduced by a scratch evaluator, review pack §0.11.)

*Weakest form.* Given only the terms, `raw(s) ≤ π(s)` holds **if and only if** fewer than M terms are positive
(the M-th largest term is positive exactly when M terms are); that is exact but not checkable. C1 is the weakest
condition stated in the quantities the assumptions speak about (leads, delays, step sizes), in this sense: the
per-observation threshold `d* + Δ_i(s)/(1 − ρ_max)` cannot be lowered. With π slow at exactly `1 − ρ_max`, a
truthful observation whose delay is below it has a positive term as `s − s_i → W`; M such observations received
together make raw ahead (the tightness argument below, with Δ added). At the threshold itself the term is
`ρ_max·((s − s_i) − W) ≤ 0`.

*The threshold d\*, derived and shown to be tight.* Sufficiency is Corollary 1. Tightness: take truthful
heartbeats (X = 0), a constant delay d, the provider slow at exactly `1 − ρ_max` with no step, and M observations
received together at instant r (bursts are allowed). For s just below r + W, these M observations are the oldest in
the window and each has the term `−d − ε = −d + ρ_max·(s − σ) = ρ_max·(s − r) − (1 − ρ_max)·d`; every younger
observation's term is smaller. So `raw(s) − π(s) → ρ_max·W − (1 − ρ_max)·d` as s → r + W, and `E − π` has the same
supremum (E ≥ raw, and Theorem 2). This is positive exactly when `d < d*`. Hence no threshold below d* works for
every observation pattern that A3 allows; for M = 1 no burst is needed. The same value was found numerically
(review pack §2.1); the numbers corroborate the derivation, they are not its basis. As an illustration only:
ρ_max = 100 ppm and W = 60 s give d* = 6.0006 ms.

*Without A9.* If more than M − 1 observations in one window are faulty only because their delay is below d*
(leads still ≤ 0), Theorem 1 gives optimism **at most ρ_max·W** (X₍M₎ ≤ 0). If M or more observations in one window
are ahead, raw can be ahead by up to their M-th largest lead plus ρ_max·W. Nothing in the feed distinguishes M
coordinated ahead stamps from a genuine forward step of the provider clock; this is limitation LM9.

**Theorem 2 (the clamp).** For every s,

```
E(s) − π(s) = sup over u ≤ s of [ raw(u) − π(u) − (π(s) − π(u)) ]
```

(the supremum is over instants u at which raw is defined; it need not be attained, because raw can fall at an
expiry instant, §1.4.4). If the provider clock has no backward step in `(u, s]`, then `π(s) − π(u) ≥ 0`, and,
within one epoch, `π(s) − π(u) ≥ (1 − ρ_max)(s − u)`. Hence:

1. Monotonicity is **guaranteed** by construction, whatever the provider does.
2. The clamp **preserves** non-optimism: with no backward step before s, `E(s) − π(s) ≤ sup over u ≤ s of
   (raw(u) − π(u))`, so if raw was never ahead, E is never ahead. This uses π's values at real instants only, so it
   holds across epochs.
3. The clamp **does not create** non-optimism and **cannot correct** an optimistic value. Let `u_L` be an instant
   after which raw is never ahead, with no backward step after `u_L`, and let `x = E(u_L) − π(u_L) > 0`. Then for
   s ≥ u_L in the same epoch, `E(s) − π(s) ≤ max(x − (1 − ρ_max)(s − u_L), 0)`: the optimism ends within
   `x/(1 − ρ_max)` of `u_L`. If an epoch boundary falls in between, the bound still holds on P but its duration
   cannot be stated in S (K22). E can only stall; it never moves back.
4. E ≥ raw wherever raw is defined: the clamp can only reduce lag.

**Theorem 3 (backward provider clock steps).** Let A3 and A9 hold (A9 with leads measured against π, as
defined), and let the provider clock step back by Δ_k > 0 at instants s_1 < s_2 < … . Write
`Σ(s) = Σ over k with s_k ≤ s of Δ_k`.

- (a) **Magnitude, any number of steps:** `E(s) ≤ π(s) + Σ(s)` at every s. *Proof.* Let π̃ be the continuation
  without the backward steps, `π̃(u) = π(u) + Σ(u)`; it has no backward step and satisfies A3. An observation's
  lead measured against π̃ is `X_i − Σ(σ_i) ≤ X_i`, so A9 measured against π̃ follows from A9 measured against π.
  Corollary 1 for π̃ gives raw ≤ π̃ wherever raw is defined; Theorem 2(2) for π̃ gives E ≤ π̃.
- (b) **Duration, one step Δ at s_b:** the optimism ends by `s_b + W + (2Δ + ρ_max·W)/(1 − ρ_max)`, if that time
  is in the epoch of s_b. *Proof.* For s ≥ s_b, a term of an observation sent before the step (σ_j < s_b) is, by
  Theorem 1 with `π(s) − π(σ_j) ≥ (1 − ρ_max)(s − σ_j) − Δ`, at most `X_j + Δ + ρ_max·W − (1 − ρ_max)·d_j`. For a
  non-faulty one it is positive only if `d_j < (Δ + ρ_max·W)/(1 − ρ_max)`; then
  `s_j = σ_j + d_j < s_b + (Δ + ρ_max·W)/(1 − ρ_max)`, and it leaves the window at `s_j + W` (it is excluded at
  exactly that instant). A non-faulty observation sent at or after s_b has no backward step in `(σ_j, s]`, so its
  term is ≤ 0 (Theorem 1). So from `s_L = s_b + W + (Δ + ρ_max·W)/(1 − ρ_max)` no non-faulty observation is exposed
  (a pre-step one still in the window has `d_j ≥ d* + Δ/(1 − ρ_max)`), C1 holds by A9, and raw ≤ π
  (Corollary 1). At s_L, `E − π ≤ Δ` by (a); Theorem 2(3) ends the optimism within
  `Δ/(1 − ρ_max)` more. The argument covers every observation pattern A9 allows: it classifies observations only
  by σ_j against s_b and by their delay, and uses the window boundary only as the expiry instant `s_j + W`.
- (c) **Separated steps act independently.** If `s_{k+1} ≥ s_k + B_k`, where
  `B_k = W + (2Δ_k + ρ_max·W)/(1 − ρ_max)`, for every k (all in one epoch), then after s_k, and until s_{k+1},
  `E ≤ π + Δ_k` (not Σ), and the optimism from step k ends by `s_k + B_k`. *Proof.* By induction on k; the case
  k = 1 is (a) and (b). Assume it for k − 1, and write `L = s_{k−1} + B_{k−1} − Δ_{k−1}/(1 − ρ_max)`, the instant
  from which raw ≤ π by the proof of (b) for step k − 1. For s ≥ s_k let π̃_k be π with step k removed
  (`π̃_k = π + Δ_k` from s_k); it has no backward step in `(L, s]`. Split u ≤ s in Theorem 2, for π̃_k:
  (i) u ≥ L. A non-faulty observation in Obs(u) sent after s_{k−1} has no backward step of π̃_k in `(σ_j, u]`,
  so its term is ≤ 0 (Theorem 1). One sent before s_{k−1} and still in the window at u ≥ s_k has
  `d_j > s_k − W − s_{k−1} ≥ (2Δ_{k−1} + ρ_max·W)/(1 − ρ_max)`; its term against π̃_k is at most
  `X_j + Δ_{k−1} + ρ_max·W − (1 − ρ_max)·d_j < X_j − Δ_{k−1} ≤ 0`. (One sent before an earlier step s_{k−i} has a
  delay longer by at least the intervening gaps, each at least that step's B, which covers the intervening steps
  in the same way.) For u in `[L, s_k)` the terms are ≤ 0 by the proof of (b). So `raw(u) ≤ π̃_k(u)`.
  (ii) u < L. `raw(u) ≤ E(L) ≤ π(L) + Δ_{k−1}` (E is monotone; the induction hypothesis at L), and
  `π̃_k(s) ≥ π(L) + (1 − ρ_max)(s − L) ≥ π(L) + Δ_{k−1}`, because `s − L ≥ s_k − L ≥ Δ_{k−1}/(1 − ρ_max)`. So
  `raw(u) ≤ π̃_k(s)`. Hence `E(s) ≤ π̃_k(s) = π(s) + Δ_k`. The duration then follows as in (b), with π̃_k in place
  of π̃: only observations sent in `[s_{k−1}, s_k)` can have positive terms after s_k.
- (d) **Steps closer together.** After the last step s_n of any sequence, the optimism ends by
  `s_n + W + (2Σ + ρ_max·W)/(1 − ρ_max)` with `Σ = Σ(s_n)`, if that time is in the same epoch. *Proof.* As (b),
  with `π(s) − π(σ_j) ≥ (1 − ρ_max)(s − σ_j) − Σ` for observations sent before s_n, and (a) for the magnitude at
  s_L. This bound uses the sum of **all** earlier steps, so it is weak when early steps are long past; (c) is the
  useful statement for separated steps. Closely spaced steps do accumulate: in the numerical runs, two steps of 100
  and 300 ms 100 ms apart gave an optimism of 399.5 ms (review pack §2.1).

A backward step is therefore the one case in which E is **expected** to be optimistic; the guarantee is bounded
optimism. No rule based on offsets can tell a backward step from a move to a slower route, because both raise the
offsets. A backward step also makes later event times `t` smaller than earlier ones; JPSF does not re-time them
(K2; LM11).

**Theorem 4 (lag)** [3.2: rewritten; revision 3.1's statement was wrong]. Write `lag_raw(s) = π(s) − raw(s)`
and `lag_E(s) = π(s) − E(s)`; a negative lag is optimism.

- (a) **Exact, no assumption.** `lag_raw(s)` is the M-th smallest, over Obs(s), of `d_i − X_i + ε_i` (Theorem 1
  negated).
- (b) **raw's lag and the delays.** Let d₍M₎(s) be the M-th smallest delay in Obs(s).
  *Lower bound:* if every observation of Obs(s) has `X_i ≤ 0` and no backward step in `(σ_i, s]`, then
  `lag_raw(s) ≥ (1 − ρ_max)·d₍M₎(s) − ρ_max·W`. *Upper bound:* if every observation of Obs(s) is a truthful
  heartbeat (`X_i = 0`) with no step of either sign in `(σ_i, s]`, then also
  `lag_raw(s) ≤ (1 + ρ_max)·d₍M₎(s) + ρ_max·W`. *Proof.* Under the stated conditions
  `−ρ_max·(s − σ_i) ≤ ε_i` (and `ε_i ≤ ρ_max·(s − σ_i)` with no step at all), `s − σ_i < W + d_i`, and `−X_i ≥ 0`;
  each bound is monotone in d_i, so the M-th smallest term lies between the bounds evaluated at d₍M₎(s). Both are
  strict when ρ_max > 0 (as (2) above) and attainable when ρ_max = 0. Event times (`X_i < 0`) add their staleness
  `−X_i` and void only the upper bound; a forward step in `(σ_i, s]` raises the lag and also voids only the upper
  bound. These are the "M-th smallest delay, within `ρ_max·(W + d₍M₎)`" of earlier revisions, with the step
  condition stated per observation over `(σ_i, s]` rather than "in the window".
- (c) **E against raw, always.** `E(s) ≥ raw(s)` wherever raw is defined, so `lag_E(s) ≤ lag_raw(s)`. This is an
  upper bound on E's lag only. It gives **no lower bound**: E can be far ahead of raw.
- (d) **E's lag, exactly.** From the definition of E as a supremum over the whole log,
  `lag_E(s) = inf over u ≤ s (raw defined) of [ lag_raw(u) + (π(s) − π(u)) ]`. Hence `lag_E(s) ≥ 0`, that is
  `E(s) ≤ π(s)`, **if and only if** `raw(u) ≤ π(s)` for every such u. A sufficient condition: no backward step in
  `(u, s]` and C1(u), for every earlier u at which raw was defined; in particular A3 with A9 at every instant and
  no backward step at any time before s. With backward steps, `lag_E(s) ≥ −Σ(s)` (Theorem 3 a), and Theorem 3
  (b)–(d) and Theorem 2(3) say when the optimism ends.
- (e) **No condition on the current window alone bounds E's lag from below**, because E keeps its historical
  supremum.

*Counterexample to revision 3.1's Theorem 4* (ρ_max = 0, so d* = 0; M = 1; W = 1 000). Truthful heartbeats are
sent every 10 with constant delay 50; π(u) = u, and the provider clock steps back by 500 at 10 000. The last
pre-step heartbeat (sent 9 990) is received at 10 040 and leaves the window at 11 040; until then raw follows it,
`raw = s − 50`, ahead of π by 450, and E reaches 10 990. At s = 11 100 every observation in the window was sent at
or after 10 060, so no observation in it has any step in `(σ_i, s]`: the current-window condition holds in the
strongest per-observation form. There `lag_raw = 50`, exactly the delay, as (b) says; but `E = 10 990` and
`π = 10 600`, so `lag_E = −390`: E is **ahead** by 390 ms. From u_L = 11 040 raw is never ahead, and
`x = E(u_L) − π(u_L) = 10 990 − 10 540 = 450`; the optimism ends when π reaches E, at s = 11 490, as Theorem 2(3)
says. E is then held until raw (`s − 550`) reaches it at s = 11 540, after which `lag_E = lag_raw = 50`.
Revision 3.1's "with no step at all in the window, … E lags by at most raw's lag" is true only as the one-sided inequality (c);
its condition was wrong for raw's lag, and it was used as though E's lag were about the M-th smallest delay, which
this example refutes. A new epoch does not help: E is not reset at an epoch (§1.4.2), so the same values result
if the window is emptied at 11 060. (Reproduced by a scratch evaluator, review pack §0.11.)

*Epochs.* (a)–(c) concern one instant and one window, so they are within one epoch. (d) runs over the whole log:
π is read at real instants, so the identity and the sign condition hold across epochs, and historical optimism
carries into a new epoch. Only the S-duration of a catch-up is limited to one epoch (Theorem 2(3), K22).

**Cases.** Except in the rows on backward steps, the rows assume no backward provider clock step at any time
before s, in any epoch (not merely none in the window; Corollary 1, Theorem 4 d). "Lag" means E's lag unless
stated.

| Case | Effect on E | Bound | Status |
|---|---|---|---|
| Jitter, delays at or above d* | raw's lag is the M-th smallest delay in the window, within `ρ_max·(W + d₍M₎)` (Theorem 4 b); E's lag is between 0 and raw's lag (Theorem 4 c, d). | — | Proved, conditional (A3, A9) |
| Delay floor falls | E jumps forward once M faster observations are in the window. | Never ahead (Corollary 1), so the jump ≤ the lag before it | Proved, conditional (A3, A9) |
| Delay floor rises by δ | When fewer than M fast observations remain, raw falls by about δ; E stalls. | About δ + ρ_max·W | Shape guaranteed (E3). The bound is **approximate and not proved**: "floor" is not defined precisely enough to prove it, and no numerical check of it has been run. |
| Drift within ρ_max | Tracked by the window. | Never ahead (Corollary 1) | Proved, conditional (A3, A9) |
| Forward provider step Δ | E lags an extra Δ until M post-step observations are in the window, then jumps. | Never ahead: Theorem 1 allows forward steps | Proved, conditional (A3, A9) |
| One backward provider step Δ | E ahead by up to Δ, then stalls until π catches up. | ≤ Δ; ends within `W + (2Δ + ρ_max·W)/(1 − ρ_max)` | Proved, conditional (Theorem 3 a, b) |
| Several backward steps | Optimism up to the sum of the steps so far; separated steps act independently. | Theorem 3 (a), (c), (d) | Proved, conditional; (c) and (d) also checked numerically |
| Up to M − 1 faulty observations in every window, any lead | No optimism. They can reduce lag while present and cause a stall when they leave. | — | Proved, conditional (A9) |
| M or more stamps ahead in one window, including a "ratchet" of stamps each further ahead | E ahead by up to the M-th largest lead + ρ_max·W, then stalls. | Not detectable from the feed | **Not guaranteed** (LM9) |
| Fewer than M observations since a reset or stall, whatever their content | E does not move (E8, E10). | — | **Guaranteed**, for any M |
| A wrong stamp after silence, a reconnection or a new epoch | With M ≥ 2 it cannot move E alone (row above); once M observations are present, no optimism under A9. With M = 1 a single stamp can move E. | — | Guaranteed part: E8, E10; the rest conditional (A9) |
| Outage | E frozen (E4); window reset (E7); moves again after M new observations. | — | Shape guaranteed |
| Provider silent while connected | Stall (E8). | — | Guaranteed |
| Authority restart, reboot or clock discontinuity | New epoch (§1.10): as an outage. | — | Shape guaranteed |

**What E's errors can and cannot do.**

| Property | Status |
|---|---|
| A live snapshot at server time s contains only revisions accepted by s (no future knowledge), whatever E does. | **Guaranteed** |
| As known equals what the live view showed (R1), R2, and the audit's consistency checks (§3.4): they need E only to be deterministic, causal and monotone. | **Guaranteed** |
| The live view is "about `lag + D` behind the provider's current time". | **Conditional**: A3, A9 at every earlier instant, and no backward step at any earlier time in any epoch (Theorem 4 d). A backward step that no current observation is exposed to can still leave E ahead (Theorem 4, counterexample). Lag itself is not observable (§1.4.5). |
| An optimistic E shows the cursor beyond what has been received: cars age towards `delayed`, and more revisions count as late. It never shows a fact that was not received. | Consequence, stated |
| A pessimistic E puts the view further behind; correctness is unaffected. | Consequence, stated |

**Cost of M.** raw's lag is about the M-th smallest delay in the window rather than the smallest (E's lag is at
most that, Theorem 4 c); establishment, recovery
after an outage or stall, and recognition of a genuine forward change each need M observations. M is chosen from
measurement [D21].

#### 1.4.4 Worked example (invented; no drift; W = 4 000 ms; M = 2)

True offset θ = 2 000 ms, so π(s) = s − 2 000. Heartbeats each second. Observation 4 is faulty: its stamp is
1 500 ms ahead (sent at π = +3 000, stating +4 500). Times are offsets from t₀.

| # | Sent at π | Stated p_i | Delay d_i | s_i | o_i |
|---|---|---|---|---|---|
| 1 | +0 | +0 | 600 | +2 600 | 2 600 |
| 2 | +1 000 | +1 000 | 400 | +3 400 | 2 400 |
| 3 | +2 000 | +2 000 | 500 | +4 500 | 2 500 |
| 4 | +3 000 | **+4 500** | 400 | +5 400 | **900** |
| 5 | +4 000 | +4 000 | 900 | +6 900 | 2 900 |
| 6 | +5 000 | +5 000 | 400 | +7 400 | 2 400 |
| 7 | +6 000 | +6 000 | 1 500 | +9 500 | 3 500 |
| 8 | +7 000 | +7 000 | 600 | +9 600 | 2 600 |

| Server time s | Window (by #) | Sorted offsets | o₍2₎ | raw | E | π(s) | Lag | Note |
|---|---|---|---|---|---|---|---|---|
| +2 600 | 1 | 2 600 | — | — | undefined | +600 | — | one observation: not established |
| +3 400 | 1, 2 | 2 400, 2 600 | 2 600 | +800 | +800 | +1 400 | 600 | established (E10) |
| +4 500 | 1–3 | 2 400, 2 500, 2 600 | 2 500 | +2 000 | +2 000 | +2 500 | 500 | |
| +5 400 | 1–4 | **900**, 2 400, 2 500, 2 600 | 2 400 | +3 000 | +3 000 | +3 400 | 400 | faulty stamp: no optimism |
| +6 600 | 2–4 | 900, 2 400, 2 500 | 2 400 | +4 200 | +4 200 | +4 600 | 400 | #1 expired (+2 600 + W) |
| +7 400 | 3–6 | 900, 2 400, 2 500, 2 900 | 2 400 | +5 000 | +5 000 | +5 400 | 400 | #2 expired, #6 entered |
| +8 500 | 4–6 | 900, 2 400, 2 900 | 2 400 | +6 100 | +6 100 | +6 500 | 400 | #3 expired |
| +9 400 | 5, 6 | 2 400, 2 900 | 2 900 | +6 500 | **+7 000** | +7 400 | 400 | #4 leaves at exactly +5 400 + W; raw falls; E held at raw's left limit (a supremum) |
| +9 500 | 5–7 | 2 400, 2 900, 3 500 | 2 900 | +6 600 | +7 000 | +7 500 | 500 | stall continues |
| +9 600 | 5–8 | 2 400, 2 600, 2 900, 3 500 | 2 600 | +7 000 | +7 000 | +7 600 | 600 | stall of 200 ms ends |

E never exceeds π and never decreases. While present, the faulty stamp lowered o₍2₎ to a genuine value (it
occupied the first place), which reduced lag; when it expired, raw fell and E stalled for 200 ms. With M = 1 the
same data make E jump to +4 500 at s = +5 400, 1 100 ms ahead of π, and E stays ahead, held at +8 500 from
s = +9 400 until π reaches it at s = +10 500 (Theorem 2(3)). Both runs were reproduced by a deterministic scratch
reference evaluator, including the exclusion of #4 at exactly +9 400 (review pack §2.1).

#### 1.4.5 What can be measured

| Quantity | Measurable? | How |
|---|---|---|
| Apparent offsets o_i, o₍M₎, how often o₍1₎ and o₍M₎ differ (disagreeing observations), jitter | Yes | From the `clock` records. |
| Drift (slope of o₍M₎ over the session) | Yes | Same. |
| Establishment, stalls, freezes, resets, jumps | Yes | Recomputed in the audit. |
| **Absolute lag** `π − E`, and hence the true delay behind the provider | **No**, from the feed alone | Only with an external reference: if both clocks are disciplined to UTC, `o_i ≈ d_i ± ε_sync`, which bounds the lag to within the synchronisation error. Limitation LM1. |
| Whether an observation is faulty | **No**, individually | Only statistically, from disagreement with the window. |

### 1.5 Knowledge time

**Definition.** A revision becomes **knowable to the engine** when the session authority appends it to the
canonical log, at server time `a`. Its **knowledge time** is that moment on the provider axis:
**`kt = E(a)`**, with E evaluated over the log records before it (L4).

- **K3 Assigned once, by the authority.** `kt` is set at acceptance and never changes. An adapter MUST NOT
  set it; an event reaching the authority with a `kt` is rejected. Viewers receive `kt` with the event and
  MUST NOT recompute it.
- **K4 Acceptance, not receipt.** `a` and `kt` follow acceptance, not `rx`: a revision can be held after
  receipt (a grading hold, §7.3; a pending entry, §5.6; a derivation waiting for its last input). A viewer
  could not have shown it before the authority had it.
- **K5 Derived revisions** have the `kt` of their own acceptance, never earlier than any input's `kt`
  (guaranteed: they are appended after their inputs, and E is monotone).
- **K6 Before the edge is established** (E10: the window first holds M observations), revisions are pending (reason `no_edge`) and are accepted,
  with their own `a` and `kt = E(a)`, at the first moment the edge exists. (Revision 1 instead assigned them
  the first observation's value; that made `kt = E(a)` false for them.)
- **K7 Batch captures.** No revision has `kt`. Every revision is treated as known at −∞; "nothing from the
  future" is enforced by the 1.2 reveal rules alone (§8).
- **K8 Finalisation revisions** (§4.3) have no `kt`.

Two gates, both on the provider axis:

| Gate | Condition at (T, K) | Existing? |
|---|---|---|
| **Admission** | `kt ≤ K` (finalisation revisions only when K = ∞) | New |
| **Reveal** | the 1.2 per-kind reveal rule at T | As 1.2 |

A value appears only when both gates are open. Neither relaxes the other: a sector time sent before the sector
could have been completed (a clock fault) is still held by the reveal gate until `t + Σ sectors ≤ T`.

### 1.6 Presentation delay and the cursor-to-knowledge cutoff

**Live cursor.** `T = C(s) = E(s) − D`, where s is the current server time (a viewer estimates it through
the transport). C inherits E's monotonicity, freezes, stalls and jumps.

- **K9 D is constant for a session** [D2, approved]. It is chosen from measurement (§1.7, K17), recorded with
  its basis in the capture record, and never invented. Increasing D during a session would move the cursor
  backwards, which is forbidden.
- **K10** The live view is D (plus the unobservable lag) behind the provider's current time, and the interface
  says so (Phase 2F). It is never called "real time".

**Knowledge cutoff.** A snapshot is defined by a cursor T and a cutoff K:

| Reading | T | K | Meaning |
|---|---|---|---|
| **Live, at the edge** | `C(s)` | `E(s) = T + D` | What the authority held at server time s. |
| **As known** (live captures; the default) | any | **`T + D`** | What the live view showed at cursor T (R1). |
| **As finalised** | any | **∞** | The latest revision of every fact, including finalisation. |
| **Live, time-shifted** [D4, approved] | `T < C(now)` | `T + D` | As known. |
| **Batch capture** (all held sessions) | any | irrelevant | No `kt`: the readings coincide and equal 1.2. |

- **K11 Cutoff rule.** In the as-known reading `K(T) = T + D`. A revision accepted at a is admitted at T
  exactly when `E(a) ≤ C(s) + D = E(s)` for the server time s at which the cursor stood at T. Because E is
  monotone, every revision accepted by s is admitted. Where E is **flat** (a freeze, a stall or a clamp), the
  cursor stands at one value T across an interval of server time, and revisions accepted during that interval
  all have `kt = T + D`: the as-known snapshot at T is the state at the **end** of that interval, which is the
  last state the live view showed at T. R1 is stated accordingly.
- **K12** K ≥ T in every reading.

### 1.7 Lateness, holds and delivery: what D does and does not promise

- **K16 Information time** (revised). For a live-layer revision r, let *before(r)* and *after(r)* be the fact's
  selection at the authority immediately before and immediately after r is accepted (over the live-layer
  revisions accepted so far; "withheld" and "absent" are possible selections). Let `view_x(T)` be the fact's
  contribution to a snapshot at cursor T under the 1.2 reveal rules when x is selected (nothing, if x is
  absent, retracted or withheld). Then

  ```
  τ(r) = the earliest cursor T at which view_after(T) ≠ view_before(T)
  ```

  If the two views never differ, r has **no visible effect**: τ and λ are undefined for it; it is counted
  (`no_visible_effect`) and excluded from on-time statistics (MZ applies to their denominators).
  Consequences, all from the one definition:

  | Revision | τ |
  |---|---|
  | First revision of a fact | Its first reveal: `t` for most kinds. |
  | `update` adding sector k, or the lap time | `t + Σ sectors so far`, or `t + time_s`. |
  | `correction` of a value | The earlier of the old and the new reveal time of that value. |
  | `correction` that changes `t` (V4) | The earliest cursor at which the fact's display changes; for a fact displayed from its `t`, exactly `min(t_old, t_new)`. The new `t` also sets where the fact sorts (1.2 event order). |
  | `retraction` | The first reveal of the revision it withdraws. |
  | The revision that creates a conflict | The first reveal of the content now withheld (the whole fact is withheld, V12). |
  | A revision superseded on arrival | No visible effect. |

  τ depends on *before(r)*, so, like `kt`, it is a property of the live history (V17). The worked example with a
  change of `t` is §9.12.
- **Lateness** `λ = kt − τ`. A revision is **on time** if `λ ≤ D`, **late** otherwise. Display is **not**
  defined through τ: it follows from the two gates (§1.5). In the as-known reading the revision's view is used
  from cursor `kt − D`; for cursors before that, the earlier view stays, which is what the live view showed. So
  the first visible change appears at `max(τ, kt − D)` in as known and at τ in as finalised, and for a late
  revision the interval `[τ, kt − D)` shows the earlier view in as known, permanently. Both `kt` and τ are
  recorded or derivable, so every revision's on-time status is **measured after the fact, exactly**.
- **K17 D is chosen from a measured distribution, and promises nothing.** D is chosen from the observed
  distribution of λ in measurement sessions (for example a high percentile, including grading holds). The
  percentile describes those sessions only. It is **not** a guarantee for any later session: delivery can
  degrade, outages make revisions late by their length, and holds add to λ. The capture record states how D
  was chosen (`presentation_delay_basis`); the archive reports the actual on-time fraction per stream (M5),
  computed from the log.
- **K18 Decomposition (approximate, for diagnosis only).** `λ ≈ (E(rx) − τ) + h`, where `E(rx) − τ` is the
  delivery lateness seen on the edge axis and `h = a − rx` (S) is the time held after receipt. The two are
  equal only while E advances at rate 1 between rx and a (not across a stall or jump). λ can be **negative**
  when a message is delivered faster than the edge's lag; it is then on time.
- **K19 Holds and D.** A sample held for a grading look-ahead of H (§7.3) is accepted only after evidence up to
  `t + H` has been accepted, so its λ is about H plus that evidence's delivery lateness, less any edge lag. A D
  smaller than H therefore makes most held samples late. D ≥ H is a design guideline, not a guarantee of
  on-time display.

### 1.8 Late arrivals, backfill, pending and corrections: definitions

| Term | Definition | Effect |
|---|---|---|
| **Late arrival** | A revision with λ > D. | Shown from `kt − D`, when its information time is already λ − D behind the cursor. For sampled kinds, a late sample older than one already held changes "value at T" only for T before the later sample. |
| **Backfill** | Revisions for an interval the upstream missed, obtained after reconnection. | Late arrivals; each request and its outcome is a log record (§3.2). |
| **Pending** | A received revision that cannot yet be accepted (§5.6). | Recorded by a `pending` record but not an `event` record; not visible; no `kt` until accepted; its `a`, and so its `kt`, is the acceptance time after release. |
| **Correction** | A revision changing a known value (§2.1). | Admitted from its own `kt`; the fact's `t` is unchanged unless the correction is of `t`. |
| **Retraction** | A revision withdrawing a fact (§2.1). | Absent from its `kt` in as-known; absent at every T in as-finalised; history kept. |
| **Conflict** | Two revisions with the same identity and no order between them (§2.2). | The fact is withheld while both are admitted. |

### 1.9 Server time and freshness

- **K13** Live freshness ages are computed in S, within the current epoch: `server now − last rx` on the stream
  (and the heartbeat likewise). A stream with no receipt in the current epoch has an unknown age and is shown by
  its upstream state (K22). The store's `now()` MUST return an estimate of server time, never the raw browser
  clock.
- **K14** In replay, freshness labels stay `HISTORICAL`/`SIMULATED` and ages are on the provider axis
  (`T − t`), as 1.2. Live captures add coverage (§6.3).

### 1.10 Server time: epochs and the UTC mapping [D24, revised]

A monotonic clock guarantees only that its readings do not decrease **within the clock's own lifetime**. It
does not give continuity across a process restart (a process may use a clock whose origin is its own start),
across a host reboot (the clock restarts), or across a change of host or clock source. JPSF therefore defines
server time in **epochs** and never relies on continuity between them.

- **K15 Within an epoch.** The authority MUST read server time as

  ```
  S = s₀ + (m − m₀)
  ```

  where m is a reading of a monotonic clock that the host never steps (it may slew its rate), in whole
  milliseconds (truncated), and **(m₀, s₀)** is the epoch's **anchor pair**, persisted in the record that starts
  the epoch (`open` for epoch 0, `epoch` after, §3.2). s₀ is that record's `a`.
- **Domains.** m, m₀ and m_last are readings of one monotonic clock (the *host-monotonic* domain); s₀, a, rx
  and a_prev are server time S; U is a reading of the host's UTC clock. Within an epoch the only mapping between
  them is K15. A monotonic reading is never compared with an S value or with U; S values of different epochs are
  never subtracted or compared as times (K22).
- **K20 Epoch boundaries.** A new epoch MUST begin: (i) when the log is opened; (ii) whenever an authority
  process starts, after a crash or a planned restart, even on the same host (monotonic readings are not assumed
  comparable across processes); (iii) after a host reboot (a case of ii); (iv) whenever the authority cannot show
  that it is reading the same monotonic clock as its anchor (a change of host or clock source); (v) when a
  server-clock check finds a discontinuity (K24); (vi) on a **regression**: the authority keeps the last monotonic
  reading m_last it used in the current epoch, and a new reading `m < m_last` (same clock, same domain) is not
  used to stamp anything. Because both map through the same anchor, this is exactly the case in which K15 would
  give an `a` below the epoch's previous `a`. The `reason` is informative (an authority that cannot tell a reboot
  from a restart writes `restart`); every reason has the same effect.
- **K21 Anchoring a new epoch.** The authority reads m₀ and U together and sets **`s₀ = max(U, a_prev)`**,
  where a_prev is the `a` of the log's last complete record (for epoch 0, `s₀ = U`). The record stores m₀, U, s₀
  and whether the maximum took effect (`adjusted`). This is a **choice of label** for the new epoch's origin, not
  a comparison of clocks: it makes the numbers `a` non-decreasing in offset order and asserts nothing about how
  much time passed between epochs. If UTC cannot be read, `utc` is null, `utc_source` is `"unavailable"` and
  `s₀ = a_prev`; a log cannot be opened without a UTC reading. How U is disciplined (`utc_source`) is informative.
- **K22 No S arithmetic across epochs.** Every comparison or difference of S values — window membership,
  freshness ages, pending deadlines, hold durations, backfill deadlines, `a − rx` — MUST use values from one
  epoch. Consequently, at the start of every epoch after the first: the observation window is empty (E7); the
  upstream is down until a `connected` record; every pending revision left from the previous epoch expires (cause
  `epoch_end`, G38), including any whose deadline passed while no process was running (an old-epoch deadline is
  not compared with a new-epoch time); every stream's freshness age is unknown until its first receipt in the new
  epoch; outstanding backfill requests become `timed_out`; grading holds of the previous epoch are lost, and their
  samples count as falling in a coverage hole (Q6). E itself is on P and continues across epochs as its running
  maximum (§1.4.2), so `kt` never decreases.
- **K23 `rx` uses the authority's epoch clock.** `rx` MUST be a reading of the current epoch's clock, taken by the
  authority when it received the message. A connector process could stamp `rx` only if it were **shown** to read
  the same monotonic clock with the same anchor; how that is shown is a matter for the Live Transport document
  (D15), which does not yet exist. **Until it defines and verifies that, no connector qualifies: a timestamp
  supplied by a connector is never used as `rx`**; `rx` is the authority's receipt of the connector's message, and
  the connector hop is part of the delivery delay. The authority MUST reject, and count, any event with `rx > a`
  or `rx < s₀` of the current epoch. So `rx ≤ a`, within one epoch, holds for every `event` record (guaranteed).
- **K24 UTC is informative; the clock is checked.** Nothing in JPSF's correctness depends on S agreeing with
  UTC. The authority MUST append a `server_clock` record `{m, utc}` at least every sync interval (capture
  record), scheduled on the monotonic clock. The audit checks that each such record's `a = s₀ + (m − m₀)`, and
  follows the divergence `δ = utc − a` (a difference of two numbers, used only to detect a change; it is not a
  comparison of S with UTC as times). If δ changes between consecutive `server_clock` records of an epoch by more
  than the tolerance Z (capture record), the authority MUST start a new epoch (K20 v). This catches a monotonic
  clock that stopped or jumped, for example while the host was suspended. It also fires, harmlessly but at the cost
  of a re-establishment, when the host's UTC clock itself is stepped: the two cannot be told apart from inside the
  host (LM12). Gradual UTC slewing within Z per interval does not fire it. If `utc` is null the check cannot be made;
  the capture summary says so, and the property "a violation larger than Z is detected" does not hold for that
  stretch.

**What happens when** (the core specification; nothing here depends on the Live Transport document):

| Situation | Defined behaviour | Exposure before it takes effect |
|---|---|---|
| Authority process restarts (crash or planned) | New epoch (K20 ii), anchored by K21; pending `epoch_end`; window empty; freshness unknown; holds lost. The new process reads the log to find the unresolved pending records. | None within the new epoch. A crash can leave a truncated last line (L8). |
| Host reboots | The same as a restart (K20 iii). | As above. |
| Monotonic clock regresses within a process | New epoch, reason `regression` (K20 vi); the regressed reading is not used. | None: detected at the reading. |
| Monotonic clock stops or jumps (for example across a suspend) | Detected by K24 when δ changes by more than Z; new epoch `discontinuity`. | Up to one sync interval of records stamped with S behind (or ahead of) real time: freshness ages, pending and backfill deadlines and hold durations in that stretch are wrong by up to the stop. A change of δ below Z is not detected. |
| Host UTC clock steps | No S value changes. If the step exceeds Z, K24 starts a new epoch (a false alarm, LM12). | None for S. |
| UTC unavailable | `utc` null; `s₀ = a_prev`; discontinuity detection off for that stretch (K24). | Stops of the monotonic clock go undetected. |
| A connector's clock is not shown to share the authority's epoch | Its timestamps are not `rx` (K23); the authority stamps receipt. | None: the hop is delay. |

**Guaranteed now, and deferred.** Guaranteed by this specification: the epoch rules, `a` non-decreasing, `rx ≤ a`
within an epoch, rejection of out-of-epoch `rx`, no cross-epoch S arithmetic, and detection of δ changes larger
than Z while UTC is readable. **Deferred to the Live Transport document (D15):** any mechanism by which a connector
could be shown to share the epoch clock (until then none does), and how a viewer estimates S for `now()` (K13).

| Property | Status |
|---|---|
| `a` non-decreasing in offset order, within and across epochs | **Guaranteed** by K20 (vi), K21 and the single writer (A11) |
| `rx ≤ a`, both in one epoch, for every accepted event | **Guaranteed** by the K23 rejection |
| S never steps within an epoch | **Conditional** on the host's monotonic clock; a violation larger than Z is detected within one sync interval while UTC is readable (K24) |
| S elapses at the rate of real time | **Conditional** (A2); measured through δ |
| S agrees with UTC | Not required; measured through δ |
| S is continuous across epochs | **Not guaranteed, and not needed** (K22) |

---

## 2. Revisions, corrections and conflicts

### 2.1 What a revision is

A **fact** is identified by its `id` (1.2 §4.1). A **revision** is one JPSF event with that `id`. 1.2 keeps
only the winning revision; **1.3 keeps every accepted revision** (V1).

Envelope field **`amend`** [D5, approved]:

| Value | Meaning | Example |
|---|---|---|
| *(absent on `rev` 0)* | The first version of the fact. | A lap's start. |
| `update` | More of the fact is known; every value non-null in the superseded revision is identical. | Sector 2 arrives. |
| `correction` | A known value changed. **`amend` absent on `rev` ≥ 1 means `correction`** (1.2's meaning). | A penalty changes a result. |
| `retraction` | The fact is withdrawn. `data` is `{}` and is not validated against the kind's schema. | The provider deletes a message sent in error. |

- **V2** `amend` MUST be absent on `rev` 0; on `rev` ≥ 1 it MAY be absent (meaning `correction`). A retraction
  may arrive before the revision it withdraws; it is a valid revision and takes effect by selection (§2.2).
- **V3 Mislabelled updates** (revised) [D26, new]. An `update` that changes a non-null value of an admitted revision it
  supersedes is **not rejected**. Selection treats it like any revision (by supersession); the quality report
  counts it (`mislabelled_update`) and classifies it as a correction for V11. The check is made over the
  admitted set, not at acceptance, so whether a revision is kept never depends on arrival order. (Revision 2
  rejected such an update at acceptance, against whichever revision happened to be superseded then: the same two
  revisions could be kept in one arrival order and rejected in the other, contradicting V18.)
- **V4** A revision may not change `kind` or `driver` (as 1.2). It MAY change `t`; the fact then sorts and
  reveals by the selected revision's `t`.
- **V5** Only an explicit `retraction` removes a fact; nulls mean unknown (principle 1).

### 2.2 Order, selection and conflicts [D17, revised]

**Supersession.** Revision r₂ **supersedes** r₁ when
1. `rev₂ > rev₁`; or
2. `rev₂ = rev₁`, both `rx` are set, and `rx₂ > rx₁` (as 1.2).

This is a strict partial order.

**Duplicates** (revised in 3.1). Two revisions of one fact are **duplicates** when they have the same `rev`, the
same `rx` (both null in batch captures) and the same content signature (1.2 `signature()`). A duplicate carries no
information the first copy lacks: the later copy is dropped and counted (`duplicate`), and the first is kept. Two
revisions with the same content but a different `rev` or `rx` are **not** duplicates: both are kept, and selection
orders them. (Revision 3 said "identical content signatures are the same revision". Because 1.2's `signature()`
excludes `rev` and `rx`, that would have dropped a correction back to an earlier value, A → B → A, and a
re-publication under rule 2, leaving B selected in both cases. 1.2 itself compares only with the current winner and
selects A. Batch captures are unaffected: no held session repeats an id.)

**Conflict.** Two revisions of one fact with **different** signatures, neither superseding the other (same
`rev`, and `rx` equal or either `rx` null), are **in conflict**.

**Selection at cutoff K.**

```
admitted(K) = { r : K = ∞ }  ∪  { r : r has kt, kt(r) ≤ K, not final-layer }   (batch: every r)
top(K)      = revisions in admitted(K) that no other admitted revision supersedes
selected(K) = the common content of top(K) if all of top(K) share one signature;
              CONFLICTED if top(K) holds two or more signatures;
              none if admitted(K) is empty
```

What is, and is not, independent of arrival order [R3-01]:

- **V6 Deterministic selection (guaranteed).** `selected(K)` is a function of the **set** of admitted
  revisions, each with its content, `rev`, `rx`, `kt` and `layer`. The order in which a store ingests them, and
  any duplication, does not change any snapshot at any (T, K). This is what replay, chunked loading and keyframes
  rely on. (Revision 1's "first arrival wins" exception is removed.)
- **V17 Live histories depend on arrival (by design, not guaranteed to agree).** At the authority, acceptance
  time, and therefore `kt` and τ, depend on when and in what order revisions arrive. Two captures that receive the
  same provider messages in different orders or at different times can show different as-known histories at the
  same cursor. This is not a defect: as known records what was known when. Example: §9.10.
- **V18 Final outcome.** Selection uses, of each revision, only its content signature, `rev`, `layer`, `kt` (for
  admission) and the **order** of `rx` between revisions of equal `rev` (rule 2; a conflict when the `rx` are
  equal). Call two sets of revisions of one fact **equivalent** when there is a one-to-one matching between them
  that preserves signature, `rev` and `layer`, and preserves, for every two revisions of equal `rev`, whether the
  first `rx` is earlier, equal or later. Then, for two captures:
  - (a) if the fact's **final** admitted sets (K = ∞) are equivalent, its selection as finalised is the same at
    every T (guaranteed);
  - (b) at a cutoff K, if the fact's sets `admitted(K)` are equivalent in both, its as-known selection at every T
    with `T + D = K` is the same (guaranteed); in particular once each capture has admitted all of the fact's
    revisions (and no more arrive), as known agrees from then on;
  - (c) nothing is claimed for cutoffs at which the admitted sets differ. **`kt` values, τ and the cursors at which
    changes appear are not part of the equivalence and generally differ** (V17).

  So a conflict has the same outcome (withheld until superseded) in any arrival order. Arrival order can make the
  final admitted sets non-equivalent in exactly two declared ways, and in no other:
  1. **Rule 2** orders two revisions with the same `rev` by `rx`, that is, by arrival. If a provider re-publishes
     a fact without a trustworthy version number and the network reorders the two messages, the other content
     becomes final [D25]. This affects only streams whose revision basis is `arrival` (§2.6) and collisions of
     provider versions. Batch captures (`rx` null) are unaffected.
  2. **Pending expiry and refusal**: a revision that expires or is refused (G30, G37, G38) is not in the admitted
     set.

  (Which copy of a duplicate is kept does not matter: duplicates have equal `rx`.)
- **V12 Quarantine.** A conflicted fact is **withheld**: it is absent from the snapshot, exactly as if unknown.
  Lower revisions are not shown in its place (both conflicting revisions say they supersede them). Both
  conflicting revisions stay in the history; the quality report counts the conflict and lists both.
- **V13 Conflict is judged at K.** Because selection uses `admitted(K)`, a conflict becomes effective in the
  as-known reading only from the knowledge time of the second revision. What the live view showed before the
  conflict was known stays as it was shown.
- **V14 Conflicted samples.** For sampled kinds (read as "latest at T"), a conflicted sample occupies its place:
  from its `t` until the next present sample, the value is unknown (null, with the conflicted sample's `t`),
  never the older sample's value. For a position this is the state `lost`, with the conflict counted.
- **V15 Resolution.** A conflict is resolved only by a revision that supersedes both (a higher `rev`), admitted
  from its own `kt`.
- **V7** A revision superseded by another admitted revision is kept in the history and never selected (1.2's
  "stale correction" counter keeps counting those that arrive after their superseder).
- **V16 Adapter obligation.** Adapters MUST NOT emit two different revisions with the same `id`, `rev` and
  `rx`. V12 is the defined outcome when one does.

**Change from 1.2, declared.** 1.2 resolves a same-`rev`, no-`rx` disagreement by first arrival. 1.3 withholds
the fact instead. (V3 concerns `amend`, which 1.2 does not have.) No held session contains a repeated id (their
packages are built by `buildPackage`, which refuses any), so B1 is unaffected; validation check V-5 confirms this
on all nine sessions.

### 2.3 Identity for live data

- **V8 Race control** (proposal H). With stable provider message ids, the id is
  `race_control/<provider message id>`, so edits are corrections and withdrawals retractions. Otherwise the 1.2
  hash pattern is used, and `streams.race_control.id_basis` says so (§6.4).
- **V9 Ids containing a correctable time** (`pit/<driver>/<exit t>`, `pit_entry/<driver>/<t>`, sampled kinds):
  a correction of that time is a **retraction** of the old id plus a new fact [D18, approved].

### 2.4 Never destroying knowledge

- **V1** Every accepted revision is kept; the canonical log is append-only (§3).
- **V10** Compaction and keyframes MUST keep, for every fact, each revision that can be selected at some (T, K)
  at or after the cut, in the readings the package serves. For batch captures (one revision per fact) this is
  today's rule unchanged.
- **V11** The quality report counts `updated`, `corrected`, `retracted`, `conflicted`, `mislabelled_update`,
  `stale_correction`, `no_visible_effect`, `duplicate`, `provider_version_collision`, `provider_version_anomaly`,
  `pending_released`, `pending_expired` (by cause) and `pending_refused` (by cause) separately; 1.2's `corrected` continues as `updated + corrected + retracted`.

### 2.5 What is *not* a correction

| Fact | Kind | Why |
|---|---|---|
| A lap time deleted by race control | `lap_deleted` (as 1.2) | A new race-control fact at its message time. |
| A changed schedule | `schedule` (§5.4) | The schedule changed at that moment. |
| A driver substitution | `entry` (§5.5) | The entry list changed at that moment. |
| A manifest value wrong from the start | `entry` update at the window start (G18) | Expressed as an entry fact; its `kt` says when it was learnt. |

### 2.6 Where `rev` comes from: provider versions and adapter rules [D25, revised in 3.1]

`rev` decides supersession (rule 1) with no regard to arrival, so a `rev` that is wrong is worse than none: it
makes an arbitrary choice look authoritative. An adapter MUST therefore derive `rev` only from evidence it can
name, and MUST declare, per stream, which **revision basis** it uses (capture record, `revisions`, §6.2):

| Basis | `rev` is | Allowed when | Supersession between statements of a fact |
|---|---|---|---|
| `provider` | An order-preserving map of a version the provider supplies for the fact | The provider's documentation, or evidence recorded with the adapter specification, establishes that the version is unique to each content of the fact and increases along the fact's history. **No such evidence exists for any provider today; none is assumed.** | Rule 1: independent of arrival |
| `content` | A function of the revision's content alone, by a rule written in the adapter specification, that increases along every genuine history of the fact (for example §5.1: the number of completed parts of a lap) | The rule is documented and depends on nothing but the content | Rule 1 between different stages; rule 2 between statements of the same stage |
| `arrival` | The same `rev` for every statement of the fact (the first statement's) | Always (the default) | Rule 2: by `rx`, that is, by arrival (V18 1, declared) |

- **V19 No invented versions.** An adapter MUST NOT derive `rev` from arrival order, receipt time, its own
  counters, or any quantity it cannot show to order the provider's statements. Where the provider supplies nothing
  usable, the basis is `arrival`, and the arrival dependence is declared, not hidden.
- **V20 Provider version information, case by case.** What the adapter may do, and what remains a limitation:

| Provider version information | Can `rev` be derived safely? | Permitted behaviour |
|---|---|---|
| Available and reliable (established as above) | Yes | Basis `provider`. |
| Absent | No | Basis `content` where a documented content rule exists; otherwise `arrival`. |
| Duplicated (one version, two contents) | Not for those statements | Both get the same `rev`; rule 2 orders them by `rx`, or they conflict if the `rx` are equal (V12). The adapter counts `provider_version_collision`; it MUST NOT invent a tie-break. |
| Reset (the version restarts, for example after a provider restart) | Only if the provider documents a reset signal and the order of its resets | With such a signal, `rev` maps the pair (reset generation, version) in that documented order. Without one, a reset cannot be told from a late message, so the basis MUST NOT be `provider`. |
| Inconsistent with other evidence (for example a higher version stating older content) | No | The adapter cannot adjudicate. It keeps the declared basis for the rest of the capture (the basis never changes mid-capture), counts `provider_version_anomaly`, and the capture report marks the stream's basis as **contradicted**: V18's equivalence still holds, but the `rev` order is no longer evidence of the provider's order. |
| Present but not demonstrably monotonic | No | It MUST NOT be used as `rev`. Whether it is kept as informative provider metadata is for the adapter specification (2E), outside `rev`. |

- **V21 Amend under the `arrival` basis.** Every statement of a fact has the first statement's `rev`; `amend` is
  absent on `rev` 0 (V2) and otherwise as the adapter can tell from the content. V11 classifies rule-2
  supersessions by comparing contents (`updated` if only nulls were filled, `corrected` otherwise).

Which basis each provider stream can have is not decided here. It is established, with evidence, in the live
adapter specification (2E); until then every stream is `arrival` (LM8).

---

## 3. The canonical log and the audit of knowledge time [D1, D7 approved; persistence defined here]

### 3.1 Purpose

The canonical log is the authority's append-only record of everything that affects what was known when. It
is where acceptance time `a` is persisted and associated with each revision, so that every `kt` can be
recomputed by anyone, without the store.

### 3.2 Records

- **L1** The log is a sequence of records. Each has `offset` (integer; 0 for the first record; each record's
  offset is the previous one's plus 1) and `a` (S; non-decreasing with offset, guaranteed by K20, K21 and A11).
- **L2** Record types:

| `type` | Payload | Written when |
|---|---|---|
| `open` | `{ capture_version, epoch: 0, anchor }` | The log is opened. Starts epoch 0; `a = anchor.s`. |
| `epoch` | `{ epoch, reason, anchor }`; `reason` ∈ `restart`, `reboot`, `clock_change`, `discontinuity`, `regression` | A new epoch starts (K20). `a = anchor.s`. |
| `server_clock` | `{ m, utc }` | At least every sync interval (K24). |
| `clock` | `{ p, source }` | An observation is received (§1.4.1). Its s_i is the record's `a`. |
| `upstream` | `{ state: "connected" \| "down" }` | The connector's state changes. |
| `event` | `{ event }`: a complete JPSF event, with `rx` and `kt` | A revision is accepted. |
| `pending` | `{ id, rev, rx, kind, driver, t, reasons, sig }` | A received revision enters the pending set (§5.6). No content. |
| `pending_expired` | `{ id, rev, rx, sig, cause }`; `cause` ∈ `timeout`, `epoch_end`, `close` | A pending revision leaves without being accepted (G30, G38). |
| `pending_refused` | `{ id, rev, rx, kind, driver, t, reasons, sig, cause }` | A revision that should be pending is refused by a bound (G37). |
| `backfill` | `{ request, from_p, to_p, streams, state, covered }`; `state` ∈ `requested`, `completed`, `partial`, `refused`, `unsupported`, `timed_out` | A backfill request changes state (§6.3); `timed_out` also at a new epoch (K22) and at `close` (Q11). |
| `close` | `{}` | The live layer ends (the upstream closed at session end). |
| `finalisation` | `{ method, inputs }` | A finalisation pass begins; its revisions follow as `event` records with `layer: "final"` and no `kt`. |

`anchor` is `{ m, utc, s, adjusted, utc_source }` (K21). `sig` is the lowercase hexadecimal SHA-256 of the UTF-8
JSON serialisation, with object keys sorted and no whitespace, of the revision's 1.2 `signature()` value.
`covered` is a list of `[from_p, to_p)` pairs for `partial`, and null otherwise.

- **L3** Every accepted revision appears exactly once, as one `event` record; its `a` is the record's `a`. The
  JPSF event itself does not carry `a` [D1, approved]: the association is the record. A duplicate (§2.2) dropped on
  arrival is not recorded; it is counted in the quality report only.
- **L4** `kt` of an `event` record equals E evaluated at its `a` over the `open`, `epoch`, `clock` and `upstream`
  records with **lower offsets**. Offsets, not times, break ties between records with equal `a`.
- **L5** Records after `close` are finalisation: `event` records there MUST carry `layer: "final"` and no
  `kt`. No live-layer `event` record may follow `close`.
- **L6** Each `pending` record is followed by exactly one outcome with the same `id`, `rev`, `rx` and `sig`: an
  `event` record (release) or a `pending_expired` record. A release follows the record that released it (G25);
  its order among releases is the release loop's (G25) and its precedence against expiry is fixed by G36.
- **L7** An epoch consists of its `open` or `epoch` record and the records up to the next `epoch` record. Every
  S difference is taken within one epoch (K22).
- **L8** A truncated last line (a crash during a write) is not a record. The next epoch's record follows the last
  complete record, and the truncation is reported.

### 3.3 On disk

A live capture's session directory holds `manifest.json`, `capture.json` (§6.2) and **`log.jsonl`**: the
canonical log, one record per line in offset order. It has no `events.jsonl`: the events are the `event`
records (B5). The transport delivers `event` records with their offsets to viewers (the Live Transport
document); viewers need `kt`, not `a`.

### 3.4 The audit (independent of the store)

Given `manifest.json`, `capture.json` and `log.jsonl`, an auditor MUST be able to verify, with no other input:

1. Offsets are contiguous from 0; `a` is non-decreasing; the first record is `open`.
2. **Server clock.** Every epoch's anchor has `s = max(utc, a_prev)` (or `s = utc` for epoch 0) and `adjusted`
   says whether the maximum took effect. Every `server_clock` record has `a = s₀ + (m − m₀)` for its epoch; the
   sync interval is respected; where δ changes by more than Z between consecutive `server_clock` records of one
   epoch (both with `utc` present), the next record is an `epoch` record with reason `discontinuity`.
3. **Edge.** Recompute, from the `open`, `epoch`, `clock` and `upstream` records and W and M, the window, the
   order statistic, freezes (E4), resets (E7), stalls (E8), establishment (E10) and E, including raw's values just
   before each expiry instant.
4. **Knowledge time.** For every live-layer `event` record: `event.kt = E(a)` (L4), `event.rx ≤ a`, and
   `event.rx ≥ s₀` of its epoch. (K3's ban on adapters setting `kt` is not visible in the log, because such events
   are rejected, not recorded; it is checked through the rejection counts in the quality report.)
5. **Pending.** Every `pending` record has exactly one outcome (L6). For each release: the releasing record has a
   lower offset, its `a` is below the revision's deadline `rx + P_max`, the released event's signature hashes to
   `sig`, and the releases that follow one releasing record are exactly those the release loop produces (G25:
   re-run it over the pending set, taking the lowest acceptable pending offset each time; a cascade can release a
   later-offset revision first). For each expiry with cause `timeout`: its `a ≥ rx + P_max`, and no record with
   `a ≥ rx + P_max` precedes it (G36). `epoch_end` expiries immediately follow their `epoch` record; `close` expiries immediately
   precede `close`. Every refusal occurred when the bound was reached, recounted from the log (G37). Every reason
   can be re-derived: for `car_not_entered`, the car was inactive at `t` under the `entry` events accepted before
   the `pending` record; for `no_edge`, E was not yet established.
6. **Backfill.** Every request reaches a terminal state; `timed_out` is written no later than the first record at
   or after the request's deadline (B_max), or right after a new `epoch` record, or right before `close`;
   `covered` lies within `[from_p, to_p)`.
7. For every record after `close`: finalisation only (L5).
8. The summaries in `capture.json` (epochs, coverage, stalls, backfill, pending, on-time fractions) equal those
   derived from the log.

Any failure is a defect in the capture, reported; the capture is not repaired.

### 3.5 What the audit establishes, and what it does not [R31-06]

| Property | Meaning | Established by the log and the audit? |
|---|---|---|
| **Consistency** | Every derived value recorded in the log (`kt`, anchors, pending outcomes, backfill outcomes, summaries) agrees with the rules applied to the recorded inputs. | **Yes**, completely: steps 1–8 recompute every one. |
| **Integrity and authenticity** | The records were written by the authority and not altered since. | **No.** The format has no hash chain, signature or external checkpoint. Anyone able to write the file can replace it with a different log that is consistent (for example with other `a` values and `kt` recomputed to match), and the audit will pass it. |
| **Completeness** | No record was removed, omitted or cut off. | **Partly.** Contiguous offsets reveal a removed record only if the offsets were not renumbered. Every `pending` record must have an outcome, and every backfill request a terminal state, so removing one of those alone is detected. A log cut off after a complete record, with no `close`, cannot be told from a capture that ended there (except by the absence of `close`). Duplicates dropped on arrival and events rejected before acceptance are not logged; their counts cannot be audited. |

So the audit shows that **the recorded `kt` follow from the recorded inputs by the stated rules**. It does not show
that the log is the one the authority wrote, nor that the inputs were true (LM10). Tampering is detected only when
it breaks consistency; it is not detected in general (LM14). Protecting integrity (a hash chain over records, a
signature, or checkpoints held elsewhere) is not part of this draft; adding it would be a separate decision.

---

## 4. The two readings

### 4.1 Definitions

- **As known at T** ("as shown live"): `snapshot(T, K = T + D)` over live-layer revisions. The default for live
  captures (Phase 2 decision 3).
- **As finalised at T**: `snapshot(T, K = ∞)` over every revision.

Both apply the 1.2 reveal rules at T and differ only in each fact's selected revision (§2.2).

### 4.2 Independently testable criteria

| # | Criterion | How it is checked |
|---|---|---|
| **R1 Live equality** (revised) | For every cursor value T the live view displayed, the archive's as-known snapshot at T equals the **last** live snapshot the authority produced while its cursor stood at T (K11). | Record authority snapshots during a simulated live run; keep the last per distinct cursor value; compare with the archive as known. |
| **R2 No future knowledge** | As-known at T is unchanged if every revision with `kt > T + D`, and every finalisation revision, is removed or altered. | Mutate those revisions; compare. |
| **R3 Finalised is latest** | As-finalised at T equals the 1.2 snapshot of a session holding, for each fact, only its `selected(∞)` content (conflicted and retracted facts omitted; conflicted samples as unknown, V14). | Build that reduced session; compare. |
| **R4 Attribution** | Every difference between the readings at T is explained by a revision of a fact involved with `kt > T + D` (correction, retraction, late arrival, backfill, or the second half of a conflict) or by a finalisation revision. | Diff at harness moments; search for the explanation. |
| **R5 Batch identity** | For batch captures both readings equal the 1.2 snapshot at every T. | 2.0 harness, all nine held sessions, both readings. |
| **R6 Monotone knowledge** | For fixed T and growing K, each fact's `top(K)` only moves forward in supersession, except that a conflict can appear and later be resolved (V13, V15). | Property test. |
| **R8a Deterministic selection** (revised) | Any ingestion order and any duplication of a fixed set of accepted revisions (the `event` records of one log, with their recorded `kt` and `rx`) gives identical snapshots in both readings at every (T, K), conflicts included (V6). | Permutation and duplication of the event records of recorded logs, ingested into a store. |
| **R8b Final outcome** (revised in 3.1) | For a fact whose final admitted sets are equivalent in two captures (V18: matched signature, `rev`, `layer`, and `rx` order within equal `rev`), the as-finalised selection agrees at every T; at any cutoff K at which its admitted sets are equivalent, the as-known selection at `T = K − D` agrees. Nothing is asserted about `kt`, τ, or cutoffs at which the admitted sets differ. | Simulated live runs of the same provider messages with reordered or retimed delivery, chosen so that the equivalence holds; compare only where it holds. |
| **R8c Declared dependence** (revised in 3.1) | Between two runs of the same provider messages, every as-known difference at a cursor T is at a fact whose admitted sets at `K = T + D` are not equivalent (V17), and every as-finalised difference is at a fact whose final sets are not equivalent because of rule 2 or a pending expiry or refusal (V18 1, 2). | The same runs; every difference is matched to one of these causes. Only these causes are tested; the claim is not extended to other perturbations. |

### 4.3 The finalisation layer [D6, approved]

- **F1** Finalisation revisions carry `layer: "final"` and no `kt`; they follow `close` in the log (L5).
- **F2** Excluded from as-known; included in as-finalised.
- **F3** Each pass is announced by a `finalisation` record with its method and inputs.
- **F4** A finalisation pass only adds revisions (a retraction is an added revision).
- **R7** Revisions that arrive after `close`, even on the same connection, are finalisation revisions
  [D13, approved].

---

## 5. Growing facts

Two mechanisms only: **`update` revisions** of one fact, and **new kinds** where a 1.2 kind cannot express
the partial state without changing an existing field's meaning.

### 5.1 Laps known sector by sector (no new kind)

| `rev` | `amend` | When sent | `data` | τ |
|---|---|---|---|---|
| 0 | — | The lap starts | `lap`, `pit_out`, `time_s: null`, `sectors_s: [null, null, null]` | `t` |
| 1 | `update` | Sector 1 completed | `sectors_s: [s1, null, null]` | `t + s1` |
| 2 | `update` | Sector 2 completed | `sectors_s: [s1, s2, null]` | `t + s1 + s2` |
| 3 | `update` | The lap ends | `sectors_s: [s1, s2, s3]`, `time_s` | `t + time_s` |
| 4… | `correction` | A value re-published differently | changed values | reveal time of the first changed value |

The `rev` column assumes a basis that supports it (§2.6): under `content`, revisions 0–3 are the stages and a
correction of a completed lap keeps `rev` 3 and supersedes by rule 2; `rev` 4 and above require the `provider`
basis; under `arrival`, every row has `rev` 0.

- **G1** A null is unknown; completion state (1.2: `pending` while in progress, `none` after) says whether more
  can come.
- **G2** The 1.2 reveal arithmetic applies to each selected revision.
- **G3** The lap's `t` (its start) does not change as it grows.

### 5.2 `pit_entry` (new kind; proposal C)

Stream `tyres`; `driver` required; id `pit_entry/<driver>/<t>`. A car entered the pit lane at `t`.

| Field | Type | Meaning |
|---|---|---|
| `lap` | int \| null | Lap on which the car entered, if stated. |

- **G4** A car is in the pit lane at T when a present `pit_entry` has `t ≤ T` and is not closed, or (as 1.2) a
  present `pit` has `entry_t ≤ T < exit_t`.
- **G5** A `pit_entry` is closed at T by the first present `pit` of the same driver with `exit_t > t`,
  `entry_t` null or equal to the entry's `t`, and `exit_t ≤ T`; or by the driver's present `result`.
- **G6** A `pit` whose `entry_t` disagrees with the matching `pit_entry` is counted in the quality report.
- **G7** With no `pit_entry` in a session, G4 is the 1.2 rule.

### 5.3 `session_clock` (new kind; proposal D)

Stream `session`; `driver: null`; id `session_clock/<t>`; sampled (latest at T).

| Field | Type | Meaning |
|---|---|---|
| `segment` | enum \| null | As `session_status.segment`. |
| `remaining_s` | number \| null | The official clock's remaining time at `t`; null if not stated. |
| `running` | bool | Whether the official clock was counting down at `t`. |

- **G8** If the latest present `session_clock` at T is for the current segment:
  `remaining_s(T) = running ? max(0, remaining_s − (T − t)/1000) : remaining_s`, basis `provider_clock`,
  the countdown labelled `derived`.
- **G9** Otherwise the 1.2 derived clock applies. A finished segment shows `null`.
- **G10** A provider clock at zero shows zero; `overrun_s` applies only to the derived clock.
- **G11** In races the provider clock (time limit) is reported as `clock.limit_remaining_s`, only when present,
  and never replaces the lap counter [D10, approved].

### 5.4 `schedule` (new kind; proposal E)

Stream `session`; `driver: null`; id `schedule/<item>/<segment or blank>/<t>`.

| Field | Type | Meaning |
|---|---|---|
| `item` | enum | `start`, `end`, `laps`, `segment_duration`. |
| `segment` | enum \| null | Required for `segment_duration`. |
| `value` | int \| number \| null | ms (P) for `start`/`end`; laps; seconds. Null: no longer known. |
| `reason` | string \| null | As stated, verbatim. |

- **G12** The manifest holds the initial schedule and never changes; at T each value is the latest present
  `schedule` for that item with `t ≤ T`, else the manifest's.
- **G13** Affects the lap total and cap, the derived clock's durations and scheduled-end fallback, and the
  scheduled window shown. It never creates a `session_status`.
- **G14** The validator's acceptance window stays the manifest's (scheduled ± 6 h) (A4).
- **G15** A value read from race-control text carries `derived` naming the message.

### 5.5 `entry` (new kind; proposal F) — active entry-list semantics (revised)

Stream `session`; `driver` is the car concerned; id `entry/<driver>/<t>`.

| Field | Type | Meaning |
|---|---|---|
| `action` | enum | `add`: the car joins the entry list from `t`. `withdraw`: the car leaves the entry list from `t`. `update`: details of an entered car change from `t`. |
| `code`, `first_name`, `last_name`, `team`, `colour` | as manifest `drivers[]` | `add`: required as the manifest requires. `update`: present fields replace, absent fields unchanged, `null` means now unknown. `withdraw`: not used. |
| `replaces` | int \| null | `add` only: the car this entry replaces. **Active**: it withdraws that car at the same `t` (G28). |
| `reason` | string \| null | As stated. |

**Entry state.** For each car number n and each (T, K), n is **active** or **inactive**:

- **G16** Initial state: every manifest car is active from the beginning of the session window; every other
  number is inactive.
- **G28 Transitions.** The present `entry` facts with `t ≤ T`, applied in 1.2 event order (`t`, `seq`, `id`):
  `add` makes its car active; `withdraw` makes its car inactive; an `add` with `replaces: m` also makes m
  inactive, exactly as a `withdraw` of m at the same `t` would. An `add` for an active car, or a `withdraw` of an
  inactive one, changes nothing and is counted. A car may be added again after withdrawal.
- **G17 Rows.** A car has a tower row and a map entry at (T, K) when it is active at T, **or** it has any present
  fact with `t ≤ T`. Entry changes never hide facts; they decide only which cars without facts are listed.
  A present fact dated while its car was inactive is counted (`fact outside the entry list`).
- **G18** A manifest value wrong from the start is corrected by an `update` whose `t` is the window start
  (scheduled start − 6 h): as finalised it applies to the whole session, as known from its `kt`.
- **G20** An `entry` `add` is exempt from the rule that `driver` must already be in the entry list. An `update` or
  `withdraw` requires the car to have been entered (in the manifest or by an accepted `add`); otherwise it is
  pending (G19).
- **G29** The car number identifies one driver for the session (A8). A different driver in the same car is an
  `update` of the names, not a new car.

### 5.6 Pending revisions and out-of-order entry events [D8, revised; D22 revised]

A revision is **acceptable** when (i) it is valid (1.2 §8.3 and the rules above), (ii) its car, if any, is
active at the revision's `t` under the live-layer `entry` facts the authority has accepted so far, and (iii) E
is established (E10).

- **G19 Pending, not rejected.** At the authority, a valid revision that is not acceptable is placed in the
  **pending set** and a `pending` record is appended, with `reasons` listing every unmet condition at that moment
  (`car_not_entered`, `no_edge`). It is not an `event` record, has no `a` or `kt`, is never visible and is never
  sent to viewers.
- **G35 Order.** The pending set is ordered by the offsets of the `pending` records, which is the order of arrival
  at the authority. Equal `rx` values are thereby ordered; no other tie-break is needed.
- **G25 Release** (preserved). Immediately after any record that can make pending revisions acceptable (an
  accepted `entry` event; the `clock` record that first establishes E), the authority repeats: take the
  acceptable pending revision with the lowest pending offset; append it as an `event` record. (A pending revision
  can never have become a duplicate by then: an identical revision arriving later is dropped on arrival against the
  pending set, G40.) It stops when no pending revision is acceptable. Each released revision's `a` is its own
  append time and `kt = E(a)`, so
  `kt(released) ≥ kt(releasing record)` (guaranteed: it is appended later and E is monotone). Pending therefore
  **delays knowledge time honestly**: the revision is as late as its wait. A release can cascade (a released
  `entry` can activate a car for other pending revisions); the same loop handles it, in the same order.
- **G30 Timeout.** A pending revision p has the deadline `rx_p + P_max` (S, one epoch). A revision not released
  before its deadline expires with cause `timeout`.
- **G36 Precedence of expiry.** Before appending any record whose `a` is at or after p's deadline, the authority
  MUST append p's `pending_expired` record. So a record at or after the deadline can never release p: **at the
  same effective time, expiry wins.** Expiries due together are written in order of deadline, then pending
  offset. If nothing else is being appended, the authority appends the expiry when its clock reaches the deadline;
  its `a` is at or after the deadline.
- **G37 Bounds** (count-based; the age bound is G30). At most `N_car` revisions may be pending for one car and
  `N_total` in all. A revision that would exceed either bound is **refused**: it does not enter the pending set,
  and a `pending_refused` record with cause `bound_car` or `bound_total` is appended. Revisions already pending are
  **never evicted** by later arrivals, so each pending revision's outcome depends only on its own deadline and on
  releases, never on what arrives after it. There is no early eviction; refusal happens only on arrival [D22].
- **G38 Other outcomes.** `epoch_end`: every pending revision left from the previous epoch expires, in pending
  order, immediately after the new `epoch` record (K22); the new process finds them as the `pending` records with no
  outcome. `close`: every pending revision expires, in pending order, immediately before `close`. (Revision 3 also
  listed `duplicate` as an expiry cause at release; it is removed, G40.)
- **G40 Duplicates on arrival** (3.1). A received revision that is a duplicate (§2.2: same `id`, `rev`, `rx` and
  signature) of an accepted revision **or of a pending one** is dropped before any other decision: it is not
  pending, not refused and not logged, and it is counted (`duplicate`) in the quality report. The revision it
  duplicates keeps its own state and outcome. Nothing is lost, because the content is identical. So no pending
  revision can be a duplicate when it is released, and `duplicate` is not a pending outcome.
- **G41 Bound order.** For a revision with a car, `N_car` is checked before `N_total`, so the cause is
  `bound_car` when both would be exceeded. A revision with no car (for example one pending only for `no_edge`)
  counts towards `N_total` only. A released, expired or refused revision no longer counts.
- **G39 What is retained.** `pending` and `pending_refused` records hold the revision's identity (`id`, `rev`,
  `rx`), what is needed to explain the decision (`kind`, `driver`, `t`, `reasons`, `cause`) and a digest `sig`
  (L2) — not its content. The content of a revision that never becomes an event is not retained. `sig` lets the
  audit match a release to its `pending` record and tell apart two pending revisions with the same `id`, `rev` and
  `rx` (a conflict). Because the content is not retained, an expired or refused revision cannot be reconstructed
  from the capture; only finalisation can recover it (G34).
- **G31 Retroactive entry changes.** An `entry` accepted later with an earlier `t` (a withdrawal dated before
  facts already accepted) never removes accepted facts: they stay, and G17 keeps their rows; the quality report
  counts them. Only future acceptance is affected.
- **G32 Batch captures** have no pending set: the store evaluates the entry state from **all** `entry` facts in
  the file before validating other events, so acceptance is independent of the order of lines (V6).
- **G33 Viewers** receive the log in offset order, in which an activating `entry` always precedes the events it
  released (L6). A viewer store that meets an event for a car not active at its `t` has a gap in its log: it
  rejects the event, counts it and asks the transport to resynchronise. This is a transport fault, not a data
  policy.
- **G34 Finalisation.** Revisions that expired or were refused may be re-added by the finalisation layer if the
  provider's final data contains them; they are then present in as finalised only.

**State transitions.** Every received, valid live-layer revision takes exactly one path. "Deterministic under
replay" means the audit re-derives the transition from the log alone (§3.4 step 5); it does not mean that a
different delivery of the same provider messages takes the same path (V17, V18 2).

| # | Transition | Condition | Record written | Counter (V11) | Content | Recoverable by finalisation | Deterministic under replay |
|---|---|---|---|---|---|---|---|
| 1 | Received → **dropped as duplicate** | Same `id`, `rev`, `rx`, signature as an accepted or pending revision (G40) | None | `duplicate` | Not needed: identical to the one kept | — | The kept revision's path is; the count is not auditable (§3.5) |
| 2 | Received → **accepted** | Acceptable (§5.6) | `event` | — | Kept (the event) | — | Yes |
| 3 | Received → **pending** | Not acceptable; both bounds have room | `pending` | — | **Discarded** (G39); `sig` kept | — | Yes (reasons re-derivable, step 5) |
| 4 | Received → **refused, per car** | Not acceptable; `N_car` reached (G37, G41) | `pending_refused`, cause `bound_car` | `pending_refused.bound_car` | Discarded; `sig` kept | Yes, if final data contain it (G34) | Yes (bound recounted from the log) |
| 5 | Received → **refused, global** | Not acceptable; `N_car` not reached; `N_total` reached | `pending_refused`, cause `bound_total` | `pending_refused.bound_total` | Discarded; `sig` kept | Yes (G34) | Yes |
| 6 | Pending → **released** | Becomes acceptable after a releasing record, before its deadline (G25, G36) | `event` (after the releasing record) | `pending_released` | Kept (the event; its signature must hash to `sig`) | — | Yes (the release loop is re-run) |
| 7 | Pending → **expired, timeout** | Reaches `rx + P_max` unreleased; written before any record with `a ≥` the deadline (G30, G36) | `pending_expired`, cause `timeout` | `pending_expired.timeout` | Lost | Yes (G34) | Yes |
| 8 | Pending → **expired, epoch end** | A new epoch starts (K22) | `pending_expired`, cause `epoch_end`, right after the `epoch` record | `pending_expired.epoch_end` | Lost | Yes (G34) | Yes |
| 9 | Pending → **expired, close** | The live layer ends | `pending_expired`, cause `close`, right before `close` | `pending_expired.close` | Lost | Yes (G34) | Yes |

Precedence at one moment: duplicate (1) is decided first; at a deadline, expiry (7) precedes any record at or
after it, so a release (6) at the deadline is impossible (G36); at an epoch boundary (8) no old-epoch deadline is
compared with new-epoch time. A pending revision is never evicted: no transition removes it because of a later
arrival.

### 5.7 Provisional results (proposal I)

| Field | Type | Meaning |
|---|---|---|
| `result.provisional` | bool \| null | `true`: pending officials' decisions; `false`: stated final; absent/null: not stated (every 1.2 file). |

- **G21** A stewards' change is a `correction` of each affected `result/<driver>`, keeping the fact's `t` (its
  publication time) and admitted from its own `kt`.
- **G22** The final status is a `correction` with `provisional: false`.
- **G23** The row's `result` carries `provisional` when present; otherwise unchanged.
- **G24** 1.2's historical rule for a result's `t` applies to batch adapters only.

---

## 6. Provenance and coverage

### 6.1 Capture mode (proposal J)

Manifest field **`provenance.capture`**: `batch` (or absent: every 1.2 file) or `live`.

| Value | `rx` | `kt` | Events stored as | Capture record |
|---|---|---|---|---|
| `batch` | `null` | none | `events.jsonl` (as 1.2), or `events.req.jsonl` if `requires` is non-empty (B5) | none |
| `live` | required | on every live-layer revision | `log.jsonl` (§3.3) | `capture.json` |

`provenance.mode` keeps its 1.2 meaning. An archived live session has `mode: "historical"`, `capture: "live"`;
a simulated feed through the relay has `mode: "simulated"`, `capture: "live"`.

### 6.2 The capture record `capture.json` [D7, approved; content revised]

Configuration, plus summaries that the audit re-derives from the log (§3.4). The ordered observations,
transitions and anchors live in the log, where offsets order them (L4); the record does not duplicate them.

| Field | Type | Purpose and meaning |
|---|---|---|
| `presentation_delay_ms` | int | D (K9). |
| `presentation_delay_basis` | object | How D was chosen (K17): `{method, percentile, streams, measured_on, note}`. |
| `server_clock` | object | `{kind: "monotonic, epoch-anchored", sync_interval_ms, discontinuity_tolerance_ms (Z)}` (§1.10). |
| `edge` | object | `{method: "windowed order statistic, clamped", window_ms (W), order (M), source}` (§1.4). |
| `pending` | object | `{timeout_ms (P_max), max_per_car (N_car), max_total (N_total)}` (§5.6). |
| `backfill` | object | `{timeout_ms (B_max), completeness: {<stream>: "<adapter specification reference>" or null}}` (§6.3, P5, §7.7). |
| `revisions` | object | Per stream: `{basis: "provider" \| "content" \| "arrival", rule, evidence}` (§2.6). |
| `grading` | object | Per stream: `{hold_ms (H), rules: "<document reference>"}` (§7). |
| `summary.epochs` | list | `{epoch, reason, from_offset, adjusted}` (§1.10). |
| `summary.upstream` | list | `{state, from_s, to_s, from_p, to_p}`; `from_p`, `to_p` are E at the ends. |
| `summary.edge` | object | Stalls, freezes, establishment moments, and how often o₍1₎ ≠ o₍M₎ (§1.4.5). |
| `summary.backfill` | list | From the `backfill` records, with recovered and unrecovered intervals (P5). |
| `summary.pending` | object | Counts by outcome and cause (§5.6). |
| `summary.on_time` | object | Per stream: on-time fraction and λ percentiles (K17; MZ). |
| `summary.finalisation` | list | From the `finalisation` records. |

The store reads only `presentation_delay_ms` and `summary.upstream`.

### 6.3 Coverage in snapshots

- **P1** A coverage hole is a `down` interval, or the gap between two epochs, mapped onto P as
  `[from_p, to_p)`: E at the drop (the epoch's last record) and E when it moves again.
- **P5 Recovery** (revised in 3.1). A terminal backfill outcome can make parts of a hole **recovered**, but only
  for a stream whose **completeness basis** is defined (§7.7): the adapter specification states, for that provider
  and stream, what a `completed` response and a `covered` interval assert, and that the assertion is backed by the
  provider's documented behaviour. With that basis: `completed` recovers the whole requested interval; `partial`
  exactly the intervals listed in `covered` (an empty list if the provider does not say which); `refused`,
  `unsupported` and `timed_out` nothing. A recovered interval may contain no data; only under such a basis is that
  **confirmed absence**, as batch would see it. **Without a defined completeness basis** (the capture record's
  `backfill.completeness` for the stream is null), no outcome recovers anything: `completed` and `covered` are
  recorded but are not treated as proof of completeness, and everything in the hole stays **unrecovered**. This is
  the position for every stream until the adapter specification (2E/2H) defines the basis. Everything else in a
  hole is **unrecovered**. A request with no terminal outcome within `B_max` of its
  `requested` record is recorded as `timed_out`; data arriving after that are late arrivals (Q10).
- **P2** In live captures, each stream's freshness entry carries `coverage: "hole"` (unrecovered at the reading's
  K) or `"covered"`. In as known, a recovery counts from the E at the `a` of the `backfill` record that states
  it. Omitted for batch [D14, approved].
- **P3** Bests keep 1.2's withholding; live captures add "coverage hole" to `withheld_because` when the missing
  lap lies in an unrecovered interval [D9, approved].

### 6.4 Expected rates and identity basis (proposals K and H)

| Field | Type | Purpose and meaning |
|---|---|---|
| `streams.<s>.expected_interval_ms` | int \| null | Nominal spacing of a sampled stream, documented or measured. |
| `streams.<s>.expected_interval_source` | string | Required with it. |
| `streams.race_control.id_basis` | `provider` \| `hash` | Whether message edits can be corrections. |

- **P4** `expected_interval_ms` is informative; 1.2 §6 thresholds are unchanged [D11, approved].

### 6.5 Missing data and confidence

No numeric confidence score (it would be an invented value). Uncertainty is represented only by explicit,
testable states:

| What is uncertain | Representation | New? |
|---|---|---|
| A value not given | `null` | 1.2 |
| A computed value | `derived` | 1.2 |
| A stream not present | `UNAVAILABLE` | 1.2 |
| A hole in the recording | `gap` (batch); `coverage: "hole"` (live) | P2 |
| A position's age | `fresh` / `delayed` / `lost` / `pit` | 1.2 |
| Bests not claimable | `bests.complete`, `withheld_because`, `laps_without_time` | 1.2 + P3 |
| A result not final | `result.provisional` | G21–G23 |
| Unverified provider colouring | `minisectors_verified` | 1.2 |
| A fact changed after it was shown | its revision history | V1 |
| Contradictory data | the fact withheld, conflict counted | V12 |
| A revision shown late | derivable: λ > D | K16, K17 |

### 6.6 Local time (proposal G)

`session.utc_offset_min` (int) and `session.utc_offset_source` (string, required with it). Informative.

---

## 7. Causal position grading

### 7.1 Definitions

- **Batch grading** (1.2 §8.4): the adapter's rules, some using the whole lap.
- **Causal grading**: each accept decision uses only provider messages the authority has accepted by the moment
  of decision; an emitted sample is never withdrawn in the live layer.
- **Hold H**: the grader's look-ahead on the provider axis: a decision for a sample at `t` may wait for evidence
  up to `t + H`.
- **Evidence interval** of a sample: the provider-time intervals that the batch rules consult for it (for
  example `[t, t + H]` and the lap's crossing window). **Evidence** is the data in it. Evidence is **timely** if it
  was accepted before the sample had to be decided under Q4, **delayed** otherwise.
- An evidence interval is **complete** when every part of it is either outside every hole or recovered (P5), and
  **incomplete** when any part is unrecovered. The evidence intervals themselves are not yet specified for any
  provider (§7.7); until they are, Q6 (a) cannot be applied and no grading implementation can be approved.

### 7.2 Obligations for live adapters (proposal L)

- **Q1** A live adapter MUST grade causally.
- **Q2** It MUST apply every batch rule whose evidence is timely, and MUST NOT accept a sample such a rule
  rejects.
- **Q3** A rejected sample is never shown and is reported with its reason (as 1.2).
- **Q4 Decide after the hold, not before.** A sample is decided once evidence up to `t + H` has been accepted,
  or once Q6 allows. It is emitted only then.
- **Q5 Faults found late.** When evidence of a fault arrives (for example a crossing that disagrees with the
  timing stream by more than 1 s), the grader stops accepting that car's samples until the fault is cleared by
  the rule that clears it in batch. Samples already shown stay shown in the live layer.
- **Q6 Holes** (revised) [D27, new]. If a sample's evidence interval meets a hole whose backfill outcome is not yet terminal,
  the sample is held until it is terminal (at the latest `timed_out`, P5). Then:
  - (a) **complete** evidence: the sample is decided by the batch rules with the data held. This is batch parity;
    recovered-empty intervals count as the absence batch would see.
  - (b) **incomplete** evidence: the sample **MUST NOT be accepted**. It is rejected with the reason of a batch
    rule that already rejects it on the evidence held, otherwise with `evidence_unrecovered`. It is never shown in
    the live layer; finalisation re-grades it with the provider's final data (M7).
  Missing evidence never becomes an accepted result.
- **Q7 Checks batch never makes** (narrowed). A check that the batch rules do not perform for a sample because of
  the sample's **class**, as the adapter's batch rules define it (for example no crossing check on lap 1 or on an
  out lap), is not performed causally either. This is the only exemption. It is parity, not leniency: it is
  decided by the lap's class, never by coverage, and missing evidence caused by a hole never exempts a sample from
  a check. (Revision 2 also listed "after a reconnection without backfill"; that was wrong, because batch would
  have had that evidence. Such samples fall under Q6 (b).)
- **Q8 Out-of-order samples.** A sample received after a later sample of the same car is graded with the
  evidence then accepted. It never changes a decision already emitted. If emitting it would create a
  same-`t` conflict with an emitted sample, it is rejected (`time_conflict`), not emitted (V16).
- **Q9 Timing revisions.** Decisions use the lap revisions admitted at decision time. A later correction of a
  lap's start does not retract emitted samples; finalisation re-grades.
- **Q10 Late backfill data.** Data arriving after a request timed out are accepted as late arrivals, but samples
  already rejected under Q6 (b) are not reconsidered in the live layer.
- **Q11 Session end.** At `close`, outstanding requests become `timed_out` and Q6 applies. The end of the session
  itself is not a hole: a sample whose evidence interval extends past the end is decided as batch decides it at the
  end of its data.

| Evidence interval | Backfill outcome for the parts in a hole | Decision |
|---|---|---|
| Outside every hole | — | Batch rules (Q2) |
| Meets a hole | Not yet terminal | Held (Q6) |
| Meets a hole | `completed` | Batch rules with the recovered data (Q6 a) |
| Meets a hole | `completed`, but the provider has no data there | Batch rules with that absence (Q6 a) |
| Meets a hole | `partial`; the parts it meets are all in `covered` | Batch rules (Q6 a) |
| Meets a hole | `partial`; some part it meets is not in `covered` | Rejected (Q6 b) |
| Meets a hole | `refused`, `unsupported`, `timed_out` | Rejected (Q6 b) |
| Any | A check the batch rules never make for this class | Not made (Q7) |

The rows `completed` and `partial` apply only to a stream with a defined completeness basis (P5, §7.7). Without
one, every case in which the evidence interval meets a hole is rejected once the outcome is terminal (Q6 b).

### 7.3 Holding and knowledge time

A held sample is accepted at `a` = its decision moment, with `kt = E(a)`; it is shown from `max(t, kt − D)`.
Whether that is on time is measured per sample (K16–K19), not assumed.

### 7.4 Measurable metrics

Measured privately and locally, by replaying held sessions' raw samples as simulated live feeds (invented
delivery models) through the causal grader and comparing with batch grading of the same samples. U: raw
samples; A_B, A_C: batch- and causally-accepted sets.

| # | Metric | Definition |
|---|---|---|
| M1 | Agreement | \|A_B ∩ A_C\| / \|A_B\|, per car and session. Not applicable when A_B is empty (MZ). |
| M2 | False acceptances | FA = A_C \ A_B, by batch reason and by evidence status (timely / delayed), as counts and time shown. |
| M3 | Over-rejections | OR = A_B \ A_C, by causal reason. |
| M4 | Display effect | At the 2.0 harness moments: cars whose map state or drawn x, y differ between batch (as finalised) and causal (as known); the largest difference in position age. |
| M5 | On-time rate | Fraction of A_C with λ ≤ D; λ percentiles (MZ). |
| M6 | Causality | On every prefix of the arrival sequence, no emitted decision changes, and the prefix output equals the full output restricted to samples emitted by then. |
| M7 | Finalisation exactness | After finalisation's full-rule re-grade, the as-finalised set equals A_B. |
| M8 | Hold latency | Distribution of `a − rx` for held samples (S, within one epoch). |
| M9 | Evidence losses | Samples rejected with `evidence_unrecovered`: count, time and the holes responsible. Part of M3, reported separately. |

- **MZ Empty denominators.** A ratio metric (M1, M5, and any per-car or per-session fraction in a report) whose
  denominator is empty is **not applicable**. It is reported as `null`, with `"status": "no_denominator"` and
  the denominator's count (0), never as 0 % or 100 %. What the numerator side contains is still reported: for M1
  with A_B empty, every causally accepted sample is a false acceptance and appears in M2. Aggregates are computed
  from pooled counts (the sum of numerators over the sum of denominators), which a not-applicable unit does not
  change; if the pooled denominator is also empty, the aggregate is not applicable. Where an average of per-unit
  ratios is shown, it excludes not-applicable units and states how many. Consumers MUST NOT substitute a number
  for `null`, and any criterion defined on a ratio MUST state how not-applicable units count (none of QC1–QC9 is
  defined on M1; the QC4 and QC5 thresholds, when set, must).

### 7.5 Acceptance criteria [D12, approved: numbers for QC4 and QC5 deferred to 2H evidence]

| # | Criterion | Status |
|---|---|---|
| **QC1** | No false acceptance whose batch evidence was **timely**, in any class. | Mandatory; zero. |
| **QC2** | Every false acceptance is **attributed**: its evidence was delayed (accepted after the sample was emitted), or it lies in a lap-scale fault episode found late (Q5). An unattributed FA fails. | Mandatory. |
| **QC3** | Lap-scale FA per episode is confined to samples from the last agreeing crossing to the evidence. | Mandatory. |
| **QC4** | Total attributed FA (count and time shown) | **No threshold yet.** Reported in 2H; JP sets the threshold on that evidence. |
| **QC5** | Over-rejection, including M9 | **No threshold yet.** Reported in 2H; JP sets it. |
| **QC6** | M6 causality. | Mandatory; 100 %. |
| **QC7** | M7 finalisation exactness. | Mandatory; exact. |
| **QC8** | Where in doubt the grader withholds (Q4, Q6, Q8). | Verified by QC1–QC3, QC9 and the boundary scenarios. |
| **QC9** (revised) | No sample whose evidence interval is incomplete is accepted in the live layer (Q6 b). Q7 is not an exception: it concerns checks batch never makes. | Mandatory; zero. |

### 7.6 Live versus historical processing

As finalised (after finalisation) uses batch grading (M7); as known uses causal grading. Their map difference is
exactly FA (retracted by finalisation) and OR (added by finalisation). Held batch sessions are not re-graded.

### 7.7 Dependency: the evidence specification (a condition for approving any grading implementation) [D27, R31-05]

Q2, Q6 and QC9 refer to "the intervals the batch rules consult". This draft does not define them for any
provider, and it does not invent them. The live adapter specification (2E/2H) MUST define, **for every batch
grading rule that needs evidence**:

| # | Item to define | Why Q6 needs it |
|---|---|---|
| EV1 | The evidence interval the rule requires, on the provider axis, as a function of the sample (and lap) | To decide whether a hole meets it |
| EV2 | Whether each boundary is inclusive or exclusive | A sample at a boundary must have one answer |
| EV3 | Which provider records establish coverage of the interval | Without them, "covered" has no content |
| EV4 | How missing or unavailable records are represented | To tell a gap from a record that says "nothing" |
| EV5 | How partial coverage is distinguished from complete coverage (the meaning of `completed` and of `covered`) | P5's completeness basis |
| EV6 | How confirmed absence (the provider has no such data) is distinguished from missing evidence | Recovered-empty parity (Q6 a) |

The OpenF1 batch rules of 1.2 §8 item 4 are the ones this applies to. What is known about each from 1.2, and what is
not yet defined:

| Batch rule (1.2 §8 item 4) | Evidence it needs | EV1–EV6 |
|---|---|---|
| Drop `0,0` samples | The sample alone | EV1 is the sample itself; no interval. The rest not needed. |
| Drop repeated x, y a car cannot have stayed at | Neighbouring samples of the same car | **Not defined**: how many neighbours, over what time |
| Drop isolated stray samples | Neighbouring samples of the same car | **Not defined** |
| Reject whole laps whose timing-line crossing disagrees with the timing stream by more than 1 s beyond the sample spacing | The lap's samples around the crossing, and the lap's start from the timing stream | **Not defined**: the crossing window, the boundaries, and which records show it is covered |
| Exemptions: lap 1, pit-out laps, laps starting in the pit lane, laps starting during a red flag or within 5 minutes of the resumption | The lap's class (Q7) | The class inputs (pit-lane visits, red-flag periods) are themselves evidence with intervals: **not defined** |

Until EV1–EV6 are defined, with evidence, for a rule: that rule's evidence is treated as **incomplete** whenever it
meets a hole (Q6 b), no `covered` interval or `completed` outcome counts as proof of completeness (P5), and **no
implementation of causal grading may be approved**. This is a condition on D27, not a gap in it.

---

## 8. Backward compatibility and version safety

### 8.1 Every 1.2 file is a valid 1.3 file

| 1.3 element | On a 1.2 file | Result |
|---|---|---|
| `provenance.capture` | absent | `batch`. |
| `requires` | absent | Empty: no feature required. |
| `kt`, `amend`, `layer` | absent | K7; `correction` meaning for rev ≥ 1 (none held); live layer. |
| New kinds | none | G4, G8–G9, G12, G16–G17 reduce to 1.2. Rows: every manifest car is active at every T, as today. |
| `result.provisional` | absent | Row unchanged. |
| Conflicts | none (ids unique, V-5) | V12 never fires. |
| Pending | batch has none (G32) | — |
| Snapshot additions | omitted for batch (D14) | Byte-identical snapshots. |

- **B1** For every held session and every T, the 1.3 store's snapshot in both readings MUST equal the 1.2 store's
  canonically: zero differences in the 2.0 harness, same digests as the frozen baseline.
- **B2** Packages of sessions with empty `requires` are unchanged (`PACK_VERSION` 1).

### 8.2 Fail-closed safeguard for unsupported versions [D20, revised]

- **B3 Must-understand features.** New manifest field **`requires`**: the list of features a reader must
  implement to present the session correctly. Defined names: `knowledge_time`, `revisions` (update, correction,
  retraction, conflict and selection), `entry_changes`, `schedule_changes`, `pit_entry`, `session_clock`,
  `provisional_results`. A session MUST list every feature it uses. A live capture always lists
  `knowledge_time` and `revisions`.
- **B4 Reader rule.** A 1.3 or later reader MUST refuse to open a session (no partial display, a stated error)
  whose `jpsf` major it does not support, or whose `requires` names any feature it does not implement. A higher
  minor version with no unknown required feature is opened, ignoring unknown kinds and fields (1.2 §9).
- **B5 Storage that old code cannot open.** A session with a non-empty `requires` MUST NOT store its events as
  `events.jsonl`: live captures use `log.jsonl` (§3.3), batch sessions use `events.req.jsonl`. Its packages MUST
  use `PACK_VERSION` 2 or higher.
- **B6 Effect on the 1.2 code that exists today** (read from the source, not assumed):

| 1.2 code path | Given a session with non-empty `requires` | Fails closed? |
|---|---|---|
| `ReplaySource.open` (`src/replay.mjs`, the app's only loader) | Package version 2 | **Yes**: throws `Unsupported package version 2`. |
| `build_pack.mjs`, `derive_locations.mjs` | Directory without `events.jsonl` | **Yes**: the file read fails. |
| `SessionStore` fed `log.jsonl` records | Records have no `id`, `kind`, `t` | **Yes**: every record is rejected (`id missing`). Nothing is shown. |
| `validateManifest` | `jpsf: "1.3"` (major 1) | **No**: accepted. The manifest alone is not a safeguard. |
| `SessionStore` fed the unwrapped events of a live capture by code written for the purpose | Events valid in 1.2 | **No** (residual risk LM4). No such code exists; writing it means deliberately unwrapping the log. Closing it would require a major version (D20's alternative). |

- **B7** The Live Transport document (D15) carries its own version handshake; a viewer refuses an unsupported
  protocol or `requires` before showing anything.

### 8.3 Versioning

1.3 is a minor version under 1.2 §9: additions only. Two deliberate semantic refinements of 1.2 behaviour, both
for situations no held session contains, are declared: conflict withholding (§2.2) instead of first arrival,
and `requires` with fail-closed storage (§8.2).

---

## 9. Worked timelines

Common model (all invented): cars 7 (`AAA`) and 8 (`BBB`). One epoch unless stated. Server clock 2.0 s ahead of
the provider clock, no drift. Heartbeats every 1 000 ms, each arriving 0.4 s after sending, so every apparent
offset is 2 400; with W = 60 000 ms and M = 2, once established `E(s) = s − 2 400` (the edge lags the provider
by 0.4 s). A fact at provider time p reaches the feed 0.4 s later and arrives 0.4 s after that:
`rx = p + 2 800`, and with no hold `a = rx`, so `kt = E(a) = p + 400`. **D = 3 000 ms is illustrative, not a
proposal**, as are the other parameters used below. The upstream is connected from provider-equivalent
t₀ − 3 600 000. Times are offsets from t₀. The invented provider has a `provider` revision basis (§2.6) for laps,
results and race control, except in §9.10 B, which shows the `arrival` basis, and a defined completeness basis
(P5, §7.7) for backfilled positions, used in §9.3. Both are invented for the examples; neither is a claim about a
real provider.

### 9.1 A lap known sector by sector (updates, on time)

Car 7, lap 12: start +60 000; sectors 30.1, 31.2, 29.4 s; lap 90.7 s.

| rev | amend | τ (P) | `rx` = `a` (S) | `kt` (P) | λ | data |
|---|---|---|---|---|---|---|
| 0 | — | +60 000 | +62 800 | +60 400 | 400 | [–, –, –] |
| 1 | update | +90 100 | +92 900 | +90 500 | 400 | [30.1, –, –] |
| 2 | update | +121 300 | +124 100 | +121 700 | 400 | [30.1, 31.2, –] |
| 3 | update | +150 700 | +153 500 | +151 100 | 400 | [30.1, 31.2, 29.4], 90.7 |

Log record for revision 1:

```json
{ "offset": 1207, "a": 1900000092900, "type": "event",
  "event": { "id": "lap/7/12", "kind": "lap", "t": 1900000060000, "rx": 1900000092900,
             "kt": 1900000090500, "driver": 7, "rev": 1, "amend": "update",
             "data": { "lap": 12, "time_s": null, "sectors_s": [30.1, null, null], "pit_out": false } } }
```

| Cursor T | K = T + D | Selected (AK) | Sector 1 | Sector 2 | Lap time | AF |
|---|---|---|---|---|---|---|
| +60 000 | +63 000 | rev 0 | pending | pending | – | same |
| +90 100 | +93 100 | rev 1 | **30.1** | pending | – | same |
| +121 300 | +124 300 | rev 2 | 30.1 | **31.2** | – | same |
| +150 700 | +153 700 | rev 3 | 30.1 | 31.2 | **90.7** | same |

Every λ ≤ D, so AK and AF coincide (R4 has nothing to explain). With D = 300 ms, at T = +90 100 AK would select
rev 0 (kt +90 500 > K +90 400) and show sector 1 only from T = +90 200 = kt − D: a late update.

### 9.2 A result corrected by the stewards

| Revision | t | `a` (S) | `kt` | data |
|---|---|---|---|---|
| `result/7` rev 0 | +7 230 000 | +7 232 800 | +7 230 400 | P1, provisional |
| `result/8` rev 0 | +7 230 000 | +7 232 800 | +7 230 400 | P2, provisional |
| `result/7` rev 1, correction | +7 230 000 | +7 802 800 | +7 800 400 | P2, provisional |
| `result/8` rev 1, correction | +7 230 000 | +7 802 800 | +7 800 400 | P1, provisional |

The corrections supersede by `rev` (rule 1). τ of each correction is +7 230 000 (the value it changes is
revealed from the result's `t`), so λ = 570 400: a late correction.

| Cursor T | AK (K = T + 3 000) | AF |
|---|---|---|
| +7 229 000 | none | none (t not reached) |
| +7 230 000 | 7 first, 8 second | 8 first, 7 second |
| +7 797 400 | 8 first, 7 second (kt ≤ K) | 8 first, 7 second |

### 9.3 An outage with backfill

Log excerpt (offsets invented; the earlier heartbeats in the window also have o = 2 400):

```json
{ "offset": 41210, "a": 1900003002350, "type": "clock", "clock": { "p": 1900002999950, "source": "heartbeat" } }
{ "offset": 41211, "a": 1900003002400, "type": "upstream", "upstream": { "state": "down" } }
{ "offset": 41212, "a": 1900003047400, "type": "upstream", "upstream": { "state": "connected" } }
{ "offset": 41213, "a": 1900003047400, "type": "clock", "clock": { "p": 1900003045000, "source": "heartbeat" } }
{ "offset": 41214, "a": 1900003048400, "type": "clock", "clock": { "p": 1900003046000, "source": "heartbeat" } }
{ "offset": 41215, "a": 1900003048500, "type": "backfill",
  "backfill": { "request": 17, "from_p": 1900003000000, "to_p": 1900003046000, "streams": ["positions"],
                "state": "requested", "covered": null } }
{ "offset": 41390, "a": 1900003049400, "type": "backfill",
  "backfill": { "request": 17, "from_p": 1900003000000, "to_p": 1900003046000, "streams": ["positions"],
                "state": "completed", "covered": null } }
{ "offset": 41391, "a": 1900003049400, "type": "event",
  "event": { "id": "position/7/1900003020000", "kind": "position", "t": 1900003020000, "rx": 1900003049300,
             "kt": 1900003047000, "driver": 7, "data": { "x": 1200, "y": -340, "z": null } } }
```

(Records 41216–41389, live records after the reconnection, are not shown.)

Checks: at the drop (41211) E = 1900003000000 and is frozen (E4). At 41212 the window is reset (E7). Record 41213
is one observation, fewer than M = 2, so E stays frozen (E8). Record 41214 completes the window: o₍2₎ = 2 400 and E
jumps to 1900003046000, which is the hole's end (P1). The backfilled sample's evidence interval
`[t, t + 2 000]` lies in the hole, so the grader held it until the `completed` record (Q6); it is then decided as
batch would decide it (Q6 a) and accepted after that record, at `a` 1900003049400, with
`kt = a − 2 400 = 1900003047000` (L4). λ = 27 000.

| Server moment | E | Live cursor C | Live view |
|---|---|---|---|
| before the drop | +3 000 000 | +2 997 000 | normal |
| outage | frozen at +3 000 000 | frozen at +2 997 000 | frozen; "upstream down" |
| reconnection, first observation | +3 000 000 (E8) | +2 997 000 | frozen; "waiting for clock" |
| second observation | +3 046 000 | +3 043 000 | car 7 `lost` |
| backfill accepted | +3 047 000 | +3 044 000 | car 7 `fresh` |

| Cursor T | AK | AF |
|---|---|---|
| +3 005 000 | car 7 `delayed` (last sample about 5 s old), `coverage: "hole"` | `fresh`, `covered` |
| +3 020 000 | `lost`, `hole` | `fresh`, `covered` |
| +3 043 000 | `lost` (backfill kt +3 047 000 > K +3 046 000), `hole` | `fresh`, `covered` |
| +3 044 000 | `fresh`, `covered` (the recovery is known from E(+3 049 400 S) = +3 047 000 ≤ K) | `fresh`, `covered` |

The live view displayed cursors up to +2 997 000, then from +3 043 000: R1 applies at those. AK between them
shows what the engine held at those cursors, which the live view skipped; the log explains it. Had the request
ended `refused`, `unsupported` or `timed_out`, the hole would stay unrecovered, the backfilled sample would not
exist, and samples before the drop whose evidence interval reaches into the hole would be rejected
(`evidence_unrecovered`, Q6 b), never accepted by default.

### 9.4 Pit entry before the exit is known

| Event | t | `kt` |
|---|---|---|
| `pit_entry/8/1900001800000` | +1 800 000 | +1 800 400 |
| `pit/8/1900001822500` (`entry_t` +1 800 000, `exit_t` +1 822 500, `lane_s` 22.5) | +1 822 500 | +1 822 900 |

| Cursor T | AK with `pit_entry` | AK without it | AF |
|---|---|---|---|
| +1 800 000 | in the pit lane | on track | in the pit lane |
| +1 819 900 | in the pit lane | in the pit lane from here (kt − D) | in the pit lane |
| +1 822 500 | stop completed | stop completed | stop completed |

Without `pit_entry`, as known could show the car in the pit lane only for the last 2.6 s of its 22.5 s transit.

### 9.5 A race-control message edited, then withdrawn (provider ids)

| rev | amend | t | `kt` | message |
|---|---|---|---|---|
| 0 | — | +2 400 000 | +2 400 400 | `CAR 8 (BBB) NOTED - INVENTED INCIDENT AT INVENTED TURN 2` |
| 1 | correction | +2 400 000 | +2 430 400 | `CAR 8 (BBB) NOTED - INVENTED INCIDENT AT INVENTED TURN 3` |
| 2 | retraction | +2 400 000 | +2 460 400 | (`data: {}`) |

| Cursor T | AK | AF |
|---|---|---|
| +2 400 000 | "TURN 2" | absent |
| +2 427 400 | "TURN 3" | absent |
| +2 457 400 | absent [D19, approved] | absent |

### 9.6 A substitution that deactivates the replaced car, and a corrected colour

Twenty minutes before the scheduled start, car 38 (`CCC`, invented) replaces car 8.

```json
{ "id": "entry/38/1899998800000", "kind": "entry", "t": 1899998800000, "rx": 1899998802800,
  "kt": 1899998800400, "driver": 38,
  "data": { "action": "add", "code": "CCC", "first_name": "Casey", "last_name": "Invented",
            "team": "Example Racing", "colour": "#3366CC", "replaces": 8, "reason": null } }
{ "id": "entry/7/1899978400000", "kind": "entry", "t": 1899978400000, "rx": 1900000902800,
  "kt": 1900000900400, "driver": 7, "data": { "action": "update", "colour": "#CC6633" } }
```

| Cursor T | AK entry list | AF entry list |
|---|---|---|
| before t₀ − 1 200 000 | 7, 8 | 7, 8 |
| from t₀ − 1 200 000 | 7, **38** (8 withdrawn by `replaces`; it has no facts, so no row) | 7, 38 |

The substitution is on time (λ = 400 ≤ D: admitted from kt − D = t₀ − 1 202 600, revealed from its `t`), so the
readings agree. §9.7 shows the same substitution arriving late.

Car 7's colour: AF shows the corrected colour at every T (the update's `t` is the window start); AK from
T = +897 400. If the provider later sent a fact for car 8 dated after the substitution, the authority would hold
it pending (G19) and, with no reactivation, expire it with cause `timeout` (G30).

### 9.7 A car's events before its entry (pending)

A variant of §9.6: the entry for car 38 is published at t₀ − 1 200 000 but reaches us late, at rx = +68 000. Car
38's lap 1 starts at +60 000 and its first revision arrives at rx = +62 800. Illustrative `P_max` = 30 000 ms.

```json
{ "offset": 5002, "a": 1900000062800, "type": "pending",
  "pending": { "id": "lap/38/1", "rev": 0, "rx": 1900000062800, "kind": "lap", "driver": 38,
               "t": 1900000060000, "reasons": ["car_not_entered"],
               "sig": "<SHA-256 of the revision's 1.2 signature, 64 hexadecimal characters>" } }
```

| Log | `a` (S) | Record | `kt` |
|---|---|---|---|
| 5002 | +62 800 | `pending` (above); deadline `rx + P_max` = +92 800 | — |
| 5017 | +68 000 | `event`: `entry/38/…` add (activates car 38 from t₀ − 1 200 000) | +65 600 |
| 5018 | +68 000 | `event`: `lap/38/1` rev 0, released (G25: +68 000 is before the deadline) | +65 600 |

λ of the lap start = 65 600 − 60 000 = 5 600 > D: late, because it waited 5.2 s for its entry. AK shows car 38
and its lap from T = +62 600 (kt − D); AF shows the lap from +60 000 and the car from t₀ − 1 200 000. Had the entry
not arrived before +92 800, the first record at or after +92 800 would have been preceded by a `pending_expired`
record for `lap/38/1` with cause `timeout` (G36), and the lap would never be shown except by finalisation (G34).
An entry accepted at exactly +92 800 would be too late: expiry wins (G36).

### 9.8 A delayed start and a shortened race

| Event | t | data |
|---|---|---|
| `schedule/start//1899999700000` | t₀ − 300 000 | `start` → t₀ + 1 800 000, reason "DELAYED - INVENTED WEATHER" |
| `schedule/laps//1900005400000` | +5 400 000 | `laps` → 44 (manifest 50), reason "RACE DISTANCE REDUCED - INVENTED" |

Lap total 50 for T < +5 400 000 and 44 from then, in both readings once admitted.

### 9.9 A provider clock through a red flag

| `session_clock` t | running | remaining_s |
|---|---|---|
| +0 | true | 1 080.0 |
| +468 000 | false | 612.0 |
| +1 368 000 | true | 612.0 |

T = +300 000: 780 s. T = +900 000: 612 s. T = +1 668 000: 312 s. Basis `provider_clock`.

### 9.10 Conflicts and arrival order

**A. A conflict received in opposite orders.** After an outage, one backfill response (a single provider
message, received at rx = +502 800) contains lap 40 of car 7 (t = +400 000) twice, as `rev` 0 with different
content: A (sector 2 31.0 s, lap 90.0 s) and B (31.1 s, 90.1 s). Identity and ordering metadata are identical
(`id`, `rev`, `rx`): a conflict. The authority accepts the response's items one after another; 150 ms of
processing separates the two.

| | First accepted | `a`, `kt` | Second accepted | `a`, `kt` |
|---|---|---|---|---|
| History 1 | A | +502 800, +500 400 | B | +502 950, +500 550 |
| History 2 (items in the other order) | B | +502 800, +500 400 | A | +502 950, +500 550 |

| Cursor T (AK, K = T + 3 000) | History 1 | History 2 | AF, both |
|---|---|---|---|
| before +497 400 | lap 40 absent (hole) | lap 40 absent (hole) | withheld |
| +497 400 to +497 550 | A: 31.0, 90.0 | B: 31.1, 90.1 | withheld |
| from +497 550 | withheld (conflict) | withheld (conflict) | withheld |
| after a rev 1 (kt k₁) | rev 1 from T = k₁ − D | the same | rev 1 |

The three guarantees, separately:

1. **Deterministic selection (V6, R8a).** Replaying history 1's log in any ingestion order reproduces history 1's
   snapshots exactly; likewise history 2's.
2. **Live histories differ (V17, R8c).** The two as-known histories differ at cursors +497 400 to +497 550: each
   showed the value it received first. Neither is wrong; each is what was known then.
3. **The final outcome is the same (V18, R8b).** From +497 550 in as known, and at every T in as finalised, both
   withhold lap 40 until a revision supersedes both; car 7's bests are withheld with the reason "car 7 lap 40
   conflicted".

In history 1, τ(A) = +400 000 (its first reveal) and τ(B) = +400 000 (the withholding removes the whole lap from
its start): λ = 100 400 and 100 550.

**B. The declared dependence: rule 2.** A provider re-publishes lap 41 of car 7 without a version number: C1
(lap 91.2 s) sent at provider time +600 000, C2 (91.3 s) at +600 500. This stream's basis is `arrival` (§2.6), so both carry the fact's first `rev`, 0.

| | Receipts | Final (rule 2: later `rx` supersedes at equal `rev`) |
|---|---|---|
| History 1 | C1 rx +602 800, C2 rx +603 300 | C2: 91.3 |
| History 2 (C1 delayed in the network) | C2 rx +603 300, C1 rx +603 800 | C1: 91.2 |

The same provider messages give different final outcomes: V18 (1), declared, not hidden [D25]. Under a `provider`
basis (§2.6), C2 would carry the higher `rev` and be final in both histories; an adapter may use that basis only
with evidence that the provider's versions order its statements (V19, V20).

### 9.11 A held sample, and a fault found late

H = 2 000 ms. A sample of car 7 at +4 000 000 is decided once evidence to +4 002 000 is accepted: `a` =
+4 004 800, kt = +4 002 400, λ = 2 400 ≤ D, shown from T = +4 000 000. (λ includes the hold; with H = 3 000 this
sample would be late.)

At the lap start +4 090 000 the crossing disagrees with timing by 1.6 s. Batch rejects +4 000 000 to +4 180 000.
Causally, +4 000 000 to +4 090 000 were already shown: false acceptances, attributed (the evidence arrived after
they were emitted, QC2) and confined to one episode (QC3). Finalisation retracts them (M7).

### 9.12 A correction that changes the event time

Continuing §9.1. Long after lap 12 ended, the provider corrects it: the lap started at +59 800, not +60 000,
sector 1 was 30.3 s and the lap 90.9 s. Sector 2, sector 3 and the lap's end are unchanged
(59 800 + 30 300 = 90 100; 90 100 + 31 200 = 121 300; 59 800 + 90 900 = 150 700). `lap/7/12` has no time in its id,
so this is a correction of the same fact (V4, V9).

```json
{ "offset": 1391, "a": 1900000162800, "type": "event",
  "event": { "id": "lap/7/12", "kind": "lap", "t": 1900000059800, "rx": 1900000162800,
             "kt": 1900000160400, "driver": 7, "rev": 4, "amend": "correction",
             "data": { "lap": 12, "time_s": 90.9, "sectors_s": [30.3, 31.2, 29.4], "pit_out": false } } }
```

Before: rev 3 (start +60 000, sector 1 30.1, lap 90.7). After: rev 4. The views first differ at +59 800: under rev 4
lap 12 is in progress from +59 800; under rev 3 it has not started. So **τ = +59 800** (K16) and
`λ = kt − τ = 160 400 − 59 800 = 100 600`: late. The later differences (sector 1's value from +90 100, the lap time
from +150 700) do not change τ.

| Cursor T | AK (admitted from T = kt − D = +157 400) | AF |
|---|---|---|
| +59 900 | lap 12 not started (rev 3) | lap 12 in progress, started +59 800 |
| +95 000 | sector 1 30.1 | sector 1 30.3 |
| +155 000 | lap 90.7 | lap 90.9 |
| from +157 400 | start +59 800, sector 1 30.3, lap 90.9; lap 12 sorts at +59 800 | the same |

Before the correction is known (T < +157 400), as known keeps rev 3's view at every cursor, including
+59 800 to +60 000; after, it uses rev 4's view at every cursor from +157 400 on. As finalised uses rev 4 at every
T. The provider would normally also correct the end of lap 11; that is a separate fact with its own τ.

---

## 10. Ambiguities, assumptions and limitations

### 10.1 Ambiguities resolved

| # | Ambiguity | Resolution |
|---|---|---|
| AM1 | "Knowable to the engine": authority or viewer? | Authority, at acceptance (K3, K4). |
| AM2 | Knowledge time on which axis? | Provider, through E (K1, §1.5). |
| AM3 | Does a correction move a fact's event time? | No, unless it corrects `t` (V4, G21). |
| AM4 | A null in a growing fact: "not yet" or "never"? | Unknown; completion state distinguishes (G1). |
| AM5 | A car retiring in the pit lane. | In the pit lane until its result (G5). |
| AM6 | Revisions after the session. | Finalisation (R7). |
| AM7 | A wrong manifest value. | `entry` update from the window start (G18). |
| AM8 | What a live view "showed" at a cursor value held for a while. | The last state at that value (K11, R1). |
| AM9 | Lateness of an update whose event time is the lap start. | Measured from information time τ (K16). |
| AM10 | Revisions before the edge exists. | Pending until the window first holds M observations (K6, E10). |
| AM11 | Whether `replaces` removes the replaced car. | Yes, as a withdrawal at the same `t` (G28). |
| AM12 | Information time of a correction that changes `t`. | The earliest cursor at which the fact's display changes (K16, §9.12). |
| AM13 | Which pending revision is processed first; equal `rx`. | Pending-record offset order (G35). |
| AM14 | Release and expiry at the same moment. | Expiry wins (G36). |
| AM15 | A ratio metric with an empty denominator. | Not applicable, `null` (MZ). |
| AM16 | Evidence partly recovered by a backfill. | Incomplete: the sample is never accepted (Q6 b). |
| AM17 | Whether S continues across a restart. | No: a new epoch, and no S arithmetic across epochs (K20, K22). |
| AM18 | "Order independence". | Three separate statements: V6 (guaranteed), V17 (not), V18 (with two declared exceptions). |
| AM19 | What a duplicate is. | Same `id`, `rev`, `rx` and signature (§2.2); dropped on arrival, including against the pending set (G40). |
| AM20 | Where `rev` may come from. | A declared revision basis; never arrival order or adapter counters (§2.6, V19). |
| AM21 | Whether `completed` or `covered` proves completeness. | Only under a completeness basis defined by the adapter specification (P5, §7.7). |

### 10.2 Assumptions

| # | Assumption | If false |
|---|---|---|
| A1 | One provider reference clock for `t` (K2). | Other clocks are graded; no JPSF change. |
| A2 | The authority host's monotonic clock is never stepped, and runs close to real time over a session (K15). | A jump larger than Z is detected within one sync interval (K24); smaller rate errors scale S durations slightly (freshness, `P_max`) and are visible in δ. |
| A3 | Between steps, the provider clock's rate is within `[1 − ρ_max, 1 + ρ_max]` of S. | raw's error grows with the actual rate difference times W; non-optimism may fail. |
| A3b | Provider clock steps may occur. | — (their effect is bounded: Theorem 3). |
| A4 | Schedule changes stay within scheduled ± 6 h. | Events beyond are rejected and reported. |
| A5 | Facts can be given stable ids. | Duplicates after reconnection. |
| A6 | No provider chosen; D, W, M, H, `P_max`, `N_car`, `N_total`, `B_max`, Z and the sync interval are measured later. | — |
| A7 | One viewer; multi-viewer capable. | — |
| A8 | A car number identifies one driver per session. | Names changed by `update`. |
| A9 | In every window (s − W, s] at most M − 1 observations are faulty: a stamp ahead of the provider's clock, or a delay below d*. | If only delays fail: raw ahead by at most ρ_max·W. If M or more leads are positive: ahead by up to the M-th largest lead plus ρ_max·W (Theorem 1); not detectable (LM9). |
| A10 | The delay threshold `d* = ρ_max·W/(1 − ρ_max)` (a definition used by A9, not a separate assumption). | — (see A9). |
| A11 | One writer appends to the canonical log and reads the clock under the same serialisation as the append. | L1 could fail; the audit detects it. |
| A12 | `rx` is taken at receipt by the authority or a connector sharing its epoch clock (K23). | Delays are misattributed; not detectable in the log (LM10). |

### 10.3 Limitations (not resolved by this draft)

| # | Limitation |
|---|---|
| LM1 | The absolute lag of E behind the provider is not observable from the feed (§1.4.5). |
| LM2 | D gives no on-time guarantee; only measured rates (K17). |
| LM3 | Causal grading cannot avoid false acceptances whose evidence arrives later (QC2); it can only attribute and bound them. |
| LM4 | A 1.2 store fed the unwrapped events of a live capture by purpose-written code would misread it (B6). |
| LM5 | Pending expiry and refusal (G30, G37) lose revisions whose entry arrives too late or beyond the bounds; only finalisation can recover them, and the capture cannot reconstruct them (G39). |
| LM6 | Conflict withholding (V12) can hide a fact until the provider supersedes it. |
| LM7 | The estimator's parameters, the pending bounds and the backfill timeout are unmeasured until a provider is chosen. |
| LM8 | Rule 2 makes the final outcome depend on arrival order for streams with the `arrival` revision basis, which is every stream until the adapter specification establishes another (V18, §2.6, D25). |
| LM9 | A provider whose clock stamps are ahead in M or more observations of one window cannot be detected from the feed; E follows it. |
| LM10 | The audit proves consistency: every `kt` follows from the recorded inputs. It cannot verify the monotonic clock between `server_clock` records (beyond Z), that `rx` was taken at receipt, or any provider-side quantity (§3.5). |
| LM11 | A backward provider clock step makes E optimistic for a bounded time (Theorem 3) and makes later event times smaller than earlier ones; JPSF does not re-time (K2). |
| LM12 | A new epoch costs a re-establishment (M observations), the expiry of every pending revision and the loss of grading holds. A step of the host's UTC clock triggers one unnecessarily (K24). |
| LM13 | Samples whose evidence is unrecovered are rejected in the live layer (QC9): coverage holes cost displayed positions until finalisation (M9). |
| LM14 | The log has no integrity protection: a consistent rewrite of the log passes the audit, and truncation after a complete record is indistinguishable from an ended capture (§3.5). |
| LM15 | Until the adapter specification defines the evidence intervals and completeness bases (§7.7), every hole that meets a sample's evidence rejects the sample, and causal grading cannot be approved for implementation. |
| LM16 | A stop of the monotonic clock, or a change of δ below Z, is not detected until the next `server_clock` record, or at all; records in that stretch carry S values off by up to the stop (§1.10). |

---

## 11. Index of proposed fields and records

| Where | Field or record | Purpose | Defined in |
|---|---|---|---|
| Envelope | `kt` | Knowledge time, set by the authority | §1.5, L4 |
| Envelope | `amend` | update, correction, retraction | §2.1 |
| Envelope | `layer` | Finalisation revisions | §4.3 |
| Kind | `pit_entry` (`lap`) | Car in the pit lane before its exit is known | §5.2 |
| Kind | `session_clock` (`segment`, `remaining_s`, `running`) | Official clock | §5.3 |
| Kind | `schedule` (`item`, `segment`, `value`, `reason`) | Changed scheduled value | §5.4 |
| Kind | `entry` (`action` add/withdraw/update, driver fields, `replaces`, `reason`) | Active entry list | §5.5 |
| `result` | `provisional` | Final or not | §5.7 |
| Manifest | `provenance.capture` | Batch or live | §6.1 |
| Manifest | `requires` | Must-understand features | §8.2 |
| Manifest | `session.utc_offset_min`, `utc_offset_source` | Local time | §6.6 |
| Manifest | `streams.<s>.expected_interval_ms`, `expected_interval_source` | Nominal rates | §6.4 |
| Manifest | `streams.race_control.id_basis` | Whether edits are corrections | §6.4 |
| Log | `open`, `epoch` (with `anchor {m, utc, s, adjusted, utc_source}`) | Epochs and the monotonic-to-S mapping | §1.10, §3.2 |
| Log | `server_clock {m, utc}` | Periodic clock check | K24, §3.2 |
| Log | `clock {p, source}`, `upstream {state}` | Inputs to E | §1.4, §3.2 |
| Log | `event {event}` | Accepted revision and its `a` | L3 |
| Log | `pending {id, rev, rx, kind, driver, t, reasons, sig}`, `pending_expired {id, rev, rx, sig, cause: timeout \| epoch_end \| close}`, `pending_refused {…, cause: bound_car \| bound_total}` | Pending set, outcomes | §5.6, §3.2 |
| Log | `backfill {request, from_p, to_p, streams, state, covered}` | Backfill requests and outcomes | P5, §3.2 |
| Log | `close`, `finalisation {method, inputs}` | End of the live layer; finalisation passes | §4.3 |
| Files | `log.jsonl`, `capture.json`, `events.req.jsonl` | Live captures; batch with required features | §3.3, §6, B5 |
| Capture record | `presentation_delay_ms`, `presentation_delay_basis`, `server_clock`, `edge` (`window_ms`, `order`), `pending`, `backfill` (`timeout_ms`, `completeness`), `revisions`, `grading`, `summary.*` | Configuration and re-derivable summaries | §6.2, §2.6, §7.7 |
| Package | `PACK_VERSION` 2 for non-empty `requires` | Fail closed in old readers | B5 |
| Snapshot (live captures only) | `freshness.<s>.coverage`, `clock.limit_remaining_s`, the reading and K | Holes, time limits, reading shown | §6.3, G11, D14 |
| Metrics | `null` with `status: "no_denominator"` | Not-applicable ratios | MZ |

### Rule index

K1–K24 time (K15, K20–K24 server-clock epochs; K16 information time); E1–E11 edge (E1 causal, E2 monotone,
E3 shape, E4 freeze, E5 recorded, E6 not optimistic, conditional, E7 reset, E8 stall, E9 withdrawn in revision 3,
E10 establishment, E11 order statistic); Theorems 1–4 (§1.4.3); V1–V21 revisions (V6 deterministic selection,
V17 live histories, V18 final outcome, V19–V21 revision basis); L1–L8 log (§3.5 audit reach); R1–R7, R8a–R8c readings; F1–F4 finalisation; G1–G39 growing
facts, entries and pending (G35–G41 order, precedence, bounds, outcomes, retention, duplicates, bound order); P1–P5
coverage; Q1–Q11 grading obligations; EV1–EV6 evidence specification (§7.7); M1–M9 and MZ metrics; QC1–QC9 criteria; B1–B7 compatibility.
