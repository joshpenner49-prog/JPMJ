#!/usr/bin/env python3
"""
Official corner numbering for a 3D circuit guide, from F1's own timing data.

  python3 tools/official_corners.py <f1-circuits clone> <id> [<circuit key>] [--f1db <dir>] [--year N]

F1's live-timing circuit data (served by api.multiviewer.app) carries every
corner's number, letter (e.g. 9a) and marker position in the timing system's own
coordinates. This lines that circuit up with the f1-circuits outline (best fit of
rotation, scale, start point, direction and mirroring), then writes each corner's
distance from the start line, in the race direction, into
data/circuit-guides.json (with where the start line sits on the outline and
whether the outline runs backwards), where
tools/build_circuit3d.py snaps it to the apex it measures.

The fit is checked: the two outlines must agree to within 20 m RMS and the timing
lap length must be within 2% of the outline, or nothing is written (usually a
layout change: try an older or newer year with --year). The raw timing response
is kept in data/circuit3d/timing/<id>.json as the record of what was used.

With --f1db (an unzipped f1db-json-splitted release), a circuit new to
circuit-guides.json also gets its name, place, 2026 round, official lap length,
laps and the Copernicus elevation tile; f1db's turn count is checked against the
timing data's.
"""
import json, math, os, sys, urllib.request
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
R = 6371008.8
API = "https://api.multiviewer.app/api/v1/circuits"
# f1-circuits id -> F1 timing circuit key
KEYS = {
    "au-1953": 10, "cn-2004": 49, "jp-1962": 46, "us-2022": 151, "ca-1978": 23, "mc-1929": 22,
    "es-1991": 15, "at-1969": 19, "gb-1948": 2, "be-1925": 7, "hu-1986": 4, "nl-1948": 55,
    "it-1922": 39, "az-2016": 144, "sg-2008": 61, "us-2012": 9, "mx-1962": 65, "br-1940": 14,
    "us-2023": 152, "qa-2004": 150, "ae-2009": 70, "sa-2021": 149, "bh-2002": 63, "it-1953": 6,
    "pt-2008": 147, "tr-2005": 59,
}


def outline(f1c, cid):
    c = json.load(open(os.path.join(f1c, "circuits", f"{cid}.geojson")))["features"][0]["geometry"]["coordinates"]
    if c[0] == c[-1]:
        c = c[:-1]
    lat0 = float(np.mean([p[1] for p in c])); lon0 = float(np.mean([p[0] for p in c]))
    mx = math.radians(1) * R * math.cos(math.radians(lat0)); my = math.radians(1) * R
    return np.array([((lon - lon0) * mx, (lat - lat0) * my) for lon, lat in c])


def resample(A, n):
    A2 = np.vstack([A, A[:1]]); seg = np.linalg.norm(np.diff(A2, axis=0), axis=1)
    cum = np.concatenate([[0], np.cumsum(seg)]); s = np.linspace(0, cum[-1], n, endpoint=False)
    return np.array([np.interp(s, cum, A2[:, k]) for k in (0, 1)]).T, cum[-1]


def fit(X, Y):
    """s, R, t with s R Y + t ~ X (proper rotation only)."""
    mx_, my_ = X.mean(0), Y.mean(0); Xc, Yc = X - mx_, Y - my_
    U, S, Vt = np.linalg.svd(Xc.T @ Yc); Rm = U @ Vt
    if np.linalg.det(Rm) < 0:
        return None
    s = S.sum() / (Yc ** 2).sum()
    return s, Rm, mx_ - s * Rm @ my_


def fetch(key, years):
    for y in years:
        try:
            req = urllib.request.Request(f"{API}/{key}/{y}", headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return y, json.load(r)
        except Exception as e:  # noqa: BLE001  (a year with no data answers 404)
            last = e
    sys.exit(f"no timing data for circuit {key} in {years}: {last}")


def fill_facts(entry, f1c, cid, f1db, n_corners, season=2026):
    """Name, place, round, length, laps and elevation tile from f1db and f1-circuits."""
    # the latest race at this circuit, matched by location (f1db circuits within
    # 20 km of the outline: f1db's Jeddah point sits 13 km from the track), never
    # by round order, which shifts in reshuffled seasons
    feat0 = json.load(open(os.path.join(f1c, "circuits", f"{cid}.geojson")))["features"][0]["geometry"]["coordinates"]
    clon = sum(p[0] for p in feat0) / len(feat0); clat = sum(p[1] for p in feat0) / len(feat0)
    circs = json.load(open(os.path.join(f1db, "f1db-circuits.json")))
    km = lambda c: math.hypot((c["latitude"] - clat) * 111, (c["longitude"] - clon) * 111 * math.cos(math.radians(clat)))
    races = [r for r in json.load(open(os.path.join(f1db, "f1db-races.json"))) if r["year"] <= season]
    near = {c["id"]: c for c in circs if km(c) < 20}
    cand = [r for r in races if r["circuitId"] in near]
    if not cand:
        sys.exit(f"{cid}: no f1db circuit within 20 km of the outline")
    # several old venues can sit close together (Las Vegas and Caesars Palace):
    # take the one raced most recently
    race = max(cand, key=lambda r: (r["year"], r["round"]))
    circ = near[race["circuitId"]]
    season, rnd = race["year"], race["round"]
    country = next(c for c in json.load(open(os.path.join(f1db, "f1db-countries.json"))) if c["id"] == circ["countryId"])
    feat = json.load(open(os.path.join(f1c, "circuits", f"{cid}.geojson")))["features"][0]
    lons = [p[0] for p in feat["geometry"]["coordinates"]]; lats = [p[1] for p in feat["geometry"]["coordinates"]]
    lat, lon = math.floor(min(lats)), math.floor(min(lons))
    if math.floor(max(lats)) != lat or math.floor(max(lons)) != lon:
        print("  note: the track crosses a 1-degree elevation tile edge; only one tile is used")
    print(f"  facts from {season} round {rnd}: {circ['fullName']}")
    entry.setdefault("name", circ["fullName"])
    entry.setdefault("place", f"{circ['placeName']}, {country['name']}")
    entry.setdefault("f1db", {"season": season, "round": rnd, "length_km": race["courseLength"], "laps": race["laps"]})
    entry.setdefault("dem_tile", f"Copernicus_DSM_COG_10_{'N' if lat >= 0 else 'S'}{abs(lat):02d}_00_"
                                 f"{'E' if lon >= 0 else 'W'}{abs(lon):03d}_00_DEM")
    entry.setdefault("straight_mode_zones", None)
    if race.get("turns") and race["turns"] != n_corners:
        print(f"  note: f1db lists {race['turns']} turns, the timing data {n_corners} corners")


def main():
    argv = sys.argv[1:]; args = []
    while argv:
        a = argv.pop(0)
        if a.startswith("--"):
            argv.pop(0)  # its value
        else:
            args.append(a)
    f1c, cid = args[0], args[1]
    key = int(args[2]) if len(args) > 2 else KEYS[cid]
    years = [int(sys.argv[sys.argv.index("--year") + 1])] if "--year" in sys.argv else [2026, 2025, 2024, 2023, 2022, 2021, 2020]
    year, mv = fetch(key, years)

    P = outline(f1c, cid)
    seg = np.linalg.norm(np.roll(P, -1, 0) - P, axis=1); cum = np.concatenate([[0], np.cumsum(seg)])
    L = float(seg.sum())
    N = 600
    Pr, _ = resample(P, N)
    Tr, Lt = resample(np.array([mv["x"], mv["y"]], float).T, N)
    best = None
    for mirror in (1, -1):
        for d in (1, -1):
            Td = (Tr * [1, mirror])[::d]
            for k in range(N):
                Y = np.roll(Td, -k, 0); r = fit(Pr, Y)
                if r is None:
                    continue
                s, Rm, t = r
                err = float(np.sqrt(((Pr - (s * (Rm @ Y.T).T + t)) ** 2).sum(1).mean()))
                if best is None or err < best[0]:
                    best = (err, mirror, s, Rm, t, d)
    err, mirror, s, Rm, t, d = best
    len_off = abs(Lt * s - L) / L * 100
    print(f"{cid}: timing circuit {key} ({mv.get('circuitName')}, {year}); fit {err:.1f} m RMS, "
          f"timing lap {Lt * s / 1000:.3f} km vs outline {L / 1000:.3f} km ({len_off:.1f}% off)")
    if err > 20 or len_off > 2:
        sys.exit("the timing layout does not match the outline: not written (layout change? try --year)")

    # distance along the outline of each corner marker (nearest point on the polyline)
    def along(q):
        a, b = P, np.roll(P, -1, 0); ab = b - a
        u = np.clip(((q - a) * ab).sum(1) / (ab ** 2).sum(1), 0, 1)
        foot = a + ab * u[:, None]; i = int(np.argmin(np.linalg.norm(foot - q, axis=1)))
        return float(cum[i] + u[i] * seg[i]), float(np.linalg.norm(foot[i] - q))

    # the timing lap starts on the start line and runs in the race direction:
    # measure every corner from there, the way the race does
    tp = lambda x, y: s * Rm @ np.array([x, mirror * y]) + t
    start_at, start_off = along(tp(mv["x"][0], mv["y"][0]))
    reverse = d == -1
    print(f"  start line {start_at:.0f} m along the outline ({start_off:.1f} m off); outline runs "
          f"{'against' if reverse else 'with'} the race direction")
    corners = []
    # lettered markers (Hungaroring 1A, 12A) are timing sub-points inside an
    # official turn, not turns of their own: the official count leaves them out
    official = [c for c in mv["corners"] if not c.get("letter")]
    for c in sorted(official, key=lambda c: c["number"]):
        raw, off = along(tp(c["trackPosition"]["x"], c["trackPosition"]["y"]))
        at = ((start_at - raw) if reverse else (raw - start_at)) % L
        label = f"{c['number']}{(c.get('letter') or '').lower()}"
        # F1 usually draws a corner's label on the outside of the bend: keep
        # that as a hint (the builder uses it only where it proves reliable)
        T = np.array([mv["x"], mv["y"]], float).T
        j = int(np.argmin(np.linalg.norm(T - [c["trackPosition"]["x"], c["trackPosition"]["y"]], axis=1)))
        tv = T[(j + 3) % len(T)] - T[j - 3]; a = math.radians(c.get("angle", 0))
        side = tv[0] * math.sin(a) - tv[1] * math.cos(a)
        hint = ("right" if side > 0 else "left") if mirror == 1 else ("left" if side > 0 else "right")
        corners.append({"n": c["number"], **({"label": label} if label != str(c["number"]) else {}),
                        "at": round(at / 5) * 5, "label_hint": hint})
        print(f"  T{label:<4} {at:6.0f} m  (marker {off:4.1f} m off the line)")
    ats = [c["at"] for c in corners]
    if ats != sorted(ats):
        print("  note: corner order along the outline differs from the numbering (check the start point)")

    os.makedirs(os.path.join(ROOT, "data", "circuit3d", "timing"), exist_ok=True)
    with open(os.path.join(ROOT, "data", "circuit3d", "timing", f"{cid}.json"), "w", encoding="utf-8") as f:
        json.dump({"source": f"{API}/{key}/{year}", "circuitName": mv.get("circuitName"), "year": year,
                   "corners": mv["corners"]}, f, separators=(",", ":"))
    p = os.path.join(ROOT, "data", "circuit-guides.json")
    g = json.load(open(p, encoding="utf-8"))
    entry = g["circuits"].setdefault(cid, {})
    if "--f1db" in sys.argv:
        fill_facts(entry, f1c, cid, sys.argv[sys.argv.index("--f1db") + 1], len(corners))
    entry["outline"] = {"start_at": round(start_at, 1), "reverse": reverse}
    entry["corners"] = corners
    entry["numbering_checked"] = (f"F1 timing data ({mv.get('circuitName')}, {year}): {len(corners)} corners, "
                                  f"outlines agree to {err:.0f} m RMS")
    with open(p, "w", encoding="utf-8") as f:
        json.dump(g, f, indent=2, ensure_ascii=False); f.write("\n")
    print(f"wrote {len(corners)} corners for {cid} to data/circuit-guides.json")


if __name__ == "__main__":
    main()
