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

JPSF_VERSION = "1.1"
SESSION_TYPES = {"Practice 1": "FP1", "Practice 2": "FP2", "Practice 3": "FP3", "Sprint Qualifying": "SQ",
                 "Sprint Shootout": "SQ", "Sprint": "SPRINT", "Qualifying": "Q", "Race": "RACE"}
COMPOUNDS = {"SOFT": "soft", "MEDIUM": "medium", "HARD": "hard", "INTERMEDIATE": "intermediate", "WET": "wet"}
MINISECTOR = {2048: "normal", 2049: "personal_best", 2051: "session_best", 2064: "pit", 0: None}
# OpenF1 (from F1 timing) reports a red-flag stoppage as "SESSION ABORTED", followed by "SESSION STARTED"
# at the resumption, or by "SESSION FINISHED" if it never resumes (Interlagos 2026 Q2). In JPSF that
# is a suspension: whether the session resumes is not knowable when the red flag comes out.
SESSION_MSG = {"SESSION STARTED": "started", "SESSION RESUMED": "started", "SESSION SUSPENDED": "suspended",
               "SESSION FINISHED": "finished", "SESSION ENDED": "ended", "SESSION ABORTED": "suspended"}
SEGMENTED = {"Q": "Q", "SQ": "SQ"}
# Segment lengths: the private measured copy (git-ignored) when it exists; the public formats.json
# holds invented placeholder lengths only, so a conversion that falls back to it says so loudly.
_FORMATS_PRIVATE = os.path.join(PITWALL, "data", "formats.json")
FORMATS = json.load(open(_FORMATS_PRIVATE if os.path.exists(_FORMATS_PRIVATE) else os.path.join(PITWALL, "formats.json")))
if FORMATS.get("_placeholder"):
    print("WARNING: formats.json holds INVENTED placeholder segment lengths; put the measured copy at "
          "tools/pitwall/data/formats.json before converting real sessions", file=sys.stderr)
SAFETY_CAR_MSG = [("VSC DEPLOYED", "vsc"), ("VSC ENDING", "vsc_ending"),
                  ("VIRTUAL SAFETY CAR DEPLOYED", "vsc"), ("VIRTUAL SAFETY CAR ENDING", "vsc_ending"),  # 2023-24 wording
                  ("SAFETY CAR DEPLOYED", "sc"), ("SAFETY CAR IN THIS LAP", "sc_ending")]
TRACK_FLAG = {"GREEN": "green", "CLEAR": "green", "YELLOW": "yellow", "DOUBLE YELLOW": "double_yellow",
              "RED": "red", "CHEQUERED": "chequered"}
SECTOR_FLAG = {"YELLOW": "yellow", "DOUBLE YELLOW": "double_yellow", "CLEAR": "clear"}
DELETED = re.compile(r"CAR (\d+) \(\w+\) TIME ([\d:.]+) DELETED - (.+?) LAP (\d+)")
DELETED_NO_TIME = re.compile(r"CAR (\d+) \(\w+\) LAP DELETED - (.+?) LAP (\d+)")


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


def prepare_positions(drv, raw, trace, q):
    """First pass for one driver: drop zero, conflicting and stale samples; project the rest."""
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
        return None
    xy = np.array([[r["x"], r["y"]] for r in rows], dtype=float)
    dist, s = project(xy, trace)
    return rows, dist, s, np.array([r["t"] for r in rows], dtype=float)


def crossings_of(prep, lap_len):
    rows, dist, s, T = prep
    idx = np.where(dist <= 50)[0]
    c = [(T[a], T[b]) for a, b in zip(idx, idx[1:]) if b - a <= 3 and s[a] > 0.8 * lap_len and s[b] < 0.2 * lap_len]
    return np.array(c).reshape(-1, 2)


def line_offsets(prep, laps, lap_len):
    """Signed time from each timing lap start to the middle of the nearest crossing bracket (ms)."""
    cr = crossings_of(prep, lap_len)
    out = []
    if not len(cr):
        return out
    tight = (cr[:, 1] - cr[:, 0]) <= 600  # only well-sampled crossings say where the line is
    cr = cr[tight]
    if not len(cr):
        return out
    mids = cr.mean(1)
    for l in laps:
        if l["date_start"] and l["lap_number"] > 1 and not l["is_pit_out_lap"]:
            t0 = ms(l["date_start"])
            k = np.argmin(np.abs(mids - t0))
            if abs(mids[k] - t0) < 10000:
                out.append(mids[k] - t0)
    return out


def grade_positions(drv, prep, laps, trace, q, restarts=(), in_lane=()):
    """Return accepted position events for one driver; rejected samples go to q.
    restarts: (from, to) windows around red-flag suspensions; laps starting in them begin on the grid
    or in the pit lane, so there is no line crossing to check them against."""
    calib = 0.0  # never applied: a constant offset can be a provider clock fault (Austria 2026 Q1-Q2)
    lap_len = trace[3][-1]
    if prep is None:
        return []
    rows, dist, s, T = prep
    # On the racing line: within 5 m. Real samples sit within ~1 m (Phase 0); the pit lane runs
    # 10-15 m alongside the main straight, so a wider band would read pit entry as going backwards.
    on = dist <= 50

    # lap windows from the timing stream
    starts = sorted((l["lap_number"], ms(l["date_start"]), bool(l["is_pit_out_lap"])) for l in laps if l["date_start"])
    bad_windows = []
    idx = np.where(on)[0]
    # line crossings in the position stream (s wraps from the end of the lap to its start)
    crossings = crossings_of(prep, lap_len)  # the car crossed our line somewhere in each bracket
    checks = {"laps_checked": 0, "laps_without_data": 0, "outliers": 0, "crossing_offsets_ms": []}
    for k, (lap, t0, pit_out) in enumerate(starts):
        if lap == 1 or pit_out or any(a <= t0 < z for a, z in restarts) or any(a - 5000 <= t0 <= z for a, z in in_lane):
            continue  # lap 1 and restarts begin on the grid; a pit-out lap crosses the line in the pit lane
        if not np.any(on & (np.abs(T - t0) < 3000)):
            checks["laps_without_data"] += 1  # nothing to check: a gap, which the store shows as delayed
            continue
        checks["laps_checked"] += 1
        # how far the timing lap start lies outside the bracket of samples either side of the line
        # (0 when inside): sparse samples can only be checked as tightly as they are spaced
        tc = t0 + calib
        outside = np.maximum(crossings[:, 0] - tc, 0) - np.maximum(tc - crossings[:, 1], 0) if len(crossings) else np.array([])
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
    if sess.get("is_cancelled"):
        sys.exit(f"session {sk} was cancelled: nothing to convert")
    stype = SESSION_TYPES.get(sess["session_name"], "unknown")
    fmt = FORMATS.get(str(sess["year"]), {}).get(stype)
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
    starts_by = {(l["driver_number"], l["lap_number"]): ms(l["date_start"]) for l in laps if l["date_start"]}
    rc_all = fetch("race_control", session_key=sk)
    first_start = min((ms(m["date"]) for m in rc_all if m["message"] == "SESSION STARTED"), default=t_start)
    for l in laps:
        d = l["driver_number"]
        lap_derived = None
        if not l["date_start"]:
            # Seen in several sessions: lap 1 sent with no start and no time. The lap happened (lap 2
            # exists); only its timing is unknown. Its start is put at the earliest possible moment,
            # the session start, and labelled; anything else without a start is dropped.
            nxt = starts_by.get((d, l["lap_number"] + 1))
            if l["lap_number"] != 1 or nxt is None or nxt <= first_start or l["lap_duration"] is not None:
                q.reject("timing", "lap_without_start_time", l); continue
            l = {**l, "date_start": datetime.fromtimestamp(first_start / 1000, timezone.utc).isoformat()}
            lap_derived = {"method": "provider gave no start: earliest possible start (the session start)", "fields": ["t"]}
        mini = [[MINISECTOR.get(v, "unknown") if v is not None else None for v in (l[f"segments_sector_{i}"] or [])] for i in (1, 2, 3)]
        e = {"id": f"lap/{d}/{l['lap_number']}", "kind": "lap", "t": ms(l["date_start"]), "rx": None, "driver": d,
             "data": {"lap": l["lap_number"], "time_s": l["lap_duration"],
                      "sectors_s": [l["duration_sector_1"], l["duration_sector_2"], l["duration_sector_3"]],
                      "pit_out": bool(l["is_pit_out_lap"]),
                      "speeds_kph": {"i1": l["i1_speed"], "i2": l["i2_speed"], "trap": l["st_speed"]},
                      "minisectors": mini, "minisectors_verified": False}}
        if lap_derived:
            e["derived"] = lap_derived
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
    pit_raw = fetch("pit", session_key=sk)
    for p in pit_raw:
        exit_t = ms(p["date"])
        lane = p["lane_duration"]
        if lane is not None and not (5 <= lane <= 6 * 3600):  # a red flag holds cars in the lane for many minutes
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
    seg_n, seg_open = 0, False  # qualifying: the segment the session is in
    for seq, m in enumerate(rc_all):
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
                data, der = {"status": st}, derived
                if stype in SEGMENTED:
                    ph = m.get("qualifying_phase")
                    if ph is None:
                        # the provider left the segment out (2026: Melbourne, Miami, Montreal Q1). It is the
                        # segment still open, or else the next one: inferred, and labelled as such
                        ph = seg_n if seg_open else seg_n + 1
                        der = {**derived, "inferred": "segment (provider gave none): the open segment, else the next"}
                    seg_n, seg_open = ph, st in ("started", "suspended")
                    data["segment"] = f"{SEGMENTED[stype]}{ph}"
                add({"id": f"session_status/{t}/{st}", "kind": "session_status", "t": t, "seq": seq, "rx": None, "driver": None,
                     "data": data, "derived": der}, "session")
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
            # Matched by the stated lap TIME, not the lap number: race control's lap numbers can run one
            # ahead of the timing stream's for a car (Monaco 2026 Q). The deleted lap is the car's lap
            # with that time (to the millisecond) that had finished before the message.
            d, stated_lap = int(mm.group(1)), int(mm.group(4))
            mins, secs = mm.group(2).split(":") if ":" in mm.group(2) else ("0", mm.group(2))
            stated = int(mins) * 60 + float(secs)
            cands = [e for (dd, n), e in lap_index.items() if dd == d and e["data"]["time_s"] is not None
                     and abs(e["data"]["time_s"] - stated) <= 0.0015 and e["t"] + e["data"]["time_s"] * 1000 <= t + 1000]
            if len(cands) != 1:
                q.reject("timing", "lap_deletion_does_not_match_a_lap" if not cands else "lap_deletion_ambiguous", {"message": msg})
            else:
                lap = cands[0]["data"]["lap"]
                dd = {**derived, "matched_by": "lap time"}
                if lap != stated_lap:
                    dd["race_control_lap"] = stated_lap
                    q.reject("_notes", "deletion_lap_number_differs", {"message": msg, "timing_lap": lap})  # noted, not dropped
                add({"id": f"lap_deleted/{d}/{lap}/{t}", "kind": "lap_deleted", "t": t, "seq": seq, "rx": None, "driver": d,
                     "data": {"lap": lap, "reason": mm.group(3).lower()}, "derived": dd}, "timing")
        elif DELETED_NO_TIME.search(msg):
            # no time stated (in-laps marked "(PIT)"): the lap cannot be verified, so it is not deleted here
            q.reject("timing", "lap_deletion_without_time_unverifiable", {"message": msg})

    for w in fetch("weather", session_key=sk):
        add({"id": f"weather/{ms(w['date'])}", "kind": "weather", "t": ms(w["date"]), "rx": None, "driver": None,
             "data": {"source": "circuit", "air_c": w["air_temperature"], "track_c": w["track_temperature"],
                      "humidity_pct": w["humidity"], "pressure_hpa": w["pressure"],
                      "rain": None if w["rainfall"] is None else bool(w["rainfall"]),
                      "wind_ms": w["wind_speed"], "wind_dir_deg": w["wind_direction"]}}, "weather")

    # The classification is knowable only once the last car has finished its final lap: laps begun
    # before the flag still count (qualifying) or still finish (races). OpenF1 gives no publication
    # time, so the result is placed at the end of the last such lap: the earliest it could be known.
    result_t = finished_t or t_end
    # Only laps that could still change the order: no slower than twice the fastest lap (line-to-line
    # "laps" that include time in the garage are not; qualifying has them).
    fastest = min((l["lap_duration"] for l in laps if l["lap_duration"]), default=None)
    last_end = max((ms(l["date_start"]) + int(l["lap_duration"] * 1000) for l in laps
                    if l["date_start"] and l["lap_duration"] and ms(l["date_start"]) < result_t
                    and l["lap_duration"] <= 2 * fastest), default=result_t)
    result_derived = None
    if last_end > result_t:
        result_derived = {"method": "placed when the last lap begun before the finish was completed", "fields": ["t"]}
        result_t = last_end + 1000
    for r in fetch("session_result", session_key=sk):
        status = "dsq" if r["dsq"] else "dns" if r["dns"] else "dnf" if r["dnf"] else "classified"
        if isinstance(r["duration"], list):  # qualifying: best time in each segment
            data = {"position": r["position"], "status": status, "laps": r["number_of_laps"], "gap": None, "time_s": None,
                    "segments_s": r["duration"], "points": r.get("points")}
        else:
            g = gap(r["gap_to_leader"])
            data = {"position": r["position"], "status": status, "laps": r["number_of_laps"],
                    "gap": None if g == "invalid" else g, "time_s": r["duration"], "points": r.get("points")}
        e = {"id": f"result/{r['driver_number']}", "kind": "result", "t": result_t, "rx": None, "driver": r["driver_number"], "data": data}
        if result_derived:
            e["derived"] = result_derived
        add(e, "result")

    # positions, graded against the timing stream
    trace = load_trace(circuit)
    by_driver = {}
    for l in laps:
        by_driver.setdefault(l["driver_number"], []).append(l)
    preps = {d: prepare_positions(d, fetch("location", session_key=sk, driver_number=d), trace, q) for d in sorted(numbers)}
    offs = [o for d, p in preps.items() if p is not None for o in line_offsets(p, by_driver.get(d, []), trace[3][-1])]
    q.rejected["_line_offset"] = {"median_ms": round(float(np.median(offs))) if offs else None, "laps": len(offs),
                                  "note": "measured, not applied: time from the timing lap start to the car crossing our map's line "
                                          "(well-sampled crossings). About -0.15 s at five circuits."}
    restarts, sus = [], None
    for m in rc_all:
        if m["category"] != "SessionStatus":
            continue
        if m["message"] == "SESSION ABORTED":
            sus = ms(m["date"])
        elif sus is not None and m["message"] in ("SESSION STARTED", "SESSION FINISHED"):
            restarts.append((sus, ms(m["date"]) + 300000)); sus = None  # standing restarts: formation lap first
    lanes = {}
    for p in fetch("pit", session_key=sk):
        if p["lane_duration"]:
            x = ms(p["date"]); lanes.setdefault(p["driver_number"], []).append((x - int(p["lane_duration"] * 1000), x))
    for d in sorted(numbers):
        for e in grade_positions(d, preps[d], by_driver.get(d, []), trace, q, restarts, lanes.get(d, ())):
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
            "type": stype,
            "format": "laps" if sess["session_name"] in ("Race", "Sprint") else "timed",
            "scheduled_start": t_start, "scheduled_end": t_end,
            "laps_scheduled": facts.get("laps"), "laps_scheduled_source": facts.get("source") if facts.get("laps") else None,
            "laps_completed_by_winner": winner_laps,
            "segments": fmt["segments"] if fmt else None,
            "segments_source": fmt["source"] if fmt else None,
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
            "session": {"available": True}, "timing": {"available": True},
            # declared from what the provider actually sent: OpenF1 has no pit data for some sessions
            # (Melbourne 2023: none, against the official record's stops) and none in qualifying
            "tyres": {"available": True, "pit_stops": bool(pit_raw),
                      "note": None if pit_raw else "No pit stop records from the provider for this session."},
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
