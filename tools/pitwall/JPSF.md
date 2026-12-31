# JP Session Format (JPSF) — version 1.0

The one internal data format for JP Pit Wall. Every timing, tyre, position, telemetry,
race-control and weather fact that Pit Wall shows arrives as a JPSF event. Provider adapters
translate their own data into JPSF; nothing after an adapter reads a provider's format.

Historical replay, simulated sessions and (later) live sessions all use this format and the
same store (`tools/pitwall/src/store.mjs`). The panels cannot tell them apart except by the
mode the session declares, which they always display.

Status: **stable foundation, 1.0**. Changes follow section 9.

---

## 1. Principles

These are rules of the format, not suggestions. The validator and store enforce them.

1. **Unknown is `null`, never zero.** A missing lap time, gap, temperature or height is `null`.
   Zero means a measured zero. The interface shows "–" or "Not available" for `null`.
2. **Facts come from the provider; computed values say so.** Where JPSF carries a value the
   provider did not send directly, the event has a `derived` note saying how it was obtained.
   Where the store computes something (personal bests, tyre age), its output says `derived`.
3. **Gap to leader and interval are separate fields** with separate values. Neither is ever
   computed from the other or from lap times.
4. **Time is the provider's time.** `t` is when the fact happened according to the source. The
   time we received it is `rx`. They are never swapped or merged.
5. **Nothing from the future.** At replay time T the store reveals only what was knowable at T:
   a lap time appears when the lap ends, a sector when it is completed, a stint's length only as
   laps are driven. Adapters must not add fields that leak later knowledge (for example a stint's
   final lap).
6. **Rejected data is never shown.** Records that fail validation, or that an adapter's quality
   checks reject, go to a quality report with the reason. They are not repaired, guessed or
   moved.
7. **Positions are never invented.** A car's position is the last accepted sample, with its age.
   No extrapolation. A marker with an old sample says "position delayed".
8. **Editorial content is not JPSF.** JP's Race Desk posts live in their own system and their
   own panel. They are never events in a session stream.

---

## 2. A session on disk

A JPSF session is two things:

| Part | File (historical) | Contents |
|---|---|---|
| Manifest | `manifest.json` | What the session is: identity, drivers, coordinate frame, provenance, which streams exist. |
| Events | `events.jsonl` | One event per line, sorted by `t`, `seq`, `id`. (Large sessions may later be split into time chunks; the events themselves do not change.) |

A live session sends the manifest first, then events over the connection. The store does not
care how events arrive, in what order, or how many times.

Times are **integer milliseconds since 1970-01-01 UTC** throughout.

---

## 3. The manifest

An invented example (no real session, driver or time):

```json
{
 "jpsf": "1.0",
 "session": {
  "id": "example-00001",
  "season": 2030,
  "event": "Example Grand Prix",
  "event_source": "invented",
  "country": "Nowhere",
  "circuit_id": "example",
  "circuit_name": "Example Circuit",
  "type": "RACE",
  "format": "laps",
  "scheduled_start": 1900000000000,
  "scheduled_end": 1900007200000,
  "laps_scheduled": 50,
  "laps_scheduled_source": "invented",
  "laps_completed_by_winner": 50
 },
 "drivers": [ { "number": 7, "code": "AAA", "first_name": "Alex", "last_name": "Example",
                "team": "Example Racing", "colour": "#3366CC" } ],
 "frame": { "name": "f1-timing", "units": "dm", "trackmap": "example" },
 "provenance": { "provider": "simulated", "mode": "historical", "retrieved": "2030-01-01T00:00:00+00:00",
                 "source_ref": { "session_key": 1 }, "terms": "…" },
 "streams": { "timing": { "available": true }, "telemetry": { "available": false, "note": "…" } },
 "notes": [ "…" ]
}
```

| Field | Type | Meaning |
|---|---|---|
| `jpsf` | string | Format version, `"MAJOR.MINOR"`. The store accepts major version 1. |
| `session.id` | string | Unique, stable id. Prefixed by provider for historical files. |
| `session.season` | int | Championship year. |
| `session.event` / `event_source` | string \| null | Official event name and where it came from. |
| `session.circuit_id` | string \| null | Our circuit id: the file in `data/trackmap/` and `data/circuit3d/`. `null` if we have no map. |
| `session.circuit_name` | string | Display name from the provider. |
| `session.type` | enum | `FP1` `FP2` `FP3` `SQ` (sprint qualifying) `SPRINT` `Q` `RACE`, or `unknown`. |
| `session.format` | enum | `laps` (race, sprint: a lap count) or `timed` (practice, qualifying: a clock). |
| `session.scheduled_start` / `scheduled_end` | ms | Scheduled window. Not the actual start: that is a `session_status` event. |
| `session.laps_scheduled` / `laps_scheduled_source` | int \| null, string \| null | Scheduled race distance in laps, and its source. `null` when not known: the interface shows "–", never a guess. |
| `session.laps_completed_by_winner` | int \| null | Historical only, from the result. |
| `drivers[]` | list | Entry list. `number` (int, unique), `code` (3 letters), `first_name`, `last_name`, `team`, `colour` (`#RRGGBB` or null). |
| `frame` | object | Coordinate frame of `position` events. `f1-timing` / `dm` is F1's timing-map frame in decimetres, the same frame as our `data/trackmap/*.json` traces (proved in Phase 0: median 0.1 m). `trackmap` names the map to draw on. |
| `provenance.provider` | string | Who supplied the data (`openf1`, `simulator`, a licensed provider…). |
| `provenance.mode` | enum | `historical`, `live` or `simulated`. Shown on every panel. |
| `provenance.retrieved` | ISO time | When a historical file was fetched. |
| `provenance.source_ref` | object | The provider's own ids, for audit. |
| `provenance.terms` | string | The licence position, in plain words. |
| `streams.<stream>` | object | `available` (bool) and an optional `note`. A stream marked unavailable shows as **UNAVAILABLE**, never as empty-but-live. |
| `notes[]` | strings | Known limits of this session's data, shown in the data-quality view. |

---

## 4. The event envelope

Every event has the same outer shape:

```json
{ "id": "lap/7/12", "kind": "lap", "t": 1900001000000, "rx": null, "driver": 7,
  "data": { … }, "rev": 0, "derived": { "method": "…", "from": "…" } }
```

| Field | Type | Required | Meaning |
|---|---|---|---|
| `id` | string | yes | Stable identity of the fact (section 4.1). |
| `kind` | string | yes | One of the kinds in section 5. |
| `t` | int ms | yes | When it happened, by the source's clock. |
| `rx` | int ms \| null | yes | When our system received it. `null` in historical files (unknown). Live adapters must set it. |
| `driver` | int \| null | yes | Car number for driver-specific kinds; `null` otherwise. Must be in the manifest's entry list. |
| `data` | object | yes | The kind's fields (section 5). |
| `rev` | int | no | Revision. A provider correction to the same fact carries a higher `rev`. Default 0. |
| `seq` | int | no | The provider's own order, for events with the same `t` (two race-control messages in the same second). Events sort by `t`, then `seq`, then `id`. |
| `derived` | object | no | Present when any part of the event was derived rather than sent: `method` (plain words), optional `from` (an event id) and `fields` (which fields). |

### 4.1 Identity, duplicates and corrections

The `id` is built from what the fact *is*, not when it arrived, so the same fact always gets
the same id, from any connection, after any reconnect:

| Kind | Id pattern |
|---|---|
| `lap` | `lap/<driver>/<lap number>` |
| `lap_deleted` | `lap_deleted/<driver>/<lap number>/<t>` (race control can delete the same lap twice, for two offences) |
| `stint` | `stint/<driver>/<stint number>` |
| `result` | `result/<driver>` |
| sampled kinds (`position`, `car`, `gap`, `order`, `weather`) | `<kind>/<driver or blank>/<t>` |
| `pit` | `pit/<driver>/<exit t>` |
| `race_control` | `race_control/<t>/<hash of message>` |
| `session_status`, `track_status` | `<kind>/<t>/<status>` |
| `sector_flag` | `sector_flag/<t>/<sector>/<flag>` (two flags can change in the same second) |

When an event arrives with an `id` the store already holds:

| Case | Result |
|---|---|
| Same content | **Duplicate**: dropped, counted. |
| Different content, higher `rev` | **Correction**: replaces the old version, counted. |
| Different content, same `rev`, newer `rx` | **Correction** (live providers that update in place). |
| Different content, otherwise | **Stale correction**: the older or equal version is ignored, counted. An out-of-order delivery can never overwrite a newer fact. |

For sampled values (gaps, positions), newer *facts* have newer `t`. The store answers "value at
time T" from the sample with the latest `t` at or before T, whatever order samples arrived in.

---

## 5. Event kinds

Each kind belongs to one **stream**. Streams are the unit of freshness (section 6).

| Stream | Kinds |
|---|---|
| `session` | `session_status`, `track_status`, `sector_flag` |
| `timing` | `lap`, `lap_deleted`, `order`, `gap` |
| `tyres` | `stint`, `pit` |
| `positions` | `position` |
| `telemetry` | `car` |
| `race_control` | `race_control` |
| `weather` | `weather` |
| `result` | `result` |

Common value types:

- **Gap**: `{ "s": number | null, "laps": int }` or `null`. Same lap: `{"s": 4.5, "laps": 0}`.
  Lapped: `{"s": null, "laps": 1}` ("+1 LAP"). Unknown: `null`. The leader's own gap is whatever
  the provider sends (often `{"s": 0, "laps": 0}`), never filled in.
- **Seconds** values are numbers with the provider's precision (usually 3 decimals). Never rounded
  by adapters.

### `session_status`
Stream `session`, `driver: null`. The session's state changed.

| Field | Type | Meaning |
|---|---|---|
| `status` | enum | `started`, `suspended`, `finished` (chequered flag), `ended` (session closed), `aborted`. Before any `session_status`, a session is `scheduled`. |

### `track_status`
Stream `session`, `driver: null`. Track-wide condition.

| Field | Type | Meaning |
|---|---|---|
| `status` | enum | `green`, `yellow` (track-wide), `double_yellow` (track-wide), `vsc`, `vsc_ending`, `sc`, `sc_ending` (safety car in this lap), `red`, `chequered`. |

### `sector_flag`
Stream `session`, `driver: null`. A local flag in one marshalling sector.

| Field | Type | Meaning |
|---|---|---|
| `sector` | int | The provider's marshalling sector number (not timing sectors 1–3). |
| `flag` | enum | `yellow`, `double_yellow`, `clear`. |

### `lap`
Stream `timing`. One lap by one driver. `t` is the lap's start (crossing the timing line; for
lap 1 of a race, the start).

| Field | Type | Meaning |
|---|---|---|
| `lap` | int ≥ 1 | Lap number. |
| `time_s` | number \| null | Lap time. `null` if the provider has none (often lap 1, laps ending in the pits, retirements). |
| `sectors_s` | [n\|null, n\|null, n\|null] | Timing sectors 1–3. |
| `pit_out` | bool \| null | Lap began in the pit lane. |
| `speeds_kph` | object | `i1`, `i2` (intermediates), `trap` (speed trap). Each number or null. |
| `minisectors` | [[status…] ×3] | Provider mini-sector statuses per sector: `normal`, `personal_best`, `session_best`, `pit`, `unknown`, or null. |
| `minisectors_verified` | bool | Whether the provider's mini-sector colours are verified. OpenF1's are not ("may not always align with TV"), so the interface must not colour from them while this is false. |

Reveal rule: the lap exists from `t`; each sector time from the moment it is completed
(`t` + sum of sectors so far); the lap time from `t + time_s`. When a sector time is missing, the
later sectors and lap time are revealed only by the lap time.

### `lap_deleted`
Stream `timing`. Race control deleted a lap time (usually track limits). `t` is the message time.

| Field | Type | Meaning |
|---|---|---|
| `lap` | int | Lap number deleted. |
| `reason` | string | As stated, e.g. `track limits at turn 4`. |

Adapters emit this only when the deleted time in the message matches that lap's recorded time
(otherwise it goes to the quality report). A deleted lap never counts as a personal or session
best from `t` onward.

### `order`
Stream `timing`. The driver's position in the provider's official running order changed.

| Field | Type | Meaning |
|---|---|---|
| `position` | int ≥ 1 | Running-order position. |

### `gap`
Stream `timing`. Timing gaps as the provider published them.

| Field | Type | Meaning |
|---|---|---|
| `to_leader` | Gap \| null | Gap to the race leader. |
| `interval` | Gap \| null | Gap to the car directly ahead in the running order. |

### `stint`
Stream `tyres`. A tyre stint began. `t` is the start of the stint's first lap.

| Field | Type | Meaning |
|---|---|---|
| `stint` | int ≥ 1 | Stint number. |
| `compound` | enum | `soft`, `medium`, `hard`, `intermediate`, `wet`, `unknown`. |
| `lap_start` | int | First lap on these tyres. |
| `age_at_start` | int \| null | Laps already on the tyres when fitted (0 = new). |

There is deliberately no end lap: a stint ends where the next one starts, so a replay never shows
how long a stint will last.

### `pit`
Stream `tyres`. A completed pit-lane transit. `t` is the pit-lane exit.

| Field | Type | Meaning |
|---|---|---|
| `lap` | int \| null | Lap the stop was made on. |
| `entry_t` | ms \| null | Pit-lane entry. |
| `exit_t` | ms | Pit-lane exit. |
| `lane_s` | number \| null | Total time in the pit lane. |
| `stop_s` | number \| null | Time stationary. A different quantity from `lane_s`: never substitute one for the other. |

A pit transit is not a tyre change. Tyre changes are `stint` events. (A drive-through penalty is
a pit transit with no new stint.)

### `position`
Stream `positions`. Where the car was. Coordinates are in the manifest's `frame`.

| Field | Type | Meaning |
|---|---|---|
| `x`, `y` | number | Position in the frame. |
| `z` | number \| null | Height in the frame. `null` when the provider sent 0 with real x, y (unknown, not sea level). |

Only accepted samples are events. An adapter's position grading (section 8) decides what is
accepted.

### `car`
Stream `telemetry`. One telemetry sample. All fields optional; send only channels actually
received.

| Field | Type | Meaning |
|---|---|---|
| `speed_kph` | number \| null | |
| `throttle_pct` | number \| null | 0–100. |
| `brake` | number \| null | 0–100. Some providers only send 0 or 100 (on/off): the manifest's notes must say so. |
| `gear` | int \| null | 0 (neutral) to 8. |
| `rpm` | number \| null | |
| `channels` | object | Any other channel by name, e.g. future active-aero or energy channels. Never DRS for 2026+ (it no longer exists) unless a provider actually sends a value. |

### `race_control`
Stream `race_control`. A message from race control, kept whole.

| Field | Type | Meaning |
|---|---|---|
| `category` | enum | `flag`, `safety_car`, `session`, `penalty`, `investigation`, `track_limits`, `other`. Our grouping, for the interface. |
| `provider_category` | string | The provider's own category, verbatim. |
| `flag` | string \| null | e.g. `yellow`, `double_yellow`, `blue`, `black_and_white`, `green`, `clear`, `red`, `chequered`. |
| `scope` | string \| null | `track`, `sector`, `driver`. |
| `sector` | int \| null | Marshalling sector. |
| `lap` | int \| null | Lap at the time. |
| `message` | string | Full text, unedited. |

`driver` in the envelope is the car the message is about, if any.

### `weather`
Stream `weather`, `driver: null`.

| Field | Type | Meaning |
|---|---|---|
| `source` | enum | `circuit` (measured at the track) or `forecast`. A forecast is never shown as a measurement. |
| `air_c`, `track_c` | number \| null | °C. |
| `humidity_pct` | number \| null | 0–100. |
| `pressure_hpa` | number \| null | hPa (= mbar). |
| `rain` | bool \| null | Rainfall detected. |
| `wind_ms` | number \| null | m/s. |
| `wind_dir_deg` | number \| null | 0–359, direction the wind comes from. |

### `result`
Stream `result`. A driver's classification. `t` is when it became known (chequered flag for
historical files).

| Field | Type | Meaning |
|---|---|---|
| `position` | int \| null | Classified position; null if not classified. |
| `status` | enum | `classified`, `dnf`, `dns`, `dsq`. |
| `laps` | int \| null | Laps completed. |
| `gap` | Gap \| null | Gap to winner. |
| `time_s` | number \| null | Race time. |
| `points` | number \| null | |

---

## 6. Freshness

Freshness is **per stream**. A working timing feed says nothing about positions.

| Label | Meaning |
|---|---|
| **LIVE** | Live mode, data arriving on time. |
| **DELAYED** | Live mode, data older than the stream's delay threshold. |
| **STALE** | Live mode, data older than the stale threshold: must not be presented as current. |
| **DISCONNECTED** | Live mode, the connection is down. |
| **HISTORICAL** | A recorded session. Never presented as live. |
| **SIMULATED** | Generated data, for development and demos. Never presented as real. |
| **UNAVAILABLE** | The session has no such stream. |

Live thresholds (age = now − last `rx` on the stream; event-driven streams use the connection
heartbeat):

| Stream | Delayed after | Stale after |
|---|---|---|
| `timing` | 10 s | 30 s |
| `positions` | 2 s | 10 s |
| `telemetry` | 2 s | 10 s |
| `weather` | 120 s | 300 s |
| `session`, `tyres`, `race_control`, `result` | 10 s (heartbeat) | 30 s (heartbeat) |

In historical and simulated modes the label stays HISTORICAL / SIMULATED, and the store also
reports each stream's **age at the replay time** and a `gap` flag when the recording itself has
no data for longer than the stale threshold, so a hole in the record is visible during replay.

Per car, the position also has its own state:

| State | Rule |
|---|---|
| `fresh` | Latest accepted sample at most 1.5 s old. |
| `delayed` | 1.5 s to 10 s old. Shown at that position, labelled "position delayed". |
| `lost` | Older than 10 s, or none. Not drawn as a car on track. |
| `pit` | Inside a pit-lane transit (`entry_t` ≤ T < `exit_t`). |

---

## 7. What the store reconstructs

`SessionStore.snapshot(T)` returns the session as it stood at T, built only from events
revealed by T:

- **Session**: status, track status, active sector flags, current lap (leader's lap in progress)
  and scheduled total, elapsed time since the start, and in timed sessions the scheduled time
  remaining.
- **Tower row per driver**: official position (from the `result` once revealed, otherwise
  `order`), gap to leader and interval (as published, with their age, and `gap_stale` once the
  latest gap is older than 30 s: a stale gap must never be shown as current), current lap, last lap,
  best lap, sectors of the latest lap with their reveal state, personal-best and session-best
  marks (`derived`), deleted laps, tyre compound, tyre age (`derived`: `age_at_start` + laps since
  `lap_start`), stint history, completed pit stops, in-pit state, and a status:
  `not_started`, `running`, `out_lap`, `pit`, `finished`, `no_timing`, `retired`, `dns`, `dsq`.
  The store never infers a retirement: a car that stops reporting is `no_timing` until a
  `result` says otherwise. A car can be `retired` and still classified (it covered enough
  distance). Cars without a position are ordered by laps completed, as official classifications
  order retirements. Official laps come from the `result` (`result.laps`); `lap.completed` is the
  timing count, which can include a lap finished after the leader took the flag.
- **Bests are only marked when complete.** Session-best marks (purple) need every driver's laps to
  be present without gaps up to T (`bests_complete`). If any are missing the marks are withheld and
  the snapshot says why.
- **Map**: each car's last accepted position with its age and state (section 6).
- **Race control**: all messages up to T, in time order.
- **Weather**: the latest reading, with its own time and age.
- **Freshness**: per stream, as section 6.

---

## 8. Adapter obligations

An adapter is the only code that knows a provider. It must:

1. Map every field to JPSF, putting `null` wherever the provider has no value.
2. Build ids as in section 4.1.
3. Validate and reject: malformed records, impossible values, unknown drivers, times far
   outside the session window. Every rejection goes to the session's quality report with its
   reason and examples.
4. Grade positions before accepting them, and document its rules. The OpenF1 adapter's rules,
   from the Silverstone and Hungary 2026 checks: drop `0,0` samples; drop repeated x, y that a car
   cannot have stayed at; drop isolated stray samples; reject whole laps where the car's own
   timing-line crossing disagrees with the timing stream by more than 1 s beyond the sample
   spacing (a drifting position clock).
5. Mark anything derived with `derived`.
6. Never emit future knowledge (section 1.5).
7. State the licence position in `provenance.terms`.

---

## 9. Versioning

- **Minor (1.x)**: additions only: new kinds, new optional fields, new enum values in fields
  documented as open (`race_control.flag`, `car.channels`). Consumers must ignore kinds they do
  not know (the store counts them as `ignored_unknown_kind`) and fields they do not use.
- **Major (2.0)**: anything that changes or removes the meaning of an existing field. Requires a
  new store major version and conversion of stored sessions.
- The spec, the validator (`src/jpsf.mjs`) and the tests change together. A test checks that every
  kind documented here is known to the validator and vice versa.
