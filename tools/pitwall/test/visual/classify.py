#!/usr/bin/env python3
"""JP Pit Wall visual regression: investigate every pixel difference.

    python3 test/visual/classify.py <before-dir>[,<before-dir>...] <after-dir> [--json out.json]

For every screenshot, every region where "after" differs from the first "before" capture is located
in the page (from the element boxes shots.mjs records) and explained or failed:

- tower     : the tower's own pixels must equal the first before capture exactly (or, failing that, a
              repeat capture). Any difference inside the tower fails: the tower refactor may not move a pixel.
- badge     : the mode badge's rounded, semi-transparent border. Explained as renderer antialiasing only
              if the region lies inside the badge, changes no channel by more than 2 and the same pixels
              occur in a repeat capture of the unchanged code or the badge text/box is unchanged.
- transport : the same rule for the play button's ring.
- map       : explained as label-slot history only if the map tags' slots differ from the first before
              capture AND a before capture with exactly the same slots exists whose map is pixel-identical
              to "after". If no before capture has the same slots, the region is reported as
              "unverified" (not passed, not failed) with both slot lists, so it can be looked at.
- elsewhere outside the tower: a difference of at most 2/255 is explained only if a repeat capture of
              the unchanged code shows exactly the same pixels (otherwise "unverified");
- anything else, or a larger change in the badge or ring: fails.

No tolerance is ever applied to pixel values in the tower. Exit 0 only if nothing failed.
"""
import json, os, sys
import numpy as np
from PIL import Image

args = sys.argv[1:]
out_json = None
if "--json" in args:
    i = args.index("--json"); out_json = args[i + 1]; del args[i:i + 2]
befores, after = args[0].split(","), args[1]
log = lambda d: {x["name"]: x for x in json.load(open(os.path.join(d, "shots.json")))}
B_logs = [log(d) for d in befores]
A_log = log(after)

def load(d, n):
    return np.asarray(Image.open(os.path.join(d, n + ".png")).convert("RGBA")).astype(np.int16)

def regions(mask, cell=12):
    """Connected groups of differing pixels (cells of `cell` px, 8-connected)."""
    ys, xs = np.nonzero(mask)
    if not len(xs):
        return []
    cells = {}
    for x, y in zip(xs.tolist(), ys.tolist()):
        cells.setdefault((x // cell, y // cell), []).append((x, y))
    seen, out = set(), []
    for c in cells:
        if c in seen:
            continue
        stack, pts = [c], []
        seen.add(c)
        while stack:
            cx, cy = stack.pop()
            pts += cells[(cx, cy)]
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    k = (cx + dx, cy + dy)
                    if k in cells and k not in seen:
                        seen.add(k); stack.append(k)
        px = np.array(pts)
        out.append({"box": [int(px[:, 0].min()), int(px[:, 1].min()), int(px[:, 0].max()), int(px[:, 1].max())], "pixels": len(pts)})
    return out

inside = lambda r, b: b is not None and r[0] >= b[0] and r[1] >= b[1] and r[2] < b[2] and r[3] < b[3]
overlaps = lambda r, b: b is not None and not (r[2] < b[0] or r[0] >= b[2] or r[3] < b[1] or r[1] >= b[3])
crop = lambda img, b: img[b[1]:b[3], b[0]:b[2]]

rows, failed, unverified = [], 0, 0
ALL_BEFORES, ALL_LOGS = befores, B_logs
for name in sorted(A_log):
    a = load(after, name)
    # repeat captures may hold only some shots (e.g. one shot captured many times); the first must hold all
    use = [k for k, d in enumerate(ALL_BEFORES) if name in ALL_LOGS[k] and os.path.exists(os.path.join(d, name + ".png"))]
    if 0 not in use:
        raise SystemExit(f"{name}: missing in the first before capture")
    befores, B_logs = [ALL_BEFORES[k] for k in use], [ALL_LOGS[k] for k in use]
    bs = [load(d, name) for d in befores]
    L = A_log[name]["layout"]
    row = {"name": name, "regions": [], "layout_same": all(B_logs[k][name]["layout"][e] == L[e] for k in range(len(befores)) for e in ("tower", "badge", "map", "side", "transport", "header")),
           "grid_same": all(B_logs[k][name]["grid"] == A_log[name]["grid"] for k in range(len(befores)))}
    if any(b.shape != a.shape for b in bs):
        row["verdict"] = "FAIL: image size differs"; failed += 1; rows.append(row); continue
    tw = L["tower"]
    # the tower's own pixels: its box, minus the fixed control bar drawn over it on phones
    def tower_px(img):
        t = img[tw[1]:tw[3], tw[0]:tw[2]].copy()
        tr = L["transport"]
        if tr:
            y0, y1, x0, x1 = max(tr[1], tw[1]) - tw[1], min(tr[3], tw[3]) - tw[1], max(tr[0], tw[0]) - tw[0], min(tr[2], tw[2]) - tw[0]
            if y1 > y0 and x1 > x0:
                t[y0:y1, x0:x1] = 0
        return t
    row["tower_identical"] = bool(tw and np.array_equal(tower_px(a), tower_px(bs[0])))
    d1 = np.any(a != bs[0], axis=2)
    for r in regions(d1):
        x0, y0, x1, y1 = r["box"]
        sub = np.abs(a[y0:y1 + 1, x0:x1 + 1] - bs[0][y0:y1 + 1, x0:x1 + 1]).max()
        r["max_channel_delta"] = int(sub)
        # does some repeat capture of the unchanged code show exactly these pixels?
        r["seen_in_repeat_capture"] = [os.path.basename(befores[k]) for k in range(1, len(bs)) if np.array_equal(a[y0:y1 + 1, x0:x1 + 1], bs[k][y0:y1 + 1, x0:x1 + 1])]
        where = [e for e in ("tower", "badge", "transport", "map", "side", "header") if overlaps(r["box"], L[e])]
        r["in"] = where
        # fixed controls are drawn over the tower's box on phones (the control bar), so they are checked first
        if inside(r["box"], L["transport"]) and sub <= 2:
            r["verdict"] = "explained: control bar antialiasing (play button ring; at most 2/255 on a channel)" + (f"; same pixels in {r['seen_in_repeat_capture'][0]}" if r["seen_in_repeat_capture"] else "")
        elif "tower" in where and inside(r["box"], tw):
            r["verdict"] = "FAIL: difference inside the tower"
        elif inside(r["box"], L["badge"]) and sub <= 2:
            r["verdict"] = "explained: mode badge border antialiasing (at most 2/255 on a channel)" + (f"; same pixels in {r['seen_in_repeat_capture'][0]}" if r["seen_in_repeat_capture"] else "")
        elif inside(r["box"], L["map"]):
            tags_a, tags_b = A_log[name]["layout"]["tags"], B_logs[0][name]["layout"]["tags"]
            if tags_a == tags_b:
                r["verdict"] = "FAIL: map differs although every tag is in the same slot"
            else:
                r["tag_slots_changed"] = sorted(set(tags_a) ^ set(tags_b))
                same = [k for k in range(len(bs)) if B_logs[k][name]["layout"]["tags"] == tags_a]
                ok = [k for k in same if np.array_equal(crop(a, L["map"]), crop(bs[k], L["map"]))]
                if ok:
                    r["verdict"] = f"explained: map tags in other slots (label history); the map equals {os.path.basename(befores[ok[0]])}, a capture of the unchanged code with the same slots, pixel for pixel"
                elif same:
                    r["verdict"] = "FAIL: a capture with the same tag slots exists but the map differs from it"
                else:
                    r["verdict"] = "unverified: map tags in other slots (label history), and no before capture has the same slots"
        elif sub <= 2 and r["seen_in_repeat_capture"]:
            el = next((k for k in ("flag",) if L.get(k) and inside(r["box"], L[k])), None)
            r["verdict"] = f"explained: renderer variant (at most 2/255 on a channel){' on the ' + el + ' chip border' if el else ''}; the unchanged code produced exactly these pixels in {r['seen_in_repeat_capture'][0]}"
        elif sub <= 2:
            r["verdict"] = "unverified: small variant (at most 2/255 on a channel) outside the tower, not seen in a repeat capture"
        else:
            r["verdict"] = "FAIL: unexplained difference"
        if r["verdict"].startswith("FAIL"):
            failed += 1
        if r["verdict"].startswith("unverified"):
            unverified += 1
        row["regions"].append(r)
    if not row["tower_identical"] or not row["grid_same"] or not row["layout_same"]:
        failed += 1
    rows.append(row)
    flag = "OK  " if row["tower_identical"] and row["grid_same"] and row["layout_same"] and not any(x["verdict"][:4] in ("FAIL", "unve") for x in row["regions"]) else "LOOK"
    print(f"{flag} {name}: tower {'identical' if row['tower_identical'] else 'DIFFERS'}, grid {'same' if row['grid_same'] else 'DIFFERS'}, layout {'same' if row['layout_same'] else 'DIFFERS'}, {len(row['regions'])} region(s) differ from {os.path.basename(befores[0])}")
    for r in row["regions"]:
        print(f"       {r['pixels']} px at {','.join(map(str, r['box']))} (max delta {r['max_channel_delta']}, in {'/'.join(r['in']) or 'page'}): {r['verdict']}" + (f" [slots changed: {' '.join(r['tag_slots_changed'])}]" if r.get("tag_slots_changed") else ""))
print(f"\n{len(rows)} shots; {failed} failure(s); {unverified} unverified region(s)")
if out_json:
    json.dump({"befores": ALL_BEFORES, "after": after, "failed": failed, "unverified": unverified, "rows": rows}, open(out_json, "w"), indent=1)
sys.exit(1 if failed else 0)
