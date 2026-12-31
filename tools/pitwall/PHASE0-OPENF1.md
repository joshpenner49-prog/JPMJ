# JP Pit Wall, Phase 0: OpenF1 findings

Checked 31 December 2026 from openf1.org, openf1.org/docs and api.openf1.org.
Raw responses are cached locally in `tools/pitwall/data/` (git-ignored, never committed).
Figures measured from OpenF1 data are not in this public copy: they are kept in the private record
(`tools/pitwall/data/private-docs/`, git-ignored). Prices, rate limits and quotations below are from
openf1.org's own pages, not from its data.

---

## 1. Licence and terms — the answer is "not for us yet"

Quoted from openf1.org:

- Both access tiers are labelled **"Personal use"**:
  - **Community, free:** "Historical data | Personal use", "All historical sessions since 2023",
    "No authentication required", "Up to 3 requests per second and 30 requests per minute".
  - **Sponsor, €9.90 / month:** "Historical + Live data | Personal use", "Live data during sessions
    with REST, MQTT, and WebSocket", "Up to 6 requests per second and 60 requests per minute",
    up to 10 concurrent MQTT/WebSocket connections.
- FAQ, "What can I use OpenF1 for?": "OpenF1 is intended for educational purposes, personal learning
  projects, research, and non-commercial fan engagement. For other use cases, please contact us to
  discuss appropriate licensing and ensure compliance with all applicable rights."
- Footer: "© OpenF1. Licensed under CC BY-NC-SA 4.0." … "All data provided by this platform is
  aggregated from public sources and is intended solely for non-commercial analysis and fan
  engagement. It is not intended to replace official Formula 1 data feeds, broadcast systems, or
  licensed commercial products."
- "It is not associated, affiliated, endorsed, or sponsored by Formula One World Championship
  Limited, Formula One Management, Formula One Licensing B.V., or any of their subsidiaries."
- "The project does not claim ownership of Formula 1 data, trademarks, or broadcasts."
- Credit: "credits are not required in your project".
- "Live" means from 30 minutes before a session until 30 minutes after it; outside that window
  data is historical and free. Live delay: "typically … about 3 seconds after live events".

**What this means for JPMJ**
- JPMJ carries affiliate links and analytics, so it is not clearly "non-commercial fan engagement".
- Even the paid tier is "personal use", so paying €9.90 does **not** licence live data for the site.
- OpenF1 says it does not own the data. Any licence it gives cannot cover Formula 1's own rights.
- The GitHub repo is **public**, so committing OpenF1 data there would itself be redistribution.
  Raw data stays out of git.

**Allowed now, by its terms:** private development and research with historical data, which is
what Phase 0 to 2 do. **Not allowed until cleared:** showing OpenF1 data on jpmotorsportjournal.com
or committing it to the public repo.

---

## 2. What the API provides (18 endpoints)

car_data, drivers championship (beta), teams championship (beta), drivers, intervals, laps, location,
meetings, overtakes, pit, position, race_control, sessions, session_result, starting_grid,
stints, team_radio, weather. JSON or CSV. Filters on any field, including date ranges.

Checked on real 2026 sessions:

| Endpoint | Real 2026 sample | Notes for Pit Wall |
|---|---|---|
| sessions | Every 2026 race and sprint | Session keys for the archive. |
| session_result | Checked against the official result for Hungary 2026: it matches | `dnf`, `dns`, `dsq`, `gap_to_leader`, `duration`. |
| laps | Per lap: S1–S3, lap time, speed traps, pit-out flag, mini-sector `segments_*` | Lap and sector times, but no PB / session-best flags: those must be worked out from the full session, never from "fastest visible so far". |
| intervals | `gap_to_leader` and `interval` as separate fields, updated every few seconds | Exactly the split the brief asks for. |
| position | Running order changes with timestamps | Official order for the tower. |
| pit | `lane_duration` (pit lane time) and `stop_duration` (stationary time), separate | Stop time is missing on some stops; missing ones stay "–". |
| stints | Compound, lap start/end, `tyre_age_at_start` | Soft/Medium/Hard seen; INTERMEDIATE/WET exist in the docs. |
| race_control | Category, flag, scope, sector, lap, driver, full text | The full message list for each session. |
| weather | Air, track, humidity, pressure, rain, wind speed/direction, at regular intervals | Circuit measurements, not forecasts. |
| car_data | Several samples a second: speed, throttle, brake, gear, rpm, `drs` | **2026: `drs` is null on every sample** (DRS no longer exists). **Brake is only 0 or 100** (on/off, not pressure). Nothing on active aero, Overtake mode or battery. |
| location | Several samples a second: x, y, z | See section 3. |
| overtakes | Overtaking and overtaken driver, position, time | Useful for the analysis layer. |
| team_radio | Links to audio recordings | **Leave out**: broadcast audio is exactly what the brief rules out. |
| starting_grid | "No results found" for Silverstone 2026 | Grid has to come from elsewhere or from `position` at the start. |

---

## 3. Car positions on our maps

**Alignment: exact, with no fitting.** OpenF1 positions are in the same coordinates as our
`data/trackmap/<id>.json` (F1's timing trace, decimetres). Measured on Silverstone and Hungary
2026, cars sit on the trace to well within a car's width, apart from isolated glitch samples (the
distances are in the private record). So cars can go straight onto the maps the circuit guides
already use. One map system.

**Data quality: varies by race, so every race must be graded.**

Silverstone 2025 and 2026 were clean: frequent updates, no held positions, no backward jumps.
Hungary 2026 was not: parts of the race had backward jumps, and later parts updated far less often,
with most samples repeating the previous position. (Rates and counts are in the private record.)

Two separate faults in Hungary:
1. **Held positions**: new samples keep repeating the old position for several seconds, then
   the car jumps forward.
2. **Time-shifted blocks**: a run of samples is stamped a few seconds wrong, so the car appears to
   jump back along the lap (its height jumps with it).

Drawn as-is, either would show cars where they are not. Rules for the ingest:
- Grade every session with `tools/pitwall/check_positions.py` before use.
- A held position is shown as held: the marker stops and is labelled "position delayed". It is
  never animated forward by guesswork.
- Time-shifted blocks are rejected, not repaired, and logged in the data-quality report.
- Development and tests start on clean races (Silverstone 2026), with Hungary 2026 kept as the
  test case for the fault handling.

---

## 4. Live data (for Phase 6)

OpenF1's live tier is MQTT/WebSocket with ~3 s delay, but it is personal use only, so it is not
an option for the site unless OpenF1 grants a different licence and the underlying rights are
clear. The licensed-provider survey (Sportradar, Hyprace, Formula 1's own data licensing)
continues; none has been contacted.

---

## 5. Draft email to OpenF1 (for JP to send from his own address)

Their contact page is openf1.org/contact.

> Subject: Licensing question: historical data on an independent F1 journal
>
> Hi,
>
> I run JP Motorsport Journal (jpmotorsportjournal.com), a one-person independent Formula 1
> publication. I'm building a race replay and analysis section and would like to use OpenF1
> historical data in it. The site carries some affiliate links and analytics, so I want to check
> rather than assume it counts as non-commercial.
>
> What I have in mind:
> - Downloading completed sessions once, storing them, and serving them as files from my site
>   (visitors would not call your API).
> - Showing timing, positions on a track map, tyres, pit stops, race control and weather for past
>   sessions, with OpenF1 credited and linked on every page that uses it.
> - No team radio audio, and nothing presented as official F1 data.
>
> My questions:
> 1. Is this allowed under your terms for a site like mine? If not, do you offer a licence that
>    would cover it, and on what terms?
> 2. Is storing and re-serving the data as files acceptable, or should it always be fetched from
>    your API?
> 3. Would live data during sessions ever be available for this kind of site?
> 4. Is there any attribution wording you'd like used?
>
> Thanks for building OpenF1.
>
> JP

(Fill in his name and sign-off as he likes. It should be sent from his own address.)
