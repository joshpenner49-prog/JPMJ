#!/usr/bin/env python3
"""Add JP's driver ratings for one round to data/ratings-2027.json.

  python3 tools/rate.py 1 Antonelli=8.5 Russell=7 "Pérez=6.5" ...
  python3 tools/rate.py 1 --show

Drivers are matched by surname or full name, accents ignored. Scores are 1-10
in half points. Re-running a round replaces only the drivers named.
"""
import json, os, sys, unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATH = os.path.join(ROOT, "data", "ratings-2027.json")
fold = lambda s: unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode().lower().strip()


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    d = json.load(open(PATH, encoding="utf-8"))
    rnd = next((r for r in d["rounds"] if r["round"] == int(sys.argv[1])), None)
    if not rnd:
        sys.exit(f"no round {sys.argv[1]}")
    if sys.argv[2] == "--show":
        names = {x["id"]: x["name"] for x in d["drivers"]}
        for k, v in sorted(rnd["ratings"].items(), key=lambda kv: -kv[1]):
            print(f"{v:4.1f}  {names[k]}")
        return
    lo, hi = d["scale"]
    for arg in sys.argv[2:]:
        name, _, val = arg.partition("=")
        hits = [x for x in d["drivers"] if fold(name) in (fold(x["name"]), fold(x["name"].split()[-1]))]
        if len(hits) != 1:
            sys.exit(f"'{name}' matches {len(hits)} drivers: nothing written")
        v = float(val)
        if not (lo <= v <= hi) or v * 2 != int(v * 2):
            sys.exit(f"{name}: {val} is not {lo}-{hi} in half points: nothing written")
        rnd["ratings"][hits[0]["id"]] = v
    json.dump(d, open(PATH, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    print(f"round {rnd['round']} ({rnd['event']}): {len(rnd['ratings'])} drivers rated")


if __name__ == "__main__":
    main()
