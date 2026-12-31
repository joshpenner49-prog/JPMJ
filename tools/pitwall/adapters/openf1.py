#!/usr/bin/env python3
"""
JP Pit Wall: OpenF1 -> JPSF adapter (historical sessions only).

  python3 tools/pitwall/adapters/openf1.py <session_key> <trackmap id> [--facts <reference.json>]
  e.g. python3 tools/pitwall/adapters/openf1.py 11326 gb-1948 --facts tools/pitwall/data/reference/11326.json

--facts supplies what OpenF1 lacks (scheduled race laps, official event name) from another
source, recorded in the manifest with that source.

Reads OpenF1 responses (fetched once and cached in tools/pitwall/data/, git-ignored),
validates them, converts them to JPSF 1.0 (see tools/pitwall/JPSF.md) and writes:

  tools/pitwall/data/jpsf/<session_key>/manifest.json   session, drivers, provenance, streams
  tools/pitwall/data/jpsf/<session_key>/events.jsonl    one JPSF event per line, sorted by t
  tools/pitwall/data/jpsf/<session_key>/quality.json    every rejected record, counted and sampled

This is the ONLY file that knows OpenF1's field names. Everything after it reads JPSF.

OpenF1 terms: personal use. Nothing written here is committed (the repo is public) or published.

Position grading (the faults found in Phase 0, Hungary 2026):
  zero            x = y = z = 0: the car is not on the timing system. (z alone = 0 with real
                  x, y is kept with z = null: the height is unknown, not zero.)
  stale_repeat    the same x, y repeated (z may still change) while the car was in fact moving (the next new
                  sample is more than 50 m away). The first sample of the run is kept: it was
                  true at its own time. The repeats are not, so they are dropped and the
                  position simply ages (the store then reports it as delayed).
  time_conflict   two different positions with the same timestamp.
  outlier         one or two samples that jump more than 30 m backwards and are back on course
                  within 2 s (a stray timestamp). Only those samples are dropped.
  time_inconsistent
                  the position stream disagrees with the timing stream: the lap start in the
                  lap data falls more than 1 s outside the pair of samples either side of the
                  car's own crossing of the timing line (a drifting position clock),
                  or the car jumps more than 30 m backwards on the racing line and stays there.
                  (A lap start with no position samples within 3 s is a gap, not a fault.) Timestamps in that
                  stretch cannot be trusted, so every sample in the laps either side is dropped.
                  Nothing is repaired or moved: rejected samples are never shown.
"""
import hashlib, json, math, os, re, sys
from datetime import datetime, timezone

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
PITWALL = os.path.dirname(HERE)
ROOT = os.path.dirname(os.path.dirname(PITWALL))
sys.path.insert(0, PITWALL)
from check_positions import fetch  # noqa: E402  (cached GET, rate-limited)

JPSF_VERSION = "1.0"
SESSION_TYPES = {"Practice 1": "FP1", "Practice 2": "FP2", "Practice 3": "FP3", "Sprint Qualifying": "SQ",
                 "Sprint Shootout": "SQ", "Sprint": "SPRINT", "Qualifying": "Q", "Race": "RACE"}
COMPOUNDS = {"SOFT": "soft", "MEDIUM": "medium", "HARD": "hard", "INTERMEDIATE": "intermediate", "WET": "wet"}
MINISECTOR = {2048: "normal", 2049: "personal_best", 2051: "session_best", 2064: "pit", 0: None}
SESSION_MSG = {"SESSION STARTED": "started", "SESSION RESUMED": "started", "SESSION SUSPENDED": "suspended",
               "SESSION FINISHED": "finished", "SESSION ENDED": "ended", "SESSION ABORTED": "aborted"}
SAFETY_CAR_MSG = [("VSC DEPLOYED", "vsc"), ("VSC ENDING", "vsc_ending"),
                  ("SAFETY CAR DEPLOYED", "sc"), ("SAFETY CAR IN THIS LAP", "sc_ending")]
TRACK_FLAG = {"GREEN": "green", "CLEAR": "green", "YELLOW": "yellow", "DOUBLE YELLOW": "double_yellow",
              "RED": "red", "CHEQUERED": "chequered"}
SECTOR_FLAG = {"YELLOW": "yellow", "DOUBLE YELLOW": "double_yellow", "CLEAR": "clear"}
DELETED = re.compile(r"CAR (\d+) \(\w+\) TIME ([\d:.]+) DELETED - (.+?) LAP (\d+)")


def ms(iso):
    return int(round(datetime.fromisoformat(iso).timestamp() * 1000))


def short_hash(text):
    return hashlib.sha1(text.encode()).hexdigest()[:8]


def gap(v):
    """OpenF1 gap value -> JPSF Gap: float seconds, '+N LAP(S)', or None."""
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return {"s": float(v), "laps": 0}  # never rounded: the provider's value as sent
    m = re.fullmatch(r"\+(\d+) LAPS?", str(v).strip())
    return {"s": None, "laps": int(m.group(1))} if m else "invalid"


class Quality:
    def __init__(self):
        self.rejected = {}

    def reject(self, stream, reason, record):
        b = self.rejected.setdefault(stream, {}).setdefault(reason, {"count": 0, "examples": []})
        b["count"] += 1
        if len(b["examples"]) < 5:
            b["examples"].append(record)


def load_trace(circuit):
    tm = json.load(open(os.path.join(ROOT, "data", "trackmap", circuit + ".json")))
    P = np.array(tm["pts"], dtype=float)
    seg = P[1:] - P[:-1]
    seglen = np.hypot(seg[:, 0], seg[:, 1])
    cum = np.concatenate([[0], np.cumsum(seglen)])
    return P, seg, seglen, cum


def project(xy, trace):
    """Distance to the racing-line trace and distance along it, for an (N, 2) array. Decimetres."""
    P, seg, seglen, cum = trace
    A = P[:-1]
    L2 = np.maximum(seglen ** 2, 1e-9)
    dist = np.empty(len(xy))
    s = np.empty(len(xy))
    for i in range(0, len(xy), 1500):
        c = xy[i:i + 1500, None, :]
        t = np.clip(((c - A) * seg).sum(-1) / L2, 0, 1)
        d = np.hypot(*(c - A - t[..., None] * seg).transpose(2, 0, 1))
        k = d.argmin(1)
        r = np.arange(len(k))
        dist[i:i + 1500] = d[r, k]
        s[i:i + 1500] = cum[k] + t[r, k] * seglen[k]
    return dist, s


def grade_positions(drv, raw, laps, trace, q):
    """Return accepted position events for one driver; rejected samples go to q."""
    lap_len = trace[3][-1]
    rows, seen = [], {}
    for p in sorted(raw, key=lambda p: p["date"]):
        # z = 0 with real x, y happens (a small share of samples): height unknown, never 0 metres
        rec = {"t": ms(p["date"]), "x": p["x"], "y": p["y"], "z": p["z"] if p["z"] != 0 else None}
        if p["x"] == 0 and p["y"] == 0:
            q.reject("positions", "zero", {"driver": drv, **rec}); continue
        if rec["t"] in seen:
            if (seen[rec["t"]]["x"], seen[rec["t"]]["y"], seen[rec["t"]]["z"]) != (rec["x"], rec["y"], rec["z"]):
                q.reject("positions", "time_conflict", {"driver": drv, **rec})
            continue
        seen[rec["t"]] = rec
        rows.append(rec)
    # stale repeats: runs of the same x, y followed by a jump of more than 50 m
    keep = [True] * len(rows)
    i = 0
    while i < len(rows):
        j = i
        # judged on x, y only: in Hungary 2026, x and y froze while z kept changing
        while j + 1 < len(rows) and (rows[j + 1]["x"], rows[j + 1]["y"]) == (rows[i]["x"], rows[i]["y"]):
            j += 1
        if j > i and j + 1 < len(rows) and math.hypot(rows[j + 1]["x"] - rows[i]["x"], rows[j + 1]["y"] - rows[i]["y"]) > 500:
            for k in range(i + 1, j + 1):
                keep[k] = False
                q.reject("positions", "stale_repeat", {"driver": drv, **rows[k]})
        i = j + 1
    rows = [r for r, k in zip(rows, keep) if k]
    if not rows:
        return []
    xy = np.array([[r["x"], r["y"]] for r in rows], dtype=float)
    dist, s = project(xy, trace)
    T = np.array([r["t"] for r in rows], dtype=float)
    # On the racing line: within 5 m. Real samples sit within ~1 m (Phase 0); the pit lane runs
    # 10-15 m alongside the main straight, so a wider band would read pit entry as going backwards.
    on = dist <= 50

    # lap windows from the timing stream
    starts = sorted((l["lap_number"], ms(l["date_start"]), bool(l["is_pit_out_lap"])) for l in laps if l["date_start"])
    bad_windows = []
    idx = np.where(on)[0]
    # line crossings in the position stream (s wraps from the end of the lap to its start)
    crossings = []
    for a, b in zip(idx, idx[1:]):
        if b - a <= 3 and s[a] > 0.8 * lap_len and s[b] < 0.2 * lap_len:
            crossings.append((T[a], T[b]))  # the car crossed the line somewhere in this bracket
    crossings = np.array(crossings).reshape(-1, 2)
    checks = {"laps_checked": 0, "laps_without_data": 0, "outliers": 0, "crossing_offsets_ms": []}
    for k, (lap, t0, pit_out) in enumerate(starts):
        if lap == 1 or pit_out:
            continue  # lap 1 starts from the grid; a pit-out lap crosses the line in the pit lane
        if not np.any(on & (np.abs(T - t0) < 3000)):
            checks["laps_without_data"] += 1  # nothing to check: a gap, which the store shows as delayed
            continue
        checks["laps_checked"] += 1
        # how far the timing lap start lies outside the bracket of samples either side of the line
        # (0 when inside): sparse samples can only be checked as tightly as they are spaced
        outside = np.maximum(crossings[:, 0] - t0, 0) - np.maximum(t0 - crossings[:, 1], 0) if len(crossings) else np.array([])
        near = outside[np.abs(outside) < 10000]
        off = None if len(near) == 0 else float(near[np.argmin(np.abs(near))])
        if off is not None:
            checks["crossing_offsets_ms"].append(round(off))
        if off is None or abs(off) > 1000:
            lo = starts[k - 1][1] if k > 0 else t0 - 120000
            hi = starts[k + 1][1] if k + 1 < len(starts) else t0 + 120000
            bad_windows.append((lo, hi, "line crossing " + ("not found" if off is None else f"{off / 1000:+.2f} s outside the lap start")))
    # backward jumps on the racing line
    outlier = set()
    for n, (a, b) in enumerate(zip(idx, idx[1:])):
        if b - a > 3 or b in outlier:
            continue
        ds = (s[b] - s[a] + lap_len / 2) % lap_len - lap_len / 2
        if ds >= -300:
            continue
        # isolated: within 2 s a later sample is back at or beyond where the car was
        later = [c for c in idx[n + 2:n + 12] if T[c] - T[a] <= 2000]
        back = next((c for c in later if ((s[c] - s[a] + lap_len / 2) % lap_len - lap_len / 2) >= -50), None)
        if back is not None:
            for c in idx[n + 1:]:
                if c >= back:
                    break
                outlier.add(c)
            continue
        # persistent: only a timing fault if the car stays on the racing line afterwards
        # (leaving it, e.g. into the pit lane alongside the straight, is not a fault)
        after = idx[n + 1:n + 6]
        if len(after) < 5 or after[-1] - b > 8:
            continue
        t = T[b]
        lo = max([st for _, st, _ in starts if st <= t], default=t - 120000)
        hi = min([st for _, st, _ in starts if st > t], default=t + 120000)
        bad_windows.append((lo, hi, f"jumped {ds / 10:.0f} m backwards and stayed there"))
    checks["outliers"] = len(outlier)
    out = []
    for i, (r, t) in enumerate(zip(rows, T)):
        if i in outlier:
            q.reject("positions", "outlier", {"driver": drv, **r})
            continue
        w = next((w for w in bad_windows if w[0] <= t < w[1]), None)
        if w:
            q.reject("positions", "time_inconsistent", {"driver": drv, **r, "why": w[2]})
            continue
        out.append({"id": f"position/{drv}/{r['t']}", "kind": "position", "t": r["t"], "rx": None,
                    "driver": drv, "data": {"x": r["x"], "y": r["y"], "z": r["z"]}})
    offs = sorted(abs(o) for o in checks["crossing_offsets_ms"])
    q.rejected.setdefault("_position_checks", {})[str(drv)] = {
        "laps_checked": checks["laps_checked"], "laps_without_data": checks["laps_without_data"],
        "outliers": checks["outliers"], "bad_windows": [[w[0], w[1], w[2]] for w in bad_windows],
        "crossing_offset_median_ms": offs[len(offs) // 2] if offs else None,
        "crossing_offset_max_ms": offs[-1] if offs else None}
    return out


def convert(session_key, circuit, facts=None):
    facts = facts or {}
    sk = str(session_key)
    q = Quality()
    sess = fetch("sessions", session_key=sk)[0]
    drivers = fetch("drivers", session_key=sk)
    numbers = {d["driver_number"] for d in drivers}
    t_start, t_end = ms(sess["date_start"]), ms(sess["date_end"])
    window = (t_start - 3_600_000, t_end + 3_600_000)
    ev = []

    def add(e, stream):
        if not (window[0] <= e["t"] <= window[1]):
            q.reject(stream, "outside_session_window", e); return
        if e.get("driver") is not None and e["driver"] not in numbers:
            q.reject(stream, "unknown_driver", e); return
        ev.append(e)

    # laps
    laps = fetch("laps", session_key=sk)
    lap_index = {}
    for l in laps:
        d = l["driver_number"]
        if not l["date_start"]:
            q.reject("timing", "lap_without_start_time", l); continue
        mini = [[MINISECTOR.get(v, "unknown") if v is not None else None for v in (l[f"segments_sector_{i}"] or [])] for i in (1, 2, 3)]
        e = {"id": f"lap/{d}/{l['lap_number']}", "kind": "lap", "t": ms(l["date_start"]), "rx": None, "driver": d,
             "data": {"lap": l["lap_number"], "time_s": l["lap_duration"],
                      "sectors_s": [l["duration_sector_1"], l["duration_sector_2"], l["duration_sector_3"]],
                      "pit_out": bool(l["is_pit_out_lap"]),
                      "speeds_kph": {"i1": l["i1_speed"], "i2": l["i2_speed"], "trap": l["st_speed"]},
                      "minisectors": mini, "minisectors_verified": False}}
        lap_index[(d, l["lap_number"])] = e
        add(e, "timing")

    for p in fetch("position", session_key=sk):
        add({"id": f"order/{p['driver_number']}/{ms(p['date'])}", "kind": "order", "t": ms(p["date"]), "rx": None,
             "driver": p["driver_number"], "data": {"position": p["position"]}}, "timing")

    for i in fetch("intervals", session_key=sk):
        g, iv = gap(i["gap_to_leader"]), gap(i["interval"])
        if "invalid" in (g, iv):
            q.reject("timing", "unparseable_gap", i); continue
        add({"id": f"gap/{i['driver_number']}/{ms(i['date'])}", "kind": "gap", "t": ms(i["date"]), "rx": None,
             "driver": i["driver_number"], "data": {"to_leader": g, "interval": iv}}, "timing")

    # pit stops and stints
    # OpenF1's pit `date` is the pit-lane EXIT: checked against positions at Silverstone 2026, the car
    # leaves the racing line a few seconds before date - lane_duration and rejoins it a few seconds after
    # date, and the stationary time seen in positions closely matches stop_duration. So entry = exit - lane.
    for p in fetch("pit", session_key=sk):
        exit_t = ms(p["date"])
        lane = p["lane_duration"]
        if lane is not None and not (5 <= lane <= 600):
            q.reject("tyres", "impossible_pit_lane_time", p); continue
        add({"id": f"pit/{p['driver_number']}/{exit_t}", "kind": "pit", "t": exit_t, "rx": None,
             "driver": p["driver_number"],
             "data": {"lap": p["lap_number"], "entry_t": None if lane is None else exit_t - int(round(lane * 1000)),
                      "exit_t": exit_t, "lane_s": lane, "stop_s": p["stop_duration"]},
             "derived": {"method": "entry_t = exit_t - lane_s (pit date is the lane exit)", "fields": ["entry_t"]}}, "tyres")
    for s in fetch("stints", session_key=sk):
        d = s["driver_number"]
        lap = lap_index.get((d, s["lap_start"]))
        if lap is None:
            q.reject("tyres", "stint_start_lap_unknown", s); continue
        add({"id": f"stint/{d}/{s['stint_number']}", "kind": "stint", "t": lap["t"], "rx": None, "driver": d,
             "data": {"stint": s["stint_number"], "compound": COMPOUNDS.get(s["compound"], "unknown"),
                      "lap_start": s["lap_start"], "age_at_start": s["tyre_age_at_start"]}}, "tyres")

    # race control, and the session / track / sector states read from it
    finished_t = None
    for seq, m in enumerate(fetch("race_control", session_key=sk)):
        t, msg, cat = ms(m["date"]), m["message"], m["category"]
        if cat == "Flag":
            category = "flag"
        elif cat == "SafetyCar":
            category = "safety_car"
        elif cat == "SessionStatus":
            category = "session"
        elif "PENALTY" in msg:
            category = "penalty"
        elif "INVESTIGAT" in msg or "NOTED" in msg:
            category = "investigation"
        elif "DELETED" in msg:
            category = "track_limits"
        else:
            category = "other"
        rc_id = f"race_control/{t}/{short_hash(msg)}"
        add({"id": rc_id, "kind": "race_control", "t": t, "seq": seq, "rx": None, "driver": m["driver_number"],
             "data": {"category": category, "flag": (m["flag"] or None) and m["flag"].lower().replace(" ", "_"),
                      "scope": (m["scope"] or None) and m["scope"].lower(), "sector": m["sector"], "lap": m["lap_number"],
                      "message": msg, "provider_category": cat}}, "race_control")
        derived = {"method": "read from race control message", "from": rc_id}
        if cat == "SessionStatus":
            st = SESSION_MSG.get(msg)
            if st is None:
                q.reject("session", "unknown_session_message", m)
            else:
                add({"id": f"session_status/{t}/{st}", "kind": "session_status", "t": t, "seq": seq, "rx": None, "driver": None,
                     "data": {"status": st}, "derived": derived}, "session")
                if st == "finished":
                    finished_t = t
        elif cat == "SafetyCar":
            st = next((v for k, v in SAFETY_CAR_MSG if msg.startswith(k)), None)
            if st is None:
                q.reject("session", "unknown_safety_car_message", m)
            else:
                add({"id": f"track_status/{t}/{st}", "kind": "track_status", "t": t, "seq": seq, "rx": None, "driver": None,
                     "data": {"status": st}, "derived": derived}, "session")
        elif cat == "Flag" and m["scope"] == "Track" and m["flag"] in TRACK_FLAG:
            add({"id": f"track_status/{t}/{TRACK_FLAG[m['flag']]}", "kind": "track_status", "t": t, "seq": seq, "rx": None,
                 "driver": None, "data": {"status": TRACK_FLAG[m["flag"]]}, "derived": derived}, "session")
        elif cat == "Flag" and m["scope"] == "Sector" and m["flag"] in SECTOR_FLAG:
            add({"id": f"sector_flag/{t}/{m['sector']}/{SECTOR_FLAG[m['flag']]}", "kind": "sector_flag", "t": t, "seq": seq, "rx": None, "driver": None,
                 "data": {"sector": m["sector"], "flag": SECTOR_FLAG[m["flag"]]}, "derived": derived}, "session")
        mm = DELETED.search(msg)
        if mm:
            d, lap = int(mm.group(1)), int(mm.group(4))
            ref = lap_index.get((d, lap))
            mins, secs = (mm.group(2).split(":") + ["0"])[:2] if ":" in mm.group(2) else ("0", mm.group(2))
            stated = int(mins) * 60 + float(secs)
            if ref is None or ref["data"]["time_s"] is None or abs(ref["data"]["time_s"] - stated) > 0.0015:
                q.reject("timing", "lap_deletion_does_not_match_lap", {"message": msg, "lap_time": ref and ref["data"]["time_s"]})
            else:
                add({"id": f"lap_deleted/{d}/{lap}/{t}", "kind": "lap_deleted", "t": t, "seq": seq, "rx": None, "driver": d,
                     "data": {"lap": lap, "reason": mm.group(3).lower()}, "derived": derived}, "timing")

    for w in fetch("weather", session_key=sk):
        add({"id": f"weather/{ms(w['date'])}", "kind": "weather", "t": ms(w["date"]), "rx": None, "driver": None,
             "data": {"source": "circuit", "air_c": w["air_temperature"], "track_c": w["track_temperature"],
                      "humidity_pct": w["humidity"], "pressure_hpa": w["pressure"],
                      "rain": None if w["rainfall"] is None else bool(w["rainfall"]),
                      "wind_ms": w["wind_speed"], "wind_dir_deg": w["wind_direction"]}}, "weather")

    result_t = finished_t or t_end
    for r in fetch("session_result", session_key=sk):
        status = "dsq" if r["dsq"] else "dns" if r["dns"] else "dnf" if r["dnf"] else "classified"
        g = gap(r["gap_to_leader"])
        add({"id": f"result/{r['driver_number']}", "kind": "result", "t": result_t, "rx": None, "driver": r["driver_number"],
             "data": {"position": r["position"], "status": status, "laps": r["number_of_laps"],
                      "gap": None if g == "invalid" else g, "time_s": r["duration"], "points": r["points"]}}, "result")

    # positions, graded against the timing stream
    trace = load_trace(circuit)
    by_driver = {}
    for l in laps:
        by_driver.setdefault(l["driver_number"], []).append(l)
    for d in sorted(numbers):
        raw = fetch("location", session_key=sk, driver_number=d)
        for e in grade_positions(d, raw, by_driver.get(d, []), trace, q):
            add(e, "positions")

    ev.sort(key=lambda e: (e["t"], e.get("seq", 0), e["id"]))
    results = [e for e in ev if e["kind"] == "result"]
    winner_laps = max((e["data"]["laps"] or 0 for e in results if e["data"]["position"] == 1), default=None)
    manifest = {
        "jpsf": JPSF_VERSION,
        "session": {
            "id": f"openf1-{sk}", "season": sess["year"], "country": sess["country_name"],
            "event": facts.get("event"), "event_source": facts.get("source") if facts.get("event") else None,
            "circuit_id": circuit, "circuit_name": sess["circuit_short_name"],
            "type": SESSION_TYPES.get(sess["session_name"], "unknown"),
            "format": "laps" if sess["session_name"] in ("Race", "Sprint") else "timed",
            "scheduled_start": t_start, "scheduled_end": t_end,
            "laps_scheduled": facts.get("laps"), "laps_scheduled_source": facts.get("source") if facts.get("laps") else None,
            "laps_completed_by_winner": winner_laps,
        },
        "drivers": [{"number": d["driver_number"], "code": d["name_acronym"], "first_name": d["first_name"],
                     "last_name": d["last_name"], "team": d["team_name"],
                     "colour": "#" + d["team_colour"] if d["team_colour"] else None} for d in sorted(drivers, key=lambda d: d["driver_number"])],
        "frame": {"name": "f1-timing", "units": "dm", "trackmap": circuit},
        "provenance": {"provider": "openf1", "mode": "historical",
                       "retrieved": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
                       "source_ref": {"session_key": int(sk), "meeting_key": sess["meeting_key"]},
                       "terms": "OpenF1: personal use. Not cleared for publication or redistribution."},
        "streams": {
            "session": {"available": True}, "timing": {"available": True}, "tyres": {"available": True},
            "positions": {"available": True}, "race_control": {"available": True}, "weather": {"available": True},
            "result": {"available": True},
            "telemetry": {"available": False, "note": "Not ingested yet (Phase 3)."},
        },
        "notes": [
            "Lap minisector colours are provider-reported and unverified (OpenF1: 'may not always align with TV').",
            "Pit stop_s may only have been filled in after the session (OpenF1, 2026 season).",
            "Stint end laps are not carried: a stint ends where the next begins, so a replay never shows the future.",
        ],
        "counts": {k: sum(1 for e in ev if e["kind"] == k) for k in sorted({e["kind"] for e in ev})},
    }
    out = os.path.join(PITWALL, "data", "jpsf", sk)
    os.makedirs(out, exist_ok=True)
    json.dump(manifest, open(os.path.join(out, "manifest.json"), "w"), indent=1)
    with open(os.path.join(out, "events.jsonl"), "w") as f:
        for e in ev:
            f.write(json.dumps(e, separators=(",", ":")) + "\n")
    json.dump(q.rejected, open(os.path.join(out, "quality.json"), "w"), indent=1)
    rej = {s: {r: b["count"] for r, b in v.items()} for s, v in q.rejected.items() if not s.startswith("_")}
    print(json.dumps({"session": sk, "events": len(ev), "counts": manifest["counts"], "rejected": rej}, indent=1))


if __name__ == "__main__":
    # optional facts that OpenF1 does not provide, each recorded with its source:
    #   --facts tools/pitwall/data/reference/<session_key>.json   (from test/make_reference.py, f1db)
    args = sys.argv[1:]
    facts = None
    if "--facts" in args:
        i = args.index("--facts")
        ref = json.load(open(args[i + 1]))
        facts = {"laps": ref.get("laps_scheduled"), "event": ref.get("official_name"), "source": ref.get("source")}
        del args[i:i + 2]
    if len(args) != 2:
        sys.exit(__doc__)
    convert(args[0], args[1], facts)
