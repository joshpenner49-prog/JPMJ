#!/usr/bin/env python3
"""
Build the data for a 3D circuit guide: data/circuit3d/<id>.json.

  python3 tools/build_circuit3d.py <f1-circuits clone> <dem folder> <id>

Inputs:
  data/circuit-guides.json        hand-checked facts and official corner numbering
  <f1-circuits>/circuits/<id>.geojson   track outline (github.com/bacinger/f1-circuits, MIT)
  <dem>/<tile>.tif                Copernicus GLO-30 elevation tile, from
      https://copernicus-dem-30m.s3.amazonaws.com/<tile>/<tile>.tif
  <dem>/<tile with _WBM>.tif      its water body mask (optional), from <tile>/AUXFILES/

The outline is resampled every 10 m in local metres (x east, y north). Elevation is
sampled from the 30 m Copernicus surface model, which includes trees and buildings,
so it is median-filtered and smoothed along the track: treat every height as
approximate (a few metres). Corner direction and angle are measured from the outline.
Requires numpy and tifffile (pip install tifffile imagecodecs).
"""
import json, math, os, sys
import numpy as np
import tifffile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
R = 6371008.8


def circ_gauss(a, sig):
    k = int(sig * 3); x = np.arange(-k, k + 1); w = np.exp(-x ** 2 / (2 * sig ** 2)); w /= w.sum()
    return np.convolve(np.concatenate([a[-k:], a, a[:k]]), w, "valid")


def circ_median(a, w):
    k = w // 2; e = np.concatenate([a[-k:], a, a[:k]])
    return np.array([np.median(e[i:i + w]) for i in range(len(a))])


def main(f1c, demdir, cid):
    cfg = json.load(open(os.path.join(ROOT, "data", "circuit-guides.json"), encoding="utf-8"))["circuits"][cid]
    feat = json.load(open(os.path.join(f1c, "circuits", f"{cid}.geojson")))["features"][0]
    c = feat["geometry"]["coordinates"]
    if c[0] == c[-1]:
        c = c[:-1]
    lat0 = float(np.mean([p[1] for p in c])); lon0 = float(np.mean([p[0] for p in c]))
    mx = math.radians(1) * R * math.cos(math.radians(lat0)); my = math.radians(1) * R
    P = np.array([((lon - lon0) * mx, (lat - lat0) * my) for lon, lat in c])
    seg = np.linalg.norm(np.roll(P, -1, 0) - P, axis=1); L = float(seg.sum())
    cum = np.concatenate([[0], np.cumsum(seg)])
    STEP = 5.0
    s = np.arange(0, L, STEP)
    Q = np.array([np.interp(s, cum, np.append(P[:, k], P[0, k])) for k in (0, 1)]).T
    # start on the start line and run in the race direction (official_corners.py
    # measures both from F1's timing data); corner distances are from there
    ol = cfg.get("outline")
    if ol:
        Q = np.roll(Q, -(int(round(ol["start_at"] / STEP)) % len(Q)), 0)
        if ol["reverse"]:
            Q = np.concatenate([Q[:1], Q[1:][::-1]])

    # elevation (bilinear) from the Copernicus tile. Some countries have no
    # public GLO-30 tile (Azerbaijan, Armenia): the track is then drawn flat
    # and the data says so ("elevation": false)
    has_elev = True
    try:
        tif = tifffile.TiffFile(os.path.join(demdir, cfg["dem_tile"] + ".tif"))
        dem = tif.pages[0].asarray()
        tags = {t.name: t.value for t in tif.pages[0].tags.values()}
        lon_tl, lat_tl = tags["ModelTiepointTag"][3], tags["ModelTiepointTag"][4]
        # pixels are wider than they are tall north of 50 deg (GLO-30 thins columns
        # towards the poles), so x and y have their own spacing
        px, py = tags["ModelPixelScaleTag"][0], tags["ModelPixelScaleTag"][1]

        def elev(x, y):
            lon = lon0 + x / mx; lat = lat0 + y / my
            col = (lon - lon_tl) / px - 0.5; row = (lat_tl - lat) / py - 0.5
            c0, r0 = int(col), int(row); fc, fr = col - c0, row - r0
            v = dem[r0:r0 + 2, c0:c0 + 2]
            return v[0, 0] * (1 - fc) * (1 - fr) + v[0, 1] * fc * (1 - fr) + v[1, 0] * (1 - fc) * fr + v[1, 1] * fc * fr
        Z = circ_gauss(circ_median(np.array([elev(*q) for q in Q]), 31), 24)
    except (FileNotFoundError, tifffile.TiffFileError):
        print(f"  no elevation tile {cfg['dem_tile']}: drawn flat")
        has_elev = False; Z = np.zeros(len(Q)); lon_tl = lat_tl = px = py = None

    # bridges (Suzuka's figure of eight): the satellite surface model carries the
    # bridge deck for both roads, so drop the lower road under the upper one,
    # blended over ~150 m each side. circuit-guides.json names which is which:
    # "crossings": [{"over_at": m, "under_at": m, "clearance_m": 7}]
    for x in cfg.get("crossings", []):
        io, iu = int(round(x["over_at"] / STEP)), int(round(x["under_at"] / STEP))
        drop = max(0.0, Z[iu] - (Z[io] - x.get("clearance_m", 7)))
        idx = np.arange(len(Z)); dist = np.abs((idx - iu + len(Z) // 2) % len(Z) - len(Z) // 2) * STEP
        Z = Z - drop * np.exp(-(dist / 90.0) ** 2)

    # heading change per step -> curvature
    d = np.roll(Q, -1, 0) - Q
    hd = np.arctan2(d[:, 1], d[:, 0])
    dh = (np.roll(hd, -1) - hd + np.pi) % (2 * np.pi) - np.pi
    k = circ_gauss(dh, 4)
    N = len(Q)

    # snap each official corner to the sharpest point near it, and measure its
    # extent and angle, without reaching past the midpoint to a neighbouring
    # corner (chicanes and double-apex corners stay separate)
    def place(use_hints, cfg=cfg):
        corners = []
        starts = [int(round(cn["at"] / STEP)) % N for cn in cfg["corners"]]
        for j, cn in enumerate(cfg["corners"]):
            i0 = starts[j]
            gap_prev = (i0 - starts[j - 1]) % N if len(starts) > 1 else N
            gap_next = (starts[(j + 1) % len(starts)] - i0) % N if len(starts) > 1 else N
            lo, hi = max(1, gap_prev // 2), max(1, gap_next // 2)
            win = [(i0 + d) % N for d in range(-min(8, lo - 1 or 0), min(8, hi - 1 or 0) + 1)] or [i0]
            # the nearest local peak of curvature to the official marker, not the
            # sharpest bend in reach (Spa: Eau Rouge's left must not snap to
            # Raidillon's sharper right just after it)
            peaks = [q for q in win if abs(k[q]) >= abs(k[(q - 1) % N]) and abs(k[q]) >= abs(k[(q + 1) % N])
                     and abs(k[q]) > math.radians(0.6)]
            dist = lambda q: abs((q - i0 + N // 2) % N - N // 2)
            if use_hints and cn.get("label_hint") and peaks:
                # chicanes: where bends of both directions are in reach, take the
                # one F1's label marks, if it is a real bend (40% of the sharpest)
                want = 1 if cn["label_hint"] == "left" else -1
                strong = max(abs(k[q]) for q in peaks)
                match = [q for q in peaks if np.sign(k[q]) == want and abs(k[q]) >= 0.4 * strong]
                if match:
                    peaks = match
            # direction is ambiguous where real bends both ways sit within reach
            # of the marker (chicanes) and no reliable hint picked one
            both = [q for q in peaks if abs(k[q]) >= 0.5 * max(abs(k[r]) for r in peaks)] if peaks else []
            unsure = not (use_hints and cn.get("label_hint")) and len({np.sign(k[q]) for q in both}) > 1
            unsure = unsure or cn["n"] in cfg.get("dir_unsure", [])  # checked by hand against the FIA map
            apex = min(peaks, key=dist) if peaks else max(win, key=lambda q: abs(k[q]))
            sign = np.sign(k[apex]); thr = math.radians(0.6)
            off = (apex - i0 + N // 2) % N - N // 2  # apex position relative to the official marker
            a = apex
            while sign * k[(a - 1) % N] > thr and (apex - a) < 60 and (a - 1 - apex + off) > -lo: a -= 1
            b = apex
            while sign * k[(b + 1) % N] > thr and (b - apex) < 60 and (b + 1 - apex + off) < hi: b += 1
            ang = math.degrees(sum(dh[q % N] for q in range(a, b + 1)))
            corners.append({"n": cn["n"], **({"label": cn["label"]} if "label" in cn else {}), "i": apex * 1,
                            "at_m": round(apex * STEP), "dir": "left" if ang > 0 else "right",
                            "angle": round(abs(ang) / 5) * 5, "elev": round(float(Z[apex]), 1),
                            **({"dir_unsure": True} if unsure else {})})
        return corners

    # use F1's label sides only on circuits where they agree with the geometry
    # (a few circuits draw them consistently on the inside: then read them flipped)
    corners = place(False)
    hinted = [(c, cn) for c, cn in zip(corners, cfg["corners"]) if cn.get("label_hint")]
    agree = sum(c["dir"] == cn["label_hint"] for c, cn in hinted) / len(hinted) if hinted else 0.5
    if agree <= 0.2:
        flip = {"left": "right", "right": "left"}
        cfg = dict(cfg, corners=[dict(cn, label_hint=flip[cn["label_hint"]]) if cn.get("label_hint") else cn
                                 for cn in cfg["corners"]])
    use = agree >= 0.8 or agree <= 0.2
    if use:
        corners = place(True, cfg)
    print(f"  label hints agree on {agree:.0%} of corners: {'used' + (' (flipped)' if agree <= 0.2 else '') if use else 'not used'}")

    # water (lakes, rivers, sea) from the Copernicus water body mask, as a grid around the track
    water = None
    wpath = os.path.join(demdir, cfg["dem_tile"].replace("_DEM", "_WBM") + ".tif")
    if has_elev and os.path.exists(wpath):
        wbm = tifffile.imread(wpath)
        M = 500.0
        x0, x1 = Q[:, 0].min() - M, Q[:, 0].max() + M
        y0, y1 = Q[:, 1].min() - M, Q[:, 1].max() + M
        c0 = int((lon0 + x0 / mx - lon_tl) / px); c1 = int((lon0 + x1 / mx - lon_tl) / px) + 1
        r0 = int((lat_tl - (lat0 + y1 / my)) / py); r1 = int((lat_tl - (lat0 + y0 / my)) / py) + 1
        sub = wbm[r0:r1, c0:c1]
        water = {
            "x0": round(((lon_tl + c0 * px) - lon0) * mx, 1), "y0": round(((lat_tl - r0 * py) - lat0) * my, 1),
            "dx": round(px * mx, 3), "dy": round(py * my, 3),
            "rows": ["".join("1" if v > 0 else "0" for v in row) for row in sub],
        }

    out_step = 2  # every 10 m
    pts = [[round(float(Q[i, 0]), 1), round(float(Q[i, 1]), 1), round(float(Z[i]), 2)] for i in range(0, N, out_step)]
    for cn in corners:
        cn["i"] = cn.pop("i") // out_step
    out = {
        "_about": ("Generated by tools/build_circuit3d.py. Outline: f1-circuits (MIT). Elevation: Copernicus GLO-30, smoothed, "
                   "approximate. Do not edit by hand."),
        "id": cid, "name": cfg["name"], "place": cfg["place"], "f1db": cfg["f1db"],
        "numbering_checked": cfg["numbering_checked"], "elevation": has_elev,
        "outline_length_m": round(L), "step_m": STEP * out_step,
        "elev_min": round(float(Z.min()), 1), "elev_max": round(float(Z.max()), 1),
        "points": pts, "corners": corners, "notes": cfg.get("notes") or {}, "corner_names": cfg.get("corner_names") or {}, "water": water, "straight_mode_zones": cfg["straight_mode_zones"],
    }
    path = os.path.join(ROOT, "data", "circuit3d", f"{cid}.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
    off = abs(L / 1000 - cfg["f1db"]["length_km"]) / cfg["f1db"]["length_km"] * 100
    print(f"Wrote {path}: {len(pts)} points, outline {L/1000:.3f} km vs official {cfg['f1db']['length_km']} km ({off:.2f}% off), "
          f"elevation {out['elev_min']}-{out['elev_max']} m")
    for cn in corners:
        print(f"  T{cn['n']:<2} {cn['at_m']:5d} m  {cn['dir']:5s} ~{cn['angle']} deg{'  (direction unsure)' if cn.get('dir_unsure') else ''}")
    if off > 1.5:
        sys.exit("outline length is more than 1.5% off the official length: wrong layout?")


if __name__ == "__main__":
    main(*sys.argv[1:4])
