#!/usr/bin/env python3
"""
JP Pit Wall, Phase 0: check a provider's car positions against our circuit maps.

  python3 tools/pitwall/check_positions.py <session_key> <trackmap id> <driver> <from> <to>
  e.g. python3 tools/pitwall/check_positions.py 11326 gb-1948 1 2026-07-05T14:30:00 2026-07-05T14:50:00

Fetches OpenF1 /v1/location for one driver and window (historical, free tier, no key),
caches the raw response under tools/pitwall/data/ (git-ignored: the repo is public and
OpenF1 data is not cleared for redistribution), and reports:

  alignment   distance from each sample to data/trackmap/<id>.json, in metres. The maps
              are F1's timing trace in F1's timing coordinates, so no fitting is done:
              if the frames agree the distances are near zero.
  freshness   how often the position actually changes. A stream that repeats the last
              position for seconds is "held", not live movement.
  integrity   backward jumps along the lap (samples stamped with the wrong time) and
              forward moves faster than 420 km/h over a second or more.

Nothing here is shown on the site. Rate limit: free tier is 3 req/s and 30 req/min.
"""
import json, math, os, sys, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CACHE = os.path.join(ROOT, "tools", "pitwall", "data")
API = "https://api.openf1.org/v1/"


def fetch(endpoint, **params):
    """GET an OpenF1 endpoint, cached on disk. Comparison operators go in the key: {'date>=': ...}."""
    q = "&".join(f"{k}{'' if k[-1] in '<>=' else '='}{urllib.parse.quote(str(v), safe=':-.T')}" for k, v in params.items())
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, endpoint + "_" + "".join(c if c.isalnum() else "_" for c in q) + ".json")
    if os.path.exists(path):
        return json.load(open(path))
    time.sleep(2.1)  # stay under 30 requests a minute
    try:
        with urllib.request.urlopen(f"{API}{endpoint}?{q}", timeout=60) as r:
            data = json.load(r)
    except urllib.error.HTTPError as e:
        body = e.read()
        if e.code == 404 and b"No results found" in body:
            data = []  # OpenF1's answer for "nothing of this kind in this session"
        else:
            raise
    json.dump(data, open(path, "w"))
    return data


def ts(s):
    return datetime.fromisoformat(s).timestamp()


def main(session, circuit, driver, t0, t1):
    tm = json.load(open(os.path.join(ROOT, "data", "trackmap", circuit + ".json")))
    P = tm["pts"]
    cum = [0.0]
    for a, b in zip(P, P[1:]):
        cum.append(cum[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    lap = cum[-1]

    def project(x, y):
        best = (1e18, 0.0)
        for i in range(len(P) - 1):
            (ax, ay), (bx, by) = P[i], P[i + 1]
            dx, dy = bx - ax, by - ay
            L = dx * dx + dy * dy or 1
            t = max(0.0, min(1.0, ((x - ax) * dx + (y - ay) * dy) / L))
            d = math.hypot(x - ax - t * dx, y - ay - t * dy)
            if d < best[0]:
                best = (d, cum[i] + t * math.sqrt(L))
        return best

    raw = fetch("location", session_key=session, driver_number=driver, **{"date>=": t0, "date<": t1})
    pts = [p for p in raw if not (p["x"] == 0 and p["y"] == 0)]
    if len(pts) < 10:
        sys.exit(f"only {len(pts)} position samples in that window")
    T = [ts(p["date"]) for p in pts]

    # freshness: real changes of position
    moves = [T[k] for k in range(1, len(pts)) if (pts[k]["x"], pts[k]["y"]) != (pts[k - 1]["x"], pts[k - 1]["y"])]
    gaps = sorted(b - a for a, b in zip(moves, moves[1:])) or [float("nan")]
    held = 1 - len(moves) / (len(pts) - 1)

    # alignment and integrity, on the samples where the car really moved
    S = [project(p["x"], p["y"]) for p in pts]
    on = sorted(d for d, _ in S)
    back = fast = 0
    j = 0
    for k in range(1, len(pts)):
        ds = (S[k][1] - S[k - 1][1] + lap / 2) % lap - lap / 2
        if ds < -300:  # more than 30 m backwards (units are decimetres)
            back += 1
        while T[k] - T[j] > 1.0:
            j += 1
        if j > 0 and T[k] - T[j - 1] >= 1.0:
            fwd = (S[k][1] - S[j - 1][1]) % lap
            if fwd < lap / 2 and fwd / 10 / (T[k] - T[j - 1]) * 3.6 > 420:
                fast += 1
    n = len(on)
    report = {
        "session_key": session, "circuit": circuit, "driver": driver, "window": [t0, t1],
        "samples": len(pts),
        "alignment_m": {"median": round(on[n // 2] / 10, 2), "p95": round(on[int(n * 0.95)] / 10, 2),
                        "within_5m": round(sum(d <= 50 for d in on) / n, 4)},
        "freshness": {"held_share": round(held, 3), "update_gap_median_s": round(gaps[len(gaps) // 2], 2),
                      "update_gap_p90_s": round(gaps[int(len(gaps) * 0.9)], 2), "update_gap_max_s": round(gaps[-1], 1)},
        "integrity": {"backward_jumps": back, "over_420kmh": fast},
    }
    usable = report["alignment_m"]["median"] < 2 and held < 0.05 and back == 0
    report["verdict"] = "usable" if usable else "not usable as live movement without repair"
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    if len(sys.argv) != 6:
        sys.exit(__doc__)
    main(*sys.argv[1:])
