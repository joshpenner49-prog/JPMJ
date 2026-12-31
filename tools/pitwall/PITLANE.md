# Pit-lane detection and car locations (Phase 1B)

Private work in `tools/`. Learnt pit lanes and derived locations come from OpenF1 positions, so
they stay in the git-ignored `tools/pitwall/data/` (`geometry/`, `jpsf/*/derived.jsonl`, packages).
Code: `src/geometry.mjs`, `build_geometry.mjs`, `derive_locations.mjs`; tests in
`test/location.test.mjs`. Format: the derived JPSF kind `location` (JPSF.md, version 1.2).

## How it works

1. **Racing line**: our circuit traces (`data/trackmap/`, the F1 timing frame). None has a pit lane.
2. **Pit lane, learnt from the cars**: 3 m grid cells off the racing line (more than 8 m), crossed
   at under 130 km/h by at least 4 different cars; the largest connected area is the pit lane. An
   area cut off from it (a pit entry or exit road running close to the track) is joined only if at
   least 4 cars drive between the two within 20 s.
3. **Per car, causal**: each position sample is classified using only it and earlier samples:
   `track` (within 12 m of the racing line), `pit_lane`, or `off_track` (neither); a zone changes
   after 2 samples. Stationary = moved less than 1.5 m for 2 s; moving again after 2.5 m.
   A change is stamped with the time of the sample that confirmed it.
4. **Quality gate per session**: the provider's own evidence must agree. Every pit-out lap in the
   timing must begin in the detected pit lane (at least 95%, at least 2 laps checkable). A session
   that fails gets **no** locations, and its manifest says why.
5. **In the store**: a location is shown only while the car's position is current, and combined
   with provider facts: `pit_stop` needs both a stop in the pit lane and a provider pit record.

## The states (what the map can show)

| JP's state | What Pit Wall reports | Evidence |
|---|---|---|
| On track | `on_track` / `stopped_on_track` | position within 12 m of the racing line (derived) |
| In pit lane | `pit_lane` | inside the learnt pit lane (derived), plus `provider_pit` when a provider pit record covers the moment |
| Stationary during a pit stop | `pit_stop` | stopped in the pit lane **and** a provider pit record |
| Stopped in the pit lane otherwise | `stopped_in_pit_lane`, with `stationary_since` | qualifying and practice (no provider pit data), red-flag holds |
| Suspended | `location.suspended: true`; tower status `suspended` | session status (provider) |
| Position delayed | `position_xy.state: "delayed"`, location still shown | sample 1.5–10 s old |
| Position unavailable | `lost`, `loading`, `unavailable`, `error`: **no location** | |
| Off track | `off_track` / `stopped_off_track` | neither on the racing line nor in the pit lane |
| Garage | **not reported** | see below |

Each car's location carries `derived: true` and the method. `zone_since` and `stationary_since`
let the map show how long a car has been in the pit lane or stopped.

### Why there is no "garage"

Position data shows that a car in its garage keeps sending its **last fix**, frozen, at its pit box
(it reports nothing only before its very first fix of the session: those (0,0) samples are already
rejected). At Silverstone, each car's qualifying parking spot was close to its race pit-stop
spot, mostly along the lane. Team-mates share a box, and some cars parked well away from it
(weighbridge, pit-exit queue). Garage and box cannot be told apart from positions, so Pit Wall says
"stopped in the pit lane since …" and never "garage". A long stop is worded as exactly that.

## Validation

Figures measured from OpenF1 data (stop counts, offsets, car numbers, areas, sample counts) are not
in this public copy; they are kept in the private record (`tools/pitwall/data/private-docs/`,
git-ignored). What follows states what was checked and whether it passed.

### Against provider pit records

Silverstone 2026 race, Interlagos 2024 race and Silverstone 2026 sprint: **every provider pit
stop was found** as a pit-lane visit. Each visit starts a few seconds before the official entry
line and ends a few seconds after the official exit line (longer at Interlagos), and the stationary
time is slightly longer than the provider's stop time.

The offsets are by definition: Pit Wall marks where a car leaves and rejoins the racing line, and
the provider times the pit entry and exit lines. Interlagos's long pit exit (to Curva do Sol) gives
the larger exit figure. The stationary time is consistently longer than the provider's stop time
(it includes the final roll-in and roll-out); it is reported, not tuned away.

Visits during a race that no provider pit record explains: one per race, both retirements into
the pits.

### Without provider pit data

- **Melbourne 2023** (OpenF1 has no pit records): detected pit-lane visits equal f1db's pit-stop
  count for **every car**. f1db counts red-flag pit-lane holds as stops, and so do the visits.
- **Every checkable pit-out lap begins in the detected pit lane**, in all eight sessions (Austria
  Q1–Q2 are not checkable: positions rejected for the provider clock fault).

### Red flags and red-flag pit-lane holds

Checked at Interlagos 2024, the three Melbourne 2023 stoppages and Monaco 2026 Q1: most cars are
stopped in the pit lane and the crashed cars are stopped on track.

Tested at 40% and 60% of every stoppage: no car with a current position is shown moving on track,
at least 10 are in the pit lane, and every location carries `suspended`.

Not every car is still under a red flag, and the data shows it. In one Melbourne 2023 stoppage a
few cars drove a full lap. Race control waved blue flags for them during the stoppage. Lapped cars were released to unlap themselves before the standing
restart. Pit Wall shows them on track, correctly; a rule that cars cannot move under a red flag would
have hidden a real event.

### Robustness

- **Leave-one-out (Silverstone, four sessions)**: a pit lane learnt from the other three gives the
  same location state on every one of every session's samples. Learning the lane
  from the session itself is not a hidden dependency.
- **Causal**: deriving from the first 60% of each session gives exactly the same events as the full
  run, up to that point (tested on all eight sessions).
- **Replay**: locations travel in the session packages (a latest-only kind, so keyframes and
  compaction keep them exact). The 1A equivalence tests now include them: every cold seek and every
  playback check, with rewinds and jumps, equals the full session. While positions are loading, no
  location is claimed.

## Circuits

| Circuit | Type | Pit lane learnt | Locations | Notes |
|---|---|---|---|---|
| Silverstone | permanent | one piece | **reliable** | four sessions, all checks pass |
| Interlagos | permanent | yes | **reliable** | long pit exit: the visit ends well after the exit line |
| Albert Park | park street circuit | yes | **reliable** | validated without provider pit data (f1db) |
| Monaco | street | exit road to Sainte Dévote joined | **reliable, with a caveat** | narrow pit lane; the exit road runs close to the track, so for a moment a car leaving the pits reads `track` |
| Red Bull Ring | permanent | entry road joined | **reliable for Q3**; Q1–Q2 had no usable positions (provider clock fault) | |
| Hungaroring | permanent | entry road joined | **withheld** | the provider's positions around the pit lane were rejected in Phase 0 (a clock fault during the pit window); the gate failed (no pit-out lap began in the lane), so no locations are shown |

Pit entry and exit roads that run within about 8 m of the racing line cannot be separated from the
track by position alone. There a car reads `track` for a few seconds (Austria, Hungary, Monaco).
That is the main geometric limit, and the reason entry and exit times are not used as official
pit-lane times.

## Limits

- **Learnt, not surveyed.** A circuit needs at least one session of good positions. A circuit that
  changes its pit lane needs relearning. Only the six circuits above have geometry.
- **No garage state** (above).
- **The pit-entry and exit lines are not known**: entry and exit times are where the car leaves and
  rejoins the racing line. The provider's pit records remain the official pit-lane times.
- **Quality gate needs pit-out laps**: a session with fewer than 2 checkable ones gets no locations.
- **Stationary time** reads slightly longer than the provider's stop time.
- **Licence**: the geometry is derived from OpenF1 positions and stays private with them.
