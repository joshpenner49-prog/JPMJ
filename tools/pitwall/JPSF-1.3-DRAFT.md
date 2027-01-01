# JP Session Format (JPSF) 1.3: DRAFT specification for review

> **Status: DRAFT. Not approved. Not in force.**
> `JPSF.md` (version 1.2) remains the only specification in force. Nothing in this document is
> implemented: no source, adapter, data format, validator or test has been changed. Changes to
> `JPSF.md`, the validator and the store begin only after JP approves this text. Phase 2B has not begun.
>
> The companion document `JPSF-1.3-REVIEW.md` holds the traceability to the approved Phase 2 plan, the
> effect of each change on the existing engine, the outstanding decisions and the proposed validation
> strategy. This document is the specification only; it contains no implementation plan.

All examples are invented: no real session, driver, time or message. Times in examples are written as
offsets from an invented origin **t₀ = 1 900 000 000 000 ms**; JSON examples give the full integers.

---

## 0. How to read this draft

### 0.1 Conventions

- **MUST**, **MUST NOT**, **SHOULD** and **MAY** are requirements on adapters, the session authority or the
  store, as named in each rule.
- "**1.2**" means `JPSF.md` as it stands. A 1.3 rule that says "as 1.2" changes nothing.
- Every rule is numbered (`K3`, `R2`…) so the review and, later, tests can cite it.
- Items marked **[Decision Dn]** depend on an outstanding decision listed in `JPSF-1.3-REVIEW.md` §3.
  The text shows the recommended option; the alternative is stated there.

### 0.2 Roles

| Role | What it is | Exists today? |
|---|---|---|
| **Provider** | The source of facts (not chosen; no live provider is connected). | Historical only |
| **Adapter** | Translates provider data to JPSF. *Batch* adapters read finished sessions; *live* adapters are streaming. | Batch (Python) only |
| **Session authority** | The one server-side `SessionStore` for a live session. It accepts revisions, assigns knowledge time and writes the canonical log. It is "the engine" in the definition of knowledge time. | No |
| **Store** | `SessionStore`: the same code in the authority and in each browser. | Yes |
| **Viewer** | A browser showing snapshots. Never authoritative. | Yes (replay) |

### 0.3 Scope

In scope: the data model for knowledge time, clock mapping, the two readings, revisions, growing facts,
provenance and coverage, causal position grading criteria and backward compatibility.

Not in scope, and deliberately left out:
- The **JPSF Live Transport** protocol (offsets, keyframe delivery, clock messages, resumption). It is a
  separate document [Decision D15]. This draft states only what JPSF needs from it.
- Interface design (how a correction or a coverage hole is drawn). That is Phase 2F.
- Any provider, connector, hosting or deployment.
- Performance work (Phase 2C).

---

## 1. Time model

### 1.1 Clock domains

JPSF 1.3 recognises exactly three clocks. Values from different domains are never compared or subtracted
directly (rule **K1**).

| Domain | Symbol | Whose clock | What is stamped with it |
|---|---|---|---|
| **Provider time** | P | The provider's reference timing clock. All `t` values, and the replay cursor. | `t`, every `*_t` data field (`entry_t`, `exit_t`, `zone_since`…), `kt`, `T`, `K`, `E(s)` |
| **Server time** | S | The session authority's system clock (UTC, disciplined by NTP). | `rx`, acceptance time `a`, coverage intervals, clock observations' `s` |
| **Browser time** | B | Each viewer's own clock. | Nothing. It is used only to estimate S (transport, not JPSF). |

Both P and S count milliseconds since 1970-01-01 UTC, so their values *look* comparable. They are not:
the difference `rx − t` mixes the network and processing delay with an unknown offset between the two
clocks, which can be seconds and can change. That is why 1.3 defines a mapping (§1.4) and never uses the
raw difference in a rule.

**K2. One provider reference clock.** Every `t` in a session is on one clock, P. If a provider stream's
timestamps come from a different clock (the batch adapter already meets one: a position clock that drifts
from the timing clock), the adapter MUST NOT re-time them; it MUST grade them against the reference clock
and reject what does not agree within its documented tolerance (as 1.2 §8.4). JPSF carries no per-stream
clock offset.

### 1.2 Quantities

| Symbol | Domain | Name | Definition |
|---|---|---|---|
| `t` | P | **Event time** | When the fact happened, by the provider's clock (as 1.2). |
| `rx` | S | **Receipt time** | When the connector received the provider message that carried this revision (as 1.2). `null` in batch captures. |
| `a` | S | **Acceptance time** | When the session authority accepted this revision into the canonical log. `a ≥ rx`. Recorded in the canonical log, not in the JPSF event [Decision D1]. |
| `E(s)` | S → P | **Live edge** | The authority's estimate, at server time s, of the provider's current time (§1.4). |
| `kt` | P | **Knowledge time** | `kt = E(a)`: the live edge at the moment the engine accepted the revision (§1.5). |
| `D` | duration | **Presentation delay** | The fixed distance between the live edge and the live cursor (§1.6). |
| `C(s)` | S → P | **Live cursor** | `C(s) = E(s) − D`. |
| `T` | P | **Cursor** | The moment a snapshot describes: "the session as it stood at T". As 1.2. |
| `K` | P | **Knowledge cutoff** | The latest knowledge time a snapshot may use (§1.6). |
| `λ` | duration | **Lateness** | `λ = kt − t` of a revision (both P). |

### 1.3 Permitted comparisons (K1)

| Comparison | Allowed? | Used for |
|---|---|---|
| `t` with `T` | Yes (P, P) | Reveal rules: "nothing from the future" (as 1.2). |
| `kt` with `K` | Yes (P, P) | Knowledge admission (§1.6). |
| `kt` with `t` | Yes (P, P) | Lateness λ, statistics only. |
| `rx` or `a` with server now | Yes (S, S) | Live freshness (§1.8). |
| `rx` with `t`, or server now with `T` | **No** | Only through `E`. |
| Browser clock with anything | **No** | A viewer estimates server time through the transport; it never uses its own clock for a fact. |

### 1.4 The live edge E(s)

The live edge is the only bridge between S and P. It exists only for live captures.

**Requirements.** The session authority MUST compute E so that:

- **E1 Causal.** E(s) depends only on clock observations received at or before s.
- **E2 Monotone.** E never decreases: s₁ ≤ s₂ ⇒ E(s₁) ≤ E(s₂). Knowledge, once gained, never becomes
  "not yet known".
- **E3 Rate.** While the upstream is connected, between observations E advances at the server clock's rate.
- **E4 Freeze.** While the upstream is not connected, E is held at its value when the connection was lost.
  It does not count on into the unknown. On reconnection it resumes from the first new observation; by E2
  it can only jump forward.
- **E5 Recorded.** Every observation, the estimator's parameters and every freeze are recorded in the
  capture record (§5.2), so E can be recomputed and every `kt` audited after the session.
- **E6 Not optimistic.** E SHOULD NOT exceed the provider's true current time. (Under the estimator below
  and assumption A3 it cannot, except by clock-rate drift within the window.)

**Clock observations.** An observation is a pair `(s_i, p_i)`: the server time at which a provider message
was received, and a provider time that message states. The preferred source is a provider clock or
heartbeat message that states the provider's current time. If the provider has none, the event time of the
latest message of a declared high-rate stream is used; it is a lower bound on provider time, which keeps
E conservative. The source is declared in the capture record.

**Proposed estimator ("minimum offset") [Decision D3].**

```
o_i   = s_i − p_i                                   (offset plus delay of observation i; S minus P)
o(s)  = min { o_i : s − W ≤ s_i ≤ s }               (the least-delayed observation in the last W ms)
E(s)  = max( E(s⁻), s − o(s) )                      while connected (E2 clamp)
E(s)  = E(s_down)                                   while not connected (E4)
```

The least-delayed observation is the best available evidence of the provider's current time; the window
W lets the estimate follow slow drift between the two clocks. `W` and the observation source are measured
on the chosen provider (Phase 2E/2H), not invented here. Before the first observation E is undefined;
revisions accepted then take `kt = E(first observation)` (rule **K6**).

**Example.** In the invented feed used throughout §8, the server clock happens to run 2.0 s ahead of the
provider clock, and every provider message takes 0.4 s to arrive. A clock observation stating provider time
p is received at s = p + 2 400, so the estimator's offset is o = 2 400 ms and E(s) = s − 2 400. A fact that
happens at p reaches the provider's feed 0.4 s later and then takes 0.4 s to arrive: rx = p + 2 800. The naive
difference `rx − t` says 2.8 s, which is meaningless (it contains the 2.0 s clock offset). The knowledge time
is `kt = E(rx) = p + 400`: on the provider's own axis, the engine learnt the fact 0.4 s after it happened.
E lags the provider's true time by the least delivery delay (0.4 s here), which is what makes it
conservative (E6).

### 1.5 Knowledge time

**Definition.** A revision becomes **knowable to the engine** at the moment the session authority accepts
it into the canonical log (server time `a`). Its **knowledge time** is that moment expressed on the provider
axis: **`kt = E(a)`**.

Rules:

- **K3 Assigned once, by the authority.** `kt` is set by the session authority at acceptance and never
  changes. An adapter MUST NOT set `kt`; an event arriving at the authority with a `kt` is rejected.
  Viewers receive `kt` with the event and MUST NOT recompute it.
- **K4 Acceptance, not receipt.** `kt` uses acceptance time, not `rx`, because a revision can be held after
  receipt (a causal grading hold, §6.3; a derivation waiting for its last input). A viewer could not have
  shown it before the authority had it.
- **K5 Derived revisions.** A revision the authority or an adapter derives (a `location`, a growing lap's
  update, a finalised re-grade) has the `kt` of its own acceptance, which is never earlier than the `kt` of
  any input it used.
- **K6 Before the first observation.** Revisions accepted before the first clock observation (for
  example an entry list received before the session) take the `kt` of the first observation.
- **K7 Batch captures.** In a batch capture (every session held today), no revision has `kt`. Every revision
  is treated as known at −∞: the file is already final, and "nothing from the future" is enforced by the
  1.2 reveal rules alone. This is the whole of the backward-compatibility argument for knowledge time (§7).
- **K8 Finalisation revisions** (§3.3) have no `kt`: they were never known during the session.

A revision therefore has up to two gates, both on the provider axis:

| Gate | Condition at (T, K) | Existing? |
|---|---|---|
| **Admission** | `kt ≤ K` (and not a finalisation revision, unless K = ∞) | New |
| **Reveal** | the 1.2 per-kind reveal rule at T (`t ≤ T`; a sector when `t + Σ sectors ≤ T`; a lap time when `t + time_s ≤ T`; a pit stop done when `exit_t ≤ T`…) | As 1.2 |

A value appears in a snapshot only when both gates are open. Neither gate is ever relaxed by the other: if a
provider sends a sector time before the sector could have been completed (a clock fault), the reveal gate
still holds it until `t + Σ sectors ≤ T`.

### 1.6 Presentation delay and the cursor-to-knowledge cutoff

**Live cursor.** In live, the viewer's cursor is `T = C(s) = E(s) − D`, where s is the current server time
(as estimated by the viewer through the transport). It never passes the edge minus D, and it freezes when
E freezes.

**Presentation delay D.** D is the deliberate buffer between the live edge and the cursor. It lets a revision
whose lateness λ is at most D appear at its own event time instead of "in the past".

- **K9** D is a constant for a session [Decision D2]. It is chosen per provider from measurement (for
  example the 99th percentile of λ on the position stream, plus any grading hold, §6.3), recorded in the
  capture record, and never invented. Changing D during a session would move the cursor backwards (if
  increased), which rule E2 forbids for the cursor too.
- **K10** The cost is stated honestly: a live view is D behind the provider's current time, and the
  interface says so (Phase 2F).

**Knowledge cutoff.** Every snapshot is defined by a cursor T and a knowledge cutoff K:

| Reading | T | K | Meaning |
|---|---|---|---|
| **Live, at the edge** | `C(s)` | `E(s) = T + D` | What the authority knew at server time s. |
| **As known** (replay of a live capture; the default) | any | **`T + D`** | Exactly what the live view showed when its cursor stood at T. |
| **As finalised** (replay) | any | **∞** | The latest revision of every fact, including finalisation. |
| **Live, time-shifted** | `T < C(now)` | `T + D` [Decision D4] | As known; the alternative is "latest known", K = E(now). |
| **Batch capture** (all held sessions) | any | irrelevant | No `kt`: both readings are identical and equal 1.2. |

- **K11 Cutoff rule.** In the as-known reading, **K(T) = T + D**. Because E is monotone, `kt = E(a) ≤
  E(s) = C(s) + D` exactly when the revision was accepted by server time s (up to the instant at which E
  is flat, when nothing is received). So the as-known snapshot at T uses precisely the revisions the
  authority held when the live cursor stood at T.
- **K12** K ≥ T in every reading. A snapshot never uses less knowledge than the reveal rules at T already
  assume.

### 1.7 Late arrivals, backfill and corrections: definitions

| Term | Definition | Effect |
|---|---|---|
| **On time** | A revision with λ ≤ D. | Appears at its event time in the live view and in the as-known replay. An on-time *update* never makes the two readings differ (§3.2, R4). |
| **Late arrival** | A revision with λ > D. | Appears at cursor `kt − D`, when its event time is already λ − D behind the cursor. In as-known replay it is absent for T < kt − D; in as-finalised it is present from its reveal time. For sampled kinds, a late sample older than one already held changes "value at T" only for T before the later sample. |
| **Backfill** | Revisions for an interval the upstream missed, requested from the provider after reconnection. | Treated exactly as late arrivals: their `kt` is the acceptance time after reconnection. The capture record (§5.2) lists each backfill request and its outcome. No per-event backfill flag. |
| **Correction** | A revision that changes a value already known (§2.1). | Admitted from its own `kt`; the fact's `t` is unchanged unless the correction is of `t` itself. |
| **Retraction** | A revision that withdraws a fact (§2.1). | From its `kt` the fact is absent in as-known; absent at every T in as-finalised; the earlier revisions remain in the history. |

### 1.8 Server time and freshness

- **K13** Live freshness ages are computed in S: `age = server now − last rx` on the stream, and the
  heartbeat likewise. The store's `now()` MUST return an estimate of server time, never the raw browser
  clock. (This fixes 1.2's comparison of a relay-stamped `rx` with a browser's `Date.now()`.)
- **K14** In replay (batch or live capture) freshness labels stay `HISTORICAL`/`SIMULATED` and ages are on
  the provider axis (`T − t`), as 1.2. For live captures, a stream's age at T SHOULD also say whether T lies
  in a coverage hole (§5.3).

---

## 2. Revisions and corrections

### 2.1 What a revision is

A **fact** is identified by its `id` (1.2 §4.1). A **revision** is one version of a fact: one JPSF event
with that `id`. 1.2 keeps only the winning revision; **1.3 keeps every accepted revision** (rule **V1**), so
what was known before a correction is never destroyed.

New optional envelope field **`amend`** (proposal B, extended [Decision D5]):

| Value | Meaning | Example |
|---|---|---|
| *(absent on `rev` 0)* | The first version of the fact. | A lap's start. |
| `update` | More of the fact is now known; nothing already known changed. Every value that was non-null in the previous revision is identical. | A lap's sector 2 arrives. |
| `correction` | A value already known changed. **`amend` absent on `rev` ≥ 1 means `correction`**, today's meaning. | A lap time re-published; a penalty changes a result. |
| `retraction` | The fact is withdrawn: it should not have existed. `data` is `{}` and is not validated against the kind's schema. | The provider deletes a race-control message sent in error. |

- **V2** `amend` MUST be absent on `rev` 0. On `rev` ≥ 1 it MAY be absent, meaning `correction`. A retraction of a fact
  the store has never seen is held (it is a valid revision) and makes the fact absent if a lower revision
  later arrives.
- **V3** An `update` that changes a non-null value is invalid and is rejected with reason
  `update changes a known value` (the adapter should have sent a correction).
- **V4** As 1.2, a revision may not change `kind` or `driver`. It MAY change `t` (a correction of when the
  fact happened); the fact then sorts and reveals by the selected revision's `t`.
- **V5** Only an explicit `retraction` removes a fact. Sending a revision with empty or null fields is not a
  deletion (null means unknown, principle 1).

### 2.2 Order and selection

**Order of revisions of one fact** (extends 1.2 §4.1): revision r₂ supersedes r₁ when
1. `rev₂ > rev₁`; or
2. `rev₂ = rev₁` and both `rx` are set and `rx₂ > rx₁` (as 1.2); or
3. otherwise, r₁ stays and r₂ is counted as a stale correction (as 1.2).

**Selection.** For a fact with revisions R and a knowledge cutoff K:

```
admitted(K) = { r ∈ R : K = ∞, or (r has kt and kt(r) ≤ K), or (the capture is batch) }
selected(K) = the revision in admitted(K) that supersedes every other, if any
```

The fact is **present** at (T, K) when `selected(K)` exists, is not a retraction, and passes its kind's
reveal rule at T using the selected revision's own `t` and `data`. Otherwise it is absent.

- **V6** Selection is order-independent: it depends only on the set of accepted revisions, not on the order
  they were ingested, except in case 3 above (same `rev`, no usable `rx`), which 1.2 also resolves by
  first arrival. Adapters MUST NOT emit two different revisions with the same `id`, `rev` and `rx`
  [Decision D17].
- **V7** A stale correction (case 3) is kept in the history and counted, but can never be selected.

### 2.3 Identity for live data

1.2's id patterns remain. Two additions for new data:

- **V8 Race control** (proposal H). When the provider gives each message a stable id, the id is
  `race_control/<provider message id>`, so an edited message becomes a correction and a withdrawn one a
  retraction. Otherwise the 1.2 pattern `race_control/<t>/<hash>` is used, and an edit appears as a new
  message (the limitation is declared in `streams.race_control.id_basis`, §5.4).
- **V9 Facts whose id contains a time that can be corrected** (`pit/<driver>/<exit t>`,
  `pit_entry/<driver>/<t>`, sampled kinds): a correction of that time produces a different id. It is
  represented as a **retraction** of the old id plus a new fact, both with their own `kt` [Decision D18].

### 2.4 Never destroying knowledge

- **V1** The store keeps every accepted revision of every fact. The canonical log is append-only.
- **V10** Compaction and keyframes (today `compact()` and package keyframes) MUST keep, for every fact, each
  revision that can be selected at some (T, K) at or after the cut in the readings the package serves.
  For batch captures, which have one revision per fact, this is today's rule unchanged.
- **V11** The quality report counts `updated`, `corrected`, `retracted` and `stale_correction` separately.
  1.2's single `corrected` counter becomes `updated + corrected + retracted` for continuity.

### 2.5 What is *not* a correction

These are facts with their own event time, not revisions of an earlier fact. They are visible in both
readings from their `t` (once admitted):

| Fact | Kind | Why not a correction |
|---|---|---|
| A lap time deleted by race control | `lap_deleted` (as 1.2) | The lap happened and the provider's lap time stands; race control's decision is a new fact at its message time. |
| A changed schedule (delayed start, shortened race) | `schedule` (§4.4) | The schedule really changed at that moment. |
| A driver substitution | `entry` (§4.5) | The entry list really changed. |
| A wrong value in the manifest (a team colour) | `entry` update applying from the start (§4.5) | A correction, expressed as an entry fact whose `t` is the start of the session window and whose `kt` is when it was learnt. |

---

## 3. The two readings: as known and as finalised

### 3.1 Definitions

For a session, a cursor T and the set of accepted revisions:

- **As known at T** ("as shown live"): `snapshot(T, K = T + D)`, using only live-layer revisions (no
  finalisation layer). The default reading for every live capture (Phase 2 decision 3).
- **As finalised at T**: `snapshot(T, K = ∞)`, using every revision, including the finalisation layer.

Both apply the same 1.2 reveal rules at T. They differ only in which revision of each fact is selected.

### 3.2 Independently testable criteria

Each criterion can be checked without trusting the other reading.

| # | Criterion | How it is checked |
|---|---|---|
| **R1 Live equality** | For every server time s at which the authority produced a live snapshot, the as-known snapshot of the archived session at `T = C(s)` is identical to that live snapshot. | Record live snapshots at sampled s during a simulated live run; replay the archive as known at C(s); compare canonically (the 2.0 harness comparison). |
| **R2 No future knowledge** | The as-known snapshot at T is unchanged if every revision with `kt > T + D`, and every finalisation revision, is removed or altered. | Mutate or delete those revisions; the as-known snapshot at T must be identical. |
| **R3 Finalised is latest** | The as-finalised snapshot at T equals 1.2's snapshot at T of a session holding only each fact's finally selected revision (retracted facts omitted). | Build that reduced session and compare with 1.2 semantics. |
| **R4 Attribution** | Every difference between as known and as finalised at T is explained by at least one revision of a fact involved that has `kt > T + D` (a correction, retraction, late arrival or backfill not yet known at T) or is a finalisation revision. A difference with no such revision is a defect. | Diff the two snapshots at harness moments; for each differing field, look for an explaining revision. |
| **R5 Batch identity** | For a batch capture, as known and as finalised are identical to each other and to the 1.2 snapshot at every T. | The 2.0 harness on all nine held sessions, in both readings: zero differences, the same run digest. |
| **R6 Monotone knowledge** | For fixed T, as K grows from T + D to ∞, a fact's selected revision only moves forward in revision order. | Property test on invented sessions. |

### 3.3 The finalisation layer

After a live session, an optional **finalisation pass** may add revisions that were not available live:
late stewards' decisions, provider corrections published after the session, and the result of full-rule
(batch) position grading (§6.5).

- **F1** Finalisation revisions carry `layer: "final"` [Decision D6] and no `kt` (K8). They have higher
  `rev` than the live revisions they supersede, and their `rx` is the receipt time of the provider data they
  come from, or `null` when they are a re-derivation.
- **F2** They are excluded from every as-known snapshot and included in every as-finalised one.
- **F3** The finalisation pass MUST record what it ran (method, inputs, time) in the capture record's
  `finalisation` entry, so every as-finalised difference can be traced.
- **F4** A finalisation pass never alters or removes a live revision; it only adds revisions.

### 3.4 After the session

- **R7** Revisions accepted after the live session has ended (the upstream closed) are finalisation
  revisions, not live ones, even if a provider sends them on the same connection. The as-known reading is
  therefore the session exactly as it was shown [Decision D13].

---

## 4. Growing facts

A growing fact is a fact known in parts. 1.3 uses two mechanisms, and only these:
**`update` revisions** of one fact (laps, results), and **new kinds** where the 1.2 kind cannot express the
partial state without changing an existing field's meaning (pit entry, clock, schedule, entry list).

### 4.1 Laps known sector by sector (no new kind)

A live adapter emits a lap as successive revisions of `lap/<driver>/<lap>`:

| `rev` | `amend` | When sent | `data` |
|---|---|---|---|
| 0 | — | The car crosses the line to start the lap | `lap`, `pit_out`, `time_s: null`, `sectors_s: [null, null, null]` |
| 1 | `update` | Sector 1 completed | `sectors_s: [s1, null, null]` |
| 2 | `update` | Sector 2 completed | `sectors_s: [s1, s2, null]` |
| 3 | `update` | The lap ends | `sectors_s: [s1, s2, s3]`, `time_s` |
| 4… | `correction` | The provider re-publishes a different value | changed values |

- **G1** Semantics are those of 1.2: a null sector or lap time is unknown. Whether it is "not yet known" or
  "never sent" follows from the lap's completion state, which 1.2 already derives (`pending` while the lap is
  in progress, `none` once the next lap has begun).
- **G2** The 1.2 reveal arithmetic still applies to each selected revision (§1.5).
- **G3** The lap's `t` is its start and does not change as it grows.

### 4.2 `pit_entry` (new kind; proposal C)

Stream `tyres`. A car entered the pit lane at `t`. The completed transit stays the 1.2 `pit` kind, unchanged.

| Field | Type | Meaning |
|---|---|---|
| `lap` | int \| null | Lap on which the car entered, if the provider states it. |

Envelope: `driver` required. Id: `pit_entry/<driver>/<t>`.

Semantics at (T, K):
- **G4** A car is **in the pit lane** at T when an admitted, present `pit_entry` has `t ≤ T` and is not yet
  closed, **or** (as 1.2) an admitted `pit` has `entry_t ≤ T < exit_t`.
- **G5** A `pit_entry` is **closed** by the first admitted `pit` for the same driver whose `exit_t > t` of the
  entry and whose `entry_t` is null or equal to the entry's `t`, once that `pit`'s `exit_t ≤ T`; or by the
  driver's admitted `result`. A car that retires in the pit lane therefore stays "in the pit lane" until its
  result, never silently back on track.
- **G6** When a `pit` is present, its `entry_t` SHOULD equal the matching `pit_entry`'s `t`. A disagreement
  is counted in the quality report; the `pit` record is used for the completed stop.
- **G7** Batch files have no `pit_entry`; G4 then reduces to the 1.2 rule exactly.

### 4.3 `session_clock` (new kind; proposal D)

Stream `session`, `driver: null`. The provider's official session clock, as the provider states it.

| Field | Type | Meaning |
|---|---|---|
| `segment` | enum \| null | As `session_status.segment`; null for sessions without segments. |
| `remaining_s` | number \| null | Remaining time on the official clock at `t`. Null: the provider stated no value. |
| `running` | bool | Whether the official clock was counting down at `t`. |

Id: `session_clock/<t>` (a sampled kind: read as "latest at T").

Semantics:
- **G8** At T, if the latest present `session_clock` with `t ≤ T` is for the current segment, the clock is
  the provider's: `remaining_s(T) = running ? max(0, remaining_s − (T − t)/1000) : remaining_s`, with
  `remaining_basis: "provider_clock"`. The countdown between statements is labelled `derived`
  ("provider clock, counted down from its last statement").
- **G9** Otherwise the 1.2 derived clock applies unchanged (segment durations, then the scheduled end).
  A finished segment shows `remaining_s: null`, as 1.2.
- **G10** A provider clock reaching zero shows zero; 1.2's `overrun_s` applies only to the derived clock.
- **G11** For races, a provider clock (the time limit) is reported in a separate field
  `clock.limit_remaining_s` and never replaces the lap counter [Decision D10].

### 4.4 `schedule` (new kind; proposal E)

Stream `session`, `driver: null`. A scheduled value of the session changed.

| Field | Type | Meaning |
|---|---|---|
| `item` | enum | `start` (scheduled start), `end` (scheduled end), `laps` (scheduled race distance), `segment_duration`. |
| `segment` | enum \| null | Required for `segment_duration`; null otherwise. |
| `value` | int \| number \| null | New value: ms (P) for `start`/`end`, laps for `laps`, seconds for `segment_duration`. Null: no longer known. |
| `reason` | string \| null | As stated by the provider or race control, verbatim. |

Id: `schedule/<item>/<segment or blank>/<t>`.

Semantics:
- **G12** The manifest holds the **initial** schedule and never changes. At T, each scheduled value is the
  latest present `schedule` for that item with `t ≤ T`, else the manifest's value.
- **G13** It affects: the race lap total and its cap (`laps`); the derived clock's durations
  (`segment_duration`) and scheduled-end fallback (`end`); the scheduled window shown (`start`, `end`). It
  never creates a `session_status`: an actual start is still a `started` event.
- **G14** The validator's acceptance window stays the manifest's (scheduled ± 6 h) (assumption A4).
- **G15** A value read from race-control text by the adapter, rather than sent as a structured value, carries
  `derived` naming the message it came from.

### 4.5 `entry` (new kind; proposal F)

Stream `session`. The entry list changed. `driver` is the car concerned.

| Field | Type | Meaning |
|---|---|---|
| `action` | enum | `add` (a car joins the entry list) or `update` (fields of an entered car change). |
| `code`, `first_name`, `last_name`, `team`, `colour` | as manifest `drivers[]` | For `add`: the car's details (as the manifest requires). For `update`: fields present replace; absent fields are unchanged; `null` means now unknown. |
| `replaces` | int \| null | For `add`: the car number this entry replaces, if stated. Informative only. |
| `reason` | string \| null | As stated. |

Id: `entry/<driver>/<t>`.

Semantics:
- **G16** The manifest's `drivers[]` is the **initial** entry list and never changes. At (T, K) the entry list
  is the manifest's, with every present `entry` with `t ≤ T` applied in `t` order.
- **G17** A car added at `t` has a tower row and a map marker only for T ≥ t.
- **G18** A correction of a manifest value that was wrong from the start (a team colour) is an `update` whose
  `t` is the start of the validation window (manifest scheduled start − 6 h), so it applies to the whole
  session in as-finalised, and from its `kt` in as-known.
- **G19 Ordering.** The session authority MUST accept an `entry` `add` before any event for that car, and
  rejects events for a car earlier than its `add`'s `t`. A store that receives an event for a car it does not
  know rejects it, as 1.2 [Decision D8].
- **G20** `entry` is exempt from the rule that `driver` must already be in the entry list.

### 4.6 Provisional results (proposal I)

New optional field on `result`:

| Field | Type | Meaning |
|---|---|---|
| `provisional` | bool \| null | `true`: published pending officials' decisions. `false`: stated by the provider to be final. Absent or `null`: not stated (every 1.2 file). |

- **G21** A stewards' change to a published result is a `correction` revision of each affected
  `result/<driver>`, keeping the fact's `t` (the publication time) and admitted from its own `kt`.
- **G22** The result's final status is a `correction` with `provisional: false`.
- **G23** The store copies `provisional` into the row's `result` as it copies every result field today; with
  the field absent, the snapshot is unchanged.
- **G24** 1.2's historical rule for the result's `t` (the earliest moment it could be known) applies to batch
  adapters only. A live adapter uses the provider's publication; its `kt` is then the real knowledge time.

---

## 5. Provenance and coverage

### 5.1 Capture mode (proposal J)

New manifest field **`provenance.capture`**: `batch` or `live`.

| Value | Meaning | `rx` | `kt` | Capture record |
|---|---|---|---|---|
| `batch` (or absent: every 1.2 file) | Made from a finished session by a batch adapter. Final by construction. | `null` | none | none |
| `live` | Recorded by a session authority as it happened, possibly with a finalisation layer. | required | required on live-layer revisions | required |

`provenance.mode` keeps its 1.2 meaning and labels (`historical`, `live`, `simulated`). An archived live
session replayed later has `mode: "historical"` and `capture: "live"`; a simulated feed passed through the
relay has `mode: "simulated"` and `capture: "live"`.

### 5.2 The capture record (proposals A and J) [Decision D7]

A live capture has a third part on disk, `capture.json`, beside the manifest and the events. It is written
by the session authority as the session runs (its growing parts reach viewers through the transport) and
closed by the archiver. It holds no session facts.

| Field | Type | Purpose and meaning |
|---|---|---|
| `presentation_delay_ms` | int | D (K9). |
| `edge.method` | string | The estimator (§1.4), in plain words, e.g. `minimum offset`. |
| `edge.window_ms` | int | W. |
| `edge.source` | string | Which provider messages give clock observations. |
| `edge.observations` | [[s, p], …] | Every clock observation (S, P). Lets E be recomputed and every `kt` audited (E5). |
| `upstream` | list | Connection intervals: `{state: "connected" \| "down", from_s, to_s, from_p, to_p}`. `from_p`/`to_p` are `E` at the interval's ends. The open interval has `to_s: null`. |
| `backfill` | list | Each request after an outage: `{from_p, to_p, streams, requested_s, completed_s, outcome}`. `outcome`: `received`, `partial`, `refused`, `unsupported`. |
| `finalisation` | list | Each finalisation pass (F3): `{method, inputs, ran_at, revisions}`. |

The record is evidence, not data for display: the store reads only `presentation_delay_ms` and `upstream`.

### 5.3 Coverage in snapshots

- **P1** A **coverage hole** is a `down` upstream interval, mapped onto P as `[from_p, to_p)`.
- **P2** In a live capture, each stream's freshness entry carries `coverage: "hole"` when T lies in a hole
  (or `coverage: "covered"`). In a batch capture the field is omitted, so 1.2 snapshots are unchanged.
- **P3 Completeness of bests** [Decision D9]. 1.2 withholds session-best marks while any driver has a missing
  lap. Recommended: keep that rule unchanged, and in live captures add the reason "coverage hole" to
  `bests.withheld_because` when the missing lap falls in a hole that was not backfilled. Alternative in the
  review: keep marks but label them incomplete.

### 5.4 Expected rates and identity basis (proposals K and H)

New optional manifest fields, per stream:

| Field | Type | Purpose and meaning |
|---|---|---|
| `streams.<s>.expected_interval_ms` | int \| null | The nominal spacing of a sampled stream (positions, telemetry, gaps, weather), as documented or measured for the provider. Null for event-driven streams or when unknown. |
| `streams.<s>.expected_interval_source` | string | Required with the above: the provider document or the measurement it came from. |
| `streams.race_control.id_basis` | `provider` \| `hash` | Whether race-control ids come from the provider's message ids (edits become corrections) or from the message text (edits appear as new messages). |

- **P4** In 1.3 `expected_interval_ms` is informative: it is shown in the data-quality view and used by
  tests. The freshness thresholds of 1.2 §6 are unchanged [Decision D11].

### 5.5 Missing data and confidence

1.3 adds no numeric confidence or quality score. A score would itself be an invented value. Uncertainty is
represented only by these explicit, testable states, most of which exist today:

| What is uncertain | How it is represented | New? |
|---|---|---|
| A value the provider did not give | `null` | 1.2 |
| A value computed, not sent | `derived` (event) / `derived: true` (snapshot) | 1.2 |
| A stream the session does not have | `UNAVAILABLE` | 1.2 |
| A hole in the recording | `gap` (batch, by age); `coverage: "hole"` (live, by the upstream record) | P2 is new |
| A car position's age | `fresh` / `delayed` / `lost` / `pit` | 1.2 |
| Bests that cannot be claimed | `bests.complete`, `withheld_because`, `laps_without_time` | 1.2 (+P3) |
| A result not yet final | `result.provisional`; derived classification's `provisional` | G-rules new |
| Unverified provider colouring | `minisectors_verified` | 1.2 |
| A fact changed after it was shown | its revision history (`amend`, `kt`) | New |

### 5.6 Local time (proposal G)

New optional manifest fields **`session.utc_offset_min`** (int: minutes to add to UTC for the circuit's local
time during the session) and **`session.utc_offset_source`** (string, required with it). Purpose: race-control
texts quote local times; the offset lets the interface relate them to the clock. It changes no rule.

---

## 6. Causal position grading

### 6.1 Definitions

- **Batch grading** (1.2 §8.4): the OpenF1 adapter's rules, some of which use the whole lap (the line-crossing
  check rejects the laps either side of a bad crossing; a backward jump is judged by later samples).
- **Causal grading**: a grader whose decision to accept a sample uses only provider messages received up to
  the moment it emits the sample, and which never withdraws an emitted sample.
- **Grading hold H**: how long a causal grader may wait after a sample's event time before deciding (for
  example to see whether a backward jump is back on course within 2 s).

### 6.2 Obligations for live adapters (proposal L)

- **Q1** A live adapter MUST grade causally. It emits an accepted sample once decided; it never emits a
  sample it has not decided, and never retracts one in the live layer.
- **Q2** It MUST apply every batch rule that is decidable within its hold H. It MUST NOT accept a sample that
  such a rule rejects.
- **Q3** A rejected sample is never shown (principle 6) and goes to the quality report with its reason, as 1.2.
- **Q4** `H` and the adapter's rules are documented; `D ≥ H +` the typical delivery delay, so accepted samples
  are normally on time (§1.7). A sample decided later than D after its event time is shown as it is: late, so
  its position state is `delayed` by age, never moved or extrapolated (principle 7).
- **Q5** When evidence of a fault (for example a line crossing that disagrees with the timing stream by more
  than 1 s) arrives, the grader stops accepting samples from that car until the fault is cleared by the rule
  that cleared it in batch (the next agreeing crossing). Samples already shown stay shown in the live layer.

### 6.3 How holding works with knowledge time

A held sample is accepted at `a = rx + hold`; its `kt = E(a)`. It is shown at cursor `max(t, kt − D)`.
So the hold is absorbed by the presentation delay when `λ ≤ D`, and otherwise the sample is honestly late.
No new field is needed.

### 6.4 Measurable criteria

Measured on every held session, privately and locally, by replaying the provider's raw samples as a
simulated live feed (with invented delivery delays) through the causal grader, and comparing with the batch
grader's output on the same samples. Let U be the raw samples, A_B the batch-accepted set and A_C the
causally accepted set.

| # | Metric | Definition |
|---|---|---|
| **M1** | Agreement | \|A_B ∩ A_C\| / \|A_B\|, per car and per session. |
| **M2** | False acceptances | FA = A_C \ A_B, by the batch rejection reason (`zero`, `time_conflict`, `stale_repeat`, `outlier`, `time_inconsistent`), as a count and as total time shown. |
| **M3** | Over-rejections | OR = A_B \ A_C, by the causal reason. Withheld, not wrong. |
| **M4** | Display effect | At the 2.0 harness moments, between the batch-graded session (as finalised) and the causally graded one (as known): cars whose map state differs, cars whose drawn x, y differ, and the largest difference in position age. |
| **M5** | On-time rate | Fraction of A_C with λ ≤ D. |
| **M6** | Causality | Running the grader on every prefix of the feed: no decision ever changes as the prefix grows, and the output for a prefix equals the full output restricted to samples emitted by then. |
| **M7** | Finalisation exactness | After the finalisation layer's full-rule re-grade, the as-finalised position set equals A_B exactly. |

**Acceptance criteria** (thresholds marked are JP's to set, [Decision D12]):

| # | Criterion | Proposed |
|---|---|---|
| **QC1** | No false acceptance in any class decidable within H (`zero`, `time_conflict`, `stale_repeat`, `outlier`). | **Zero**, on every held session. Mandatory. |
| **QC2** | Every false acceptance in the lap-scale class (`time_inconsistent`) is attributed: the batch evidence that rejected it arrived after the sample's display time. An unattributed FA fails. | Mandatory. |
| **QC3** | Lap-scale FA is bounded: per fault episode, only samples from the last agreeing crossing to the evidence. | Mandatory; totals reported. |
| **QC4** | Lap-scale FA in total | Threshold for JP [D12]. |
| **QC5** | Over-rejection | Reported; threshold for JP [D12]. |
| **QC6** | M6 causality | 100 %. Mandatory. |
| **QC7** | M7 finalisation exactness | Exact. Mandatory. |
| **QC8** | Positional accuracy is never traded for continuity: where in doubt, the causal grader withholds. | Verified by QC1–QC3. |

### 6.5 Live versus historical processing

- The **as-finalised** reading of a live capture, after finalisation, uses batch grading (M7). The
  **as-known** reading uses causal grading. The difference between them in the map is exactly FA (shown live,
  removed by finalisation as retractions) and OR (withheld live, added by finalisation).
- Held batch sessions are not re-graded: their positions remain the batch grader's, in both readings (R5).

---

## 7. Backward compatibility

### 7.1 Every 1.2 file is a valid 1.3 file

| 1.3 element | On a 1.2 file | Result |
|---|---|---|
| `provenance.capture` | absent | Means `batch`. |
| `kt` | absent | K7: known at −∞; admission always passes. |
| `amend` | absent | On `rev` ≥ 1 it means `correction`: 1.2's meaning. (Held files have no rev ≥ 1.) |
| `layer` | absent | Live layer. No finalisation revisions exist. |
| New kinds | none present | The store's output is unchanged: G4, G8–G9, G12, G16 reduce to 1.2 when their kinds are absent. |
| `result.provisional` | absent | Not stated; the row's `result` object is unchanged. |
| New manifest fields | absent | No effect; `utc_offset_min`, `expected_interval_ms`, `id_basis` are informative. |
| Snapshot additions (`coverage`, `limit_remaining_s`, a reading label) | omitted for batch captures | The snapshot is byte-for-byte as 1.2 produces it [Decision D14]. |

No 1.2 field changes meaning. No 1.2 rule is removed. The existing reveal rules are untouched and remain the
sole protection against the future for batch captures.

### 7.2 Behaviour is preserved

- **B1** For every held session and every T, the 1.3 store's snapshot in both readings MUST equal the 1.2
  store's snapshot canonically: zero differences in the 2.0 harness, with the same per-session digests and
  run digest as the frozen baseline. Any difference is a defect unless JP approves it in the harness's
  allowlist with a reason (none are expected).
- **B2** Session packages of batch captures are unchanged (`PACK_VERSION` 1).

### 7.3 Forward compatibility and its limit

1.2 says consumers ignore unknown kinds and fields. A 1.2 store reading a **live** capture would ignore `kt`,
`amend`, `layer` and the new kinds: it would show corrections before they were known and cars in the pit lane
only once they had left it. That is acceptable only because the 1.2 store is this project's only consumer and
will be replaced by the 1.3 store before any live capture exists. A live capture MUST declare
`"jpsf": "1.3"`; the protection against an older reader is that no older reader remains [Decision D20].

### 7.4 Versioning

1.3 is a **minor** version under 1.2 §9: additions only (new kinds, new optional fields, new enum values in
new fields). It needs no store major version and no conversion of stored sessions.

---

## 8. Worked timelines

Common to all: invented cars 7 (`AAA`) and 8 (`BBB`); server clock 2.0 s ahead of the provider clock;
clock observations arrive 0.4 s after they leave the provider, so E(s) = s − 2 400 (§1.4); a fact at provider
time p reaches the feed 0.4 s later and arrives 0.4 s after that, so `rx = p + 2 800` (S) and, with
processing ignored, it is accepted at `a = rx`, with `kt = E(a) = p + 400` (P). **D = 3 000 ms is an illustrative value, not
a proposal.** Times are offsets from t₀ in ms; "AK" is as known, "AF" as finalised.

### 8.1 A lap known sector by sector (update only, on time)

Car 7, lap 12: start +60 000; sectors 30.1, 31.2, 29.4 s; lap 90.7 s.

| rev | amend | sent at (p) | `rx` (S) | `kt` (P) | data |
|---|---|---|---|---|---|
| 0 | — | +60 000 | +62 800 | +60 400 | sectors [–, –, –], time – |
| 1 | update | +90 100 | +92 900 | +90 500 | [30.1, –, –] |
| 2 | update | +121 300 | +124 100 | +121 700 | [30.1, 31.2, –] |
| 3 | update | +150 700 | +153 500 | +151 100 | [30.1, 31.2, 29.4], 90.7 |

```json
{ "id": "lap/7/12", "kind": "lap", "t": 1900000060000, "rx": 1900000092900, "kt": 1900000090500,
  "driver": 7, "rev": 1, "amend": "update",
  "data": { "lap": 12, "time_s": null, "sectors_s": [30.1, null, null], "pit_out": false } }
```

| Cursor T | K = T + D | Revision selected (AK) | Sector 1 shown | Sector 2 | Lap time | AF shows |
|---|---|---|---|---|---|---|
| +60 000 | +63 000 | 0 | pending | pending | – | same |
| +90 100 | +93 100 | 1 | **30.1** (revealed: +60 000 + 30 100 ≤ T) | pending | – | same |
| +121 300 | +124 300 | 2 | 30.1 | **31.2** | – | same |
| +150 700 | +153 700 | 3 | 30.1 | 31.2 | **90.7** | same |

Every λ is 400 ms ≤ D, so AK and AF are identical at every T (R4 finds no difference to explain). Had D
been 300 ms, at T = +90 100 AK would still select revision 0 (kt +90 500 > +90 400) and show sector 1
pending until T = +90 200: a late update, one of R4's explained differences.

### 8.2 A result corrected by the stewards

Chequered flag +7 200 000. The provisional classification is published at +7 230 000. At +7 800 000 the
stewards add an invented time penalty to car 7, which swaps the first two places.

| Revision | t (P) | kt (P) | data |
|---|---|---|---|
| `result/7` rev 0 | +7 230 000 | +7 230 400 | position 1, provisional true |
| `result/8` rev 0 | +7 230 000 | +7 230 400 | position 2, provisional true |
| `result/7` rev 1, correction | +7 230 000 (unchanged) | +7 800 400 | position 2, provisional true |
| `result/8` rev 1, correction | +7 230 000 | +7 800 400 | position 1, provisional true |

| Cursor T | AK (K = T + 3 000) | AF (K = ∞) |
|---|---|---|
| +7 229 000 | no result | no result (t not reached) |
| +7 230 000 | 7 first, 8 second, provisional | **8 first, 7 second**, provisional |
| +7 797 400 | 8 first, 7 second (the correction is admitted: kt ≤ T + D) | 8 first, 7 second |

Between +7 230 000 and +7 797 400 the readings differ, and R4 attributes the difference to the two
corrections with kt > T + D. The provisional order is preserved in the history; nothing was overwritten.

### 8.3 An upstream outage with backfill

The upstream connection drops at provider-equivalent +3 000 000 and returns at +3 045 000. The provider
supports backfill; car 7's positions for the hole are received 2 s after reconnection.

| Server moment | E(s) | Live cursor C(s) | Live view |
|---|---|---|---|
| just before the drop | +3 000 000 | +2 997 000 | normal |
| during the outage | held at +3 000 000 (E4) | held at +2 997 000 | frozen, says "upstream down" |
| reconnection | +3 045 000 (first new observation) | jumps to +3 042 000 | cars `lost` (no data after +3 000 000) |
| backfill accepted | +3 047 000 | +3 044 000 | car 7 `fresh` again: its backfilled samples have kt = +3 047 000 and t up to +3 045 000 |

Capture record entries:

```json
{ "upstream": [ { "state": "connected", "from_s": 1899999990000, "to_s": 1900003002400,
                  "from_p": 1899999987600, "to_p": 1900003000000 },
                { "state": "down", "from_s": 1900003002400, "to_s": 1900003047400,
                  "from_p": 1900003000000, "to_p": 1900003045000 } ],
  "backfill": [ { "from_p": 1900003000000, "to_p": 1900003045000, "streams": ["positions"],
                  "requested_s": 1900003047500, "completed_s": 1900003049400, "outcome": "received" } ] }
```

| Cursor T | AK | AF |
|---|---|---|
| +3 005 000 | car 7 `delayed` (last known sample about 5 s old), freshness `coverage: "hole"` | car 7 `fresh` (backfilled samples) |
| +3 020 000 | car 7 `lost` | car 7 `fresh` |
| +3 043 000 | car 7 `lost` (backfill not yet admitted: kt +3 047 000 > K +3 046 000) | car 7 `fresh` |
| +3 044 000 | car 7 `fresh` | car 7 `fresh` |

AK at +3 042 000 to +3 044 000 equals what the live view showed (R1). AK between +2 997 000 and
+3 042 000 shows what the engine knew at that cursor although the live view skipped those cursors; that is by
definition, and the capture record explains it.

### 8.4 A car in the pit lane before its exit is known

Car 8 enters the pit lane at +1 800 000 and leaves at +1 822 500.

| Event | t | kt |
|---|---|---|
| `pit_entry/8/1900001800000` | +1 800 000 | +1 800 400 |
| `pit/8/1900001822500` (`entry_t` +1 800 000, `exit_t` +1 822 500, `lane_s` 22.5) | +1 822 500 | +1 822 900 |

| Cursor T | AK with `pit_entry` | AK without it (a 1.2 live feed) | AF |
|---|---|---|---|
| +1 800 000 | in the pit lane | on track (the `pit` is not yet known) | in the pit lane |
| +1 819 900 | in the pit lane | **in the pit lane only from here** | in the pit lane |
| +1 822 500 | stop completed | stop completed | stop completed |

This is why `pit_entry` exists: without it, as known could show the car in the pit lane only for the last
2.6 s of its 22.5 s transit (from `kt − D` of the completed `pit` record).

### 8.5 A race-control message edited, then withdrawn

The provider gives message ids. Invented id `rc-17`.

| rev | amend | t | kt | message |
|---|---|---|---|---|
| 0 | — | +2 400 000 | +2 400 400 | `CAR 8 (BBB) NOTED - INVENTED INCIDENT AT INVENTED TURN 2` |
| 1 | correction | +2 400 000 | +2 430 400 | `CAR 8 (BBB) NOTED - INVENTED INCIDENT AT INVENTED TURN 3` |
| 2 | retraction | +2 400 000 | +2 460 400 | (`data: {}`) |

| Cursor T | AK | AF |
|---|---|---|
| +2 400 000 | "TURN 2" | absent |
| +2 427 400 | "TURN 3" | absent |
| +2 457 400 | absent | absent |

### 8.6 A substitute driver and a corrected colour

The manifest lists car 8 (`BBB`). Twenty minutes before the scheduled start (t₀), a substitution is published:
car 38 (`CCC`, invented) replaces car 8. During the session, car 7's team colour in the manifest is found to be
wrong.

```json
{ "id": "entry/38/1899998800000", "kind": "entry", "t": 1899998800000, "rx": 1899998802800,
  "kt": 1899998800400, "driver": 38,
  "data": { "action": "add", "code": "CCC", "first_name": "Casey", "last_name": "Invented",
            "team": "Example Racing", "colour": "#3366CC", "replaces": 8, "reason": null } }
{ "id": "entry/7/1899978400000", "kind": "entry", "t": 1899978400000, "rx": 1900000902800,
  "kt": 1900000900400, "driver": 7, "data": { "action": "update", "colour": "#CC6633" } }
```

Car 38 has a row from t₀ − 1 200 000. Car 7's colour update has t = window start (t₀ − 6 h): as finalised it is
the corrected colour for the whole session; as known it changes at T = +897 400.

### 8.7 A delayed start and a shortened race

| Event | t | data |
|---|---|---|
| `schedule/start//1899999700000` | t₀ − 300 000 | `start` → t₀ + 1 800 000, reason "DELAYED - INVENTED WEATHER" |
| `schedule/laps//1900005400000` | +5 400 000 | `laps` → 44 (manifest: 50), reason "RACE DISTANCE REDUCED - INVENTED" |

At T < +5 400 000 the lap total is 50; from +5 400 000 it is 44, in both readings (the fact happened at its
t). No `started` event is implied by the schedule change.

### 8.8 A provider session clock through a red flag

Qualifying, segment Q1.

| `session_clock` t | running | remaining_s |
|---|---|---|
| +0 | true | 1 080.0 |
| +468 000 (red flag) | false | 612.0 |
| +1 368 000 (resumption) | true | 612.0 |

At T = +300 000: 1 080 − 300 = 780 s, basis `provider_clock`, derived countdown. At T = +900 000: 612 s
(stopped). At T = +1 668 000: 612 − 300 = 312 s.

### 8.9 A held sample and a false acceptance

Causal hold H = 2 000 ms. A position of car 7 at +4 000 000 is decided at provider-equivalent +4 002 000 and
accepted then: kt = +4 002 400, λ = 2 400 ≤ D, so it is shown at its own time, T = +4 000 000.

At lap start +4 090 000 car 7's line crossing disagrees with the timing stream by 1.6 s. Batch grading rejects
laps either side (+4 000 000 to +4 180 000). The causal grader rejects from the evidence onwards
(+4 090 000 to the next agreeing crossing) but has already shown +4 000 000 to +4 090 000: those samples are
false acceptances of class `time_inconsistent`, attributed (QC2) and bounded by one lap (QC3). The finalisation
layer retracts them: AF matches batch exactly (M7); AK still shows what the live view showed.

---

## 9. Ambiguities, assumptions and unresolved points

### 9.1 Ambiguities resolved by this draft

| # | Ambiguity | Resolution |
|---|---|---|
| AM1 | "Knowable to the engine": the authority or a viewer? | The authority, at acceptance (K3, K4). A viewer's lag is a transport matter. |
| AM2 | Is knowledge time on the server or the provider axis? | Provider axis, through E, so it compares with the cursor (K1, §1.5). |
| AM3 | Does a correction move a fact's event time? | No, unless it corrects `t` itself (V4, G21). |
| AM4 | A null in a growing fact: "not yet" or "never"? | Unknown in both cases; completion state tells them apart (G1). |
| AM5 | A car that retires in the pit lane. | In the pit lane until its result (G5). |
| AM6 | Revisions arriving after the session ends. | Finalisation layer (R7). |
| AM7 | A wrong manifest value. | `entry` update from the window start (G18); the manifest never changes. |

### 9.2 Assumptions

| # | Assumption | If false |
|---|---|---|
| A1 | The provider has one reference timing clock for `t` (K2). | Adapters grade the other clocks; no JPSF change. |
| A2 | The authority's clock is monotone in practice and NTP-disciplined; `rx`, `a` and `s` come from it. | E and freshness degrade; the capture record shows it. |
| A3 | The provider clock runs at the server clock's rate to within the drift the window W absorbs. | E lags or leads; W is re-measured. |
| A4 | Schedule changes stay within the validation window (scheduled ± 6 h). | Events beyond it are rejected and reported. |
| A5 | A live provider's facts can be given stable ids (the 1.2 patterns, or provider ids). | Duplicates after reconnection; the adapter obligation fails. |
| A6 | No provider is chosen. Every number here (D, W, H) is to be measured, not assumed. | — |
| A7 | One viewer (JP); the design stays multi-viewer capable (Phase 2 decision 5). | — |

### 9.3 Unresolved

All unresolved points are decisions, listed with recommendations in `JPSF-1.3-REVIEW.md` §3 (D1–D20).

---

## 10. Index of proposed fields

Every field this draft proposes, with its purpose. Nothing else is added.

| Where | Field | Purpose | Defined in |
|---|---|---|---|
| Envelope | `kt` | When the engine learnt this revision, on the cursor axis | §1.5 |
| Envelope | `amend` | Update, correction or retraction | §2.1 |
| Envelope | `layer` | Marks finalisation revisions | §3.3 |
| Kind | `pit_entry` (`lap`) | A car in the pit lane before its exit is known | §4.2 |
| Kind | `session_clock` (`segment`, `remaining_s`, `running`) | The provider's official clock | §4.3 |
| Kind | `schedule` (`item`, `segment`, `value`, `reason`) | A changed scheduled value | §4.4 |
| Kind | `entry` (`action`, driver fields, `replaces`, `reason`) | A changed entry list | §4.5 |
| `result` | `provisional` | Whether a result is final | §4.6 |
| Manifest | `provenance.capture` | Batch or live recording | §5.1 |
| Manifest | `session.utc_offset_min`, `utc_offset_source` | Circuit local time | §5.6 |
| Manifest | `streams.<s>.expected_interval_ms`, `expected_interval_source` | Nominal stream rates | §5.4 |
| Manifest | `streams.race_control.id_basis` | Whether message edits can be corrections | §5.4 |
| Capture record | `presentation_delay_ms`, `edge.*`, `upstream`, `backfill`, `finalisation` | Reproduce and audit knowledge time and coverage | §5.2 |
| Snapshot (live captures only) | `freshness.<s>.coverage`, `session.clock.limit_remaining_s`, the reading (`as_known` / `as_finalised`, with K) | Show holes, time limits and which reading is displayed | §5.3, §4.3, D14 |
