#!/usr/bin/env python3
"""
Independent reference results for the Pit Wall integration tests, from f1db
(github.com/f1db/f1db, CC BY 4.0), the dataset tools/f1db_stats.py already uses.

  python3 tools/pitwall/test/make_reference.py <f1db checkout> <season> <round dir> <session_key> [race|qualifying|sprint|sprint-qualifying|fp1|fp2|fp3]
  e.g. ... /path/to/f1db 2026 09-great-britain 11326
       ... /path/to/f1db 2026 06-monaco 11295 qualifying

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

def practice(d, race, season, rnd, n):
    res = yaml.safe_load(open(os.path.join(d, f"free-practice-{n}-results.yml")))
    return {
        "source": f"f1db {season}/{rnd} practice {n} (CC BY 4.0)",
        "official_name": race.get("officialName"),
        "classification": [{"position": r["position"] if isinstance(r["position"], int) else None, "driver": r["driverNumber"],
                            "time_s": secs(r.get("time")), "laps": r.get("laps")} for r in res],
    }

def qualifying(d, race, season, rnd, file="qualifying-results.yml"):
    res = yaml.safe_load(open(os.path.join(d, file)))
    return {
        "source": f"f1db {season}/{rnd} qualifying (CC BY 4.0)",
        "official_name": race.get("officialName"),
        "classification": [{"position": r["position"] if isinstance(r["position"], int) else None,
                            "position_text": str(r["position"]), "driver": r["driverNumber"],
                            "q1": secs(r.get("q1")), "q2": secs(r.get("q2")), "q3": secs(r.get("q3")),
                            "laps": r.get("laps")} for r in res],
    }

def main(f1db, season, rnd, sk, kind="race"):
    d = os.path.join(f1db, "src", "data", "seasons", season, "races", rnd)
    race = yaml.safe_load(open(os.path.join(d, "race.yml")))
    out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "reference")
    os.makedirs(out, exist_ok=True)
    if kind in ("qualifying", "sprint-qualifying", "fp1", "fp2", "fp3"):
        ref = (qualifying(d, race, season, rnd) if kind == "qualifying"
               else qualifying(d, race, season, rnd, "sprint-qualifying-results.yml") if kind == "sprint-qualifying"
               else practice(d, race, season, rnd, kind[-1]))
        json.dump(ref, open(os.path.join(out, f"{sk}.json"), "w"), indent=1)
        print(sk, "qualifying", len(ref["classification"]), ref["classification"][0])
        return
    pre = "sprint-" if kind == "sprint" else ""
    res = yaml.safe_load(open(os.path.join(d, pre + "race-results.yml")))
    fl = yaml.safe_load(open(os.path.join(d, pre + "fastest-laps.yml")))
    pf = os.path.join(d, "pit-stops.yml")
    pits = (yaml.safe_load(open(pf)) or []) if not pre else []  # f1db has no sprint pit stops
    count = {}
    for p in pits:
        count[p["driverNumber"]] = count.get(p["driverNumber"], 0) + 1
    ref = {
        "source": f"f1db {season}/{rnd} (CC BY 4.0)",
        "laps_scheduled": race.get("sprintRaceLaps") if pre else race.get("laps"),
        "official_name": race.get("officialName"),
        "classification": [{"position": r["position"] if isinstance(r["position"], int) else None,
                            "position_text": str(r["position"]), "driver": r["driverNumber"], "laps": r["laps"],
                            "time_penalty": r.get("timePenalty"), "retired": r.get("reasonRetired")} for r in res],
        "fastest_lap": {"driver": fl[0]["driverNumber"], "lap": fl[0]["lap"], "time_s": secs(fl[0]["time"])},
        "pit_stops": count,
    }
    json.dump(ref, open(os.path.join(out, f"{sk}.json"), "w"), indent=1)
    print(sk, ref["laps_scheduled"], len(ref["classification"]), ref["fastest_lap"], sum(count.values()), "stops")

if __name__ == "__main__":
    if len(sys.argv) not in (5, 6):
        sys.exit(__doc__)
    main(*sys.argv[1:])
