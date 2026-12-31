#!/usr/bin/env python3
"""
Independent reference results for the Pit Wall integration tests, from f1db
(github.com/f1db/f1db, CC BY 4.0), the dataset tools/f1db_stats.py already uses.

  python3 tools/pitwall/test/make_reference.py <f1db checkout> <season> <round dir> <session_key>
  e.g. ... /path/to/f1db 2026 09-great-britain 11326

Writes tools/pitwall/data/reference/<session_key>.json (git-ignored with the rest of data/).
The tests compare what the store reconstructs from OpenF1 against this, so a fault in the
provider or in our code shows up against a source that is neither.
"""
import json, os, sys
import yaml

def secs(t):
    if t in (None, ""):
        return None
    parts = str(t).lstrip("+").split(":")
    return round(sum(float(p) * 60 ** i for i, p in enumerate(reversed(parts))), 3)

def main(f1db, season, rnd, sk):
    d = os.path.join(f1db, "src", "data", "seasons", season, "races", rnd)
    race = yaml.safe_load(open(os.path.join(d, "race.yml")))
    res = yaml.safe_load(open(os.path.join(d, "race-results.yml")))
    fl = yaml.safe_load(open(os.path.join(d, "fastest-laps.yml")))
    pits = yaml.safe_load(open(os.path.join(d, "pit-stops.yml"))) or []
    count = {}
    for p in pits:
        count[p["driverNumber"]] = count.get(p["driverNumber"], 0) + 1
    ref = {
        "source": f"f1db {season}/{rnd} (CC BY 4.0)",
        "laps_scheduled": race.get("laps"),
        "official_name": race.get("officialName"),
        "classification": [{"position": r["position"] if isinstance(r["position"], int) else None,
                            "position_text": str(r["position"]), "driver": r["driverNumber"], "laps": r["laps"],
                            "time_penalty": r.get("timePenalty"), "retired": r.get("reasonRetired")} for r in res],
        "fastest_lap": {"driver": fl[0]["driverNumber"], "lap": fl[0]["lap"], "time_s": secs(fl[0]["time"])},
        "pit_stops": count,
    }
    out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "reference")
    os.makedirs(out, exist_ok=True)
    json.dump(ref, open(os.path.join(out, f"{sk}.json"), "w"), indent=1)
    print(sk, ref["laps_scheduled"], len(ref["classification"]), ref["fastest_lap"], sum(count.values()), "stops")

if __name__ == "__main__":
    if len(sys.argv) != 5:
        sys.exit(__doc__)
    main(*sys.argv[1:])
