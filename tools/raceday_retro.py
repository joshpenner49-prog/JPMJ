#!/usr/bin/env python3
"""
Build an Annual-edition JP Race Day Programme (series "annual") for a race
that never had one at the time, using only what was known on race morning.

  python3 tools/raceday_retro.py path/to/f1db 2026 01-australia raceday/2026-australia

Reads the hand-written editorial.json in the edition folder (storylines,
circuit notes, Pirelli plan, Straight Mode zones, sources...) and fills in
everything that comes from timing data, from f1db (CC BY 4.0):
  race meta, local race time, circuit facts, lap record before this season,
  median pit-lane times and stop counts at the last three races at the
  circuit, weekend schedule, the starting grid with pit-lane starts and
  grid penalties, pole time, and the standings entering the race
  (written to the folder's standings.json, which build_raceday.py reads).
editorial.json wins wherever both set a field. Then build with:
  python3 tools/build_raceday.py raceday/2026-australia --final
"""
import datetime as dt
import glob
import json
import os
import statistics
import sys

import yaml

LOADER = getattr(yaml, "CSafeLoader", yaml.SafeLoader)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEAM = {"mercedes": "Mercedes", "ferrari": "Ferrari", "mclaren": "McLaren", "red-bull": "Red Bull",
        "racing-bulls": "Racing Bulls", "alpine": "Alpine", "haas": "Haas", "audi": "Audi",
        "williams": "Williams", "aston-martin": "Aston Martin", "cadillac": "Cadillac"}
WORDS = {0: "None", 1: "One", 2: "Two", 3: "Three", 4: "Four", 5: "Five", 6: "Six", 7: "Seven", 8: "Eight", 9: "Nine", 10: "All 10"}

# the same in every edition (from the live programmes)
COMMON = {
    "strategy": {
        "undercut": "Undercut: pit first and use the new tyres' extra grip to gain the time you lose in the pit lane before your rival stops. It works best when new tyres are much faster than worn ones.",
        "overcut": "Overcut: stay out longer and gain time on a clear track while your rival is held up on cold new tyres or in traffic. It works best when tyres warm up slowly or the pitting car rejoins in traffic.",
        "neutralisation_kind": "analysis",
        "one_vs_two_kind": "analysis",
        "pit_window_kind": "verified",
        "tyres_kind": "verified",
        "tyre_plan_note": "the predicted race strategies and pit windows from Pirelli after qualifying.",
        "foot": "Pit times: f1db · Compounds and strategy: Pirelli",
    },
    "circuit": {"overtaking_aids_kind": "verified", "time_gain_loss_kind": "analysis", "aero_note": None, "map_sections": [],
                "overtaking_aids_note": "Active aero Straight Mode works in FIA-designated zones, and Overtake Mode gives a car within one second of the car ahead at the detection point extra electrical energy."},
    "briefing": {
        "grid_note": "The official starting grid.",
        "sign_off": False,
        "sign_off_note": "Annual editions carry no sign-off.",
        "sign_off_title": None,
        "glossary": [
            ["Undercut", "Pitting before a rival to use new tyres' extra pace to get ahead when they stop."],
            ["Overcut", "Staying out longer than a rival to gain time while they warm up new tyres or sit in traffic."],
            ["Pit window", "The range of laps when a stop makes strategic sense."],
            ["Degradation", "How quickly a tyre loses grip and lap time as it wears."],
            ["VSC", "Virtual Safety Car: everyone must slow to a set pace; positions are frozen and no one may overtake."],
            ["Safety Car", "A physical car leads the field at reduced speed, bunching everyone up behind it."],
            ["Straight Mode", "2026 active aero: wings flatten to cut drag in designated zones. Replaces DRS."],
            ["Overtake Mode", "Extra electrical energy for a car within one second of the car ahead at the detection point."],
            ["Parc fermé", "From qualifying until the race, cars cannot be changed without a penalty."],
        ],
    },
    "sources": {
        "f1db": {"label": "f1db: results, grid, timing, pit stops and standings (CC BY 4.0)", "url": "https://github.com/f1db/f1db"},
        "outline": {"label": "f1-circuits, track outline (MIT)", "url": "https://github.com/bacinger/f1-circuits"},
        "vsc": {"label": "VSC and SC savings: FormulaDream; Race Sundays", "url": "https://www.formuladream.app/blog/f1-pit-stop-cost-measured"},
        "regs": {"label": "2026 aero rules: Motor Sport", "url": "https://www.motorsportmagazine.com/articles/single-seaters/f1/explained-the-new-mode-names-for-active-aero-and-energy-boost-for-f1-2026/"},
    },
    "annual_note": "Annual edition · made in December 2026 from race-morning information",
}


def nth(n):
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def load(p):
    return yaml.load(open(p, encoding="utf-8"), Loader=LOADER) if os.path.exists(p) else None


def merge(a, b):
    for k, v in b.items():
        if isinstance(v, dict) and isinstance(a.get(k), dict) and not k.startswith("_"):
            merge(a[k], v)
        else:
            a[k] = v
    return a


def secs(t):
    t = str(t)
    if ":" in t:
        m, s = t.split(":")
        return int(m) * 60 + float(s)
    return float(t)


def driver_name(f1db, did, cache={}):
    if did not in cache:
        n = load(f"{f1db}/src/data/drivers/{did}.yml")["name"]
        cache[did] = n.replace(" Jr.", "").replace(" Sr.", "")
    return cache[did]


def local(date, time, off):
    if isinstance(time, int):  # YAML 1.1 reads an unquoted 16:00 as base 60
        time = "%02d:%02d" % divmod(time, 60)
    d = dt.datetime.fromisoformat(f"{date}T{str(time)[:5]}") + dt.timedelta(hours=off)
    return d


def main(f1db, season, slug, folder):
    data = f"{f1db}/src/data"
    rdir = f"{data}/seasons/{season}/races/{slug}"
    race = load(f"{rdir}/race.yml")
    edi = json.load(open(os.path.join(folder, "editorial.json"), encoding="utf-8"))
    off = edi["utc_offset"]
    gp = load(f"{data}/grands-prix/{race['grandPrixId']}.yml")
    circ = load(f"{data}/circuits/{race['circuitId']}.yml")
    rnd = race["round"]
    # race-morning figures: a race cut short on the day keeps its scheduled
    # distance here (f1db's laps/distance record what was actually run)
    if race.get("scheduledLaps"):
        race["laps"] = race["scheduledLaps"]
        race["distance"] = race.get("scheduledDistance") or round(race["laps"] * race["courseLength"], 3)
    rounds_total = len(glob.glob(f"{data}/seasons/{season}/races/*/race.yml"))

    start = local(race["date"], race["time"], off)
    ed = {
        "_about": "Annual edition of the JP Race Day Programme, made in December for the season's Annual book with only what was known on race morning. Built by tools/raceday_retro.py from editorial.json plus f1db; do not edit by hand.",
        "status": "final", "series": "annual", "edition": None, "season": season, "round": rnd,
        "rounds_total": rounds_total, "grand_prix": gp["fullName"], "circuit_name": circ["fullName"],
        "race_date": start.strftime("%A %-d %B %Y"), "race_date_iso": start.date().isoformat(),
        "race_time": start.strftime("%H:%M"), "race_laps": race["laps"], "facts_source": "f1db",
    }

    # ---- circuit facts ----
    turns = f'{race["turns"]}, {"clockwise" if race["direction"] == "CLOCKWISE" else "anticlockwise"}'
    past = []  # (year, race dir) at this circuit, before this season
    for p in sorted(glob.glob(f"{data}/seasons/*/races/*/race.yml")):
        y = int(p.split("/seasons/")[1].split("/")[0])
        if y >= season:
            continue
        r = load(p)
        if r["circuitId"] == race["circuitId"]:
            past.append((y, os.path.dirname(p), r))
    first = past[0][0] if past else season
    rec = None
    for y, d, r in past:
        if r.get("circuitLayoutId") != race["circuitLayoutId"]:
            continue
        fl = load(f"{d}/fastest-laps.yml") or []
        for f in fl:
            if f["position"] == 1 and (rec is None or secs(f["time"]) < secs(rec[0])):
                rec = (f["time"], y, driver_name(f1db, f["driverId"]))
    layout_years = [y for y, d, r in past if r.get("circuitLayoutId") == race["circuitLayoutId"]]
    facts = [
        {"label": "Circuit length", "value": f'{race["courseLength"]:.3f} km', "kind": "verified", "source": "f1db"},
        {"label": "Race laps", "value": str(race["laps"]), "kind": "verified", "source": "f1db"},
        {"label": "Race distance", "value": f'{race["distance"]:.3f} km', "kind": "verified", "source": "f1db"},
        {"label": "Corners", "value": turns, "kind": "verified", "source": "f1db"},
        {"label": "First Grand Prix", "value": str(first), "kind": "verified", "source": "f1db"},
    ]
    if rec:
        facts.append({"label": f"Lap record ({min(layout_years)} layout)",
                      "value": f"{rec[0]} ({rec[1]})", "kind": "verified", "source": "f1db"})

    # ---- pit lane and stop history, last three races here ----
    last3 = past[-3:]
    med, hist = [], []
    for y, d, r in last3:
        ps = load(f"{d}/pit-stops.yml") or []
        t = [secs(p["time"]) for p in ps if p.get("time") and 10 <= secs(p["time"]) <= 45]
        if t:
            med.append((y, statistics.median(t)))
        res = load(f"{d}/race-results.yml") or []
        top = [x["driverId"] for x in res if str(x["position"]).isdigit() and int(x["position"]) <= 10]
        stops = {}
        for p in ps:
            stops[p["driverId"]] = max(stops.get(p["driverId"], 0), p["stop"])
        counts = [stops.get(x, 0) for x in top]
        hist.append((y, counts))
    if med:
        lane = f"about {round(statistics.mean(m for _, m in med))} s"
        med_txt = ", ".join(f"{m:.1f} s in {y}" for y, m in med)
        lane_kind = "measured"
    else:
        # a new circuit: nothing measured yet, so editorial.json says what
        # was published before the race (or the cell says so plainly)
        lane = edi.get("strategy", {}).get("pit_lane_text", "not yet measured")
        lane_kind = edi.get("strategy", {}).get("pit_lane_kind")
        med_txt = ""

    history = []
    times = lambda k: {1: "once", 2: "twice"}.get(k, f"{WORDS[k].lower()} times")
    fixes = edi.get("strategy", {}).pop("history_fix", {})
    for y, counts in hist:
        if str(y) in fixes:
            # red flags and wet races: f1db counts tyre changes made under a
            # red flag as stops, so editorial.json describes that year instead
            history.append({"year": y, "kind": "measured", **fixes[str(y)]})
            continue
        c = {k: counts.count(k) for k in set(counts)}
        main_k = max(c, key=lambda k: (c[k], -k))
        word = "No stop" if main_k == 0 else ("One stop" if main_k == 1 else f"{WORDS[main_k]} stops")
        pattern = word if c[main_k] >= 8 else ("Mostly " + word.lower() if c[main_k] >= 6 else "Mixed")
        parts = [f"{WORDS[c[k]]} {'stopped ' + times(k) if k else 'did not stop'}" for k in sorted(c, key=lambda k: -c[k])]
        detail = ("All of the top 10" + parts[0][6:] if c[main_k] == 10 else
                  parts[0] + " of the top 10" + ("" if len(parts) == 1 else ", " + ", ".join(p.lower() for p in parts[1:])))
        history.append({"year": y, "pattern": pattern, "detail": detail, "kind": "measured"})

    # ---- schedule (local) ----
    sched = []
    pairs = [("freePractice1", "Practice 1"), ("freePractice2", "Practice 2"), ("freePractice3", "Practice 3"),
             ("sprintQualifying", "Sprint Qualifying"), ("sprintRace", f'Sprint ({race.get("sprintRaceLaps")} laps)'),
             ("qualifying", "Qualifying")]
    for key, label in pairs:
        if race.get(key + "Date"):
            t = local(race[key + "Date"], race[key + "Time"], off)
            sched.append((t, label))
    sched.append((start, f'Grand Prix ({race["laps"]} laps)'))
    sched.sort()
    schedule = [{"day": t.strftime("%a %-d %b"), "session": s, "time": t.strftime("%H:%M")} for t, s in sched]

    # ---- grid ----
    quali = load(f"{rdir}/qualifying-results.yml") or []
    qpos = {q["driverId"]: q["position"] for q in quali}
    pole = next(q for q in quali if q["position"] == 1)
    pole_time = pole.get("q3") or pole.get("time")
    grid = []
    notes = []
    grid_fix = edi.get("briefing", {}).pop("grid_note_fix", {})
    for g in load(f"{rdir}/starting-grid-positions.yml"):
        name = driver_name(f1db, g["driverId"])
        row = {"pos": g["position"], "driver": name, "team": TEAM[g["constructorId"]]}
        q = qpos.get(g["driverId"])
        why = " after disqualification from qualifying" if q == "DSQ" else ""
        if g["position"] == "PL":
            row["pos"] = "PL"
            row["note"] = "pit lane"
            notes.append(f"{name} starts from the pit lane{why}")
        elif why:
            row["note"] = "DSQ in qualifying"
            notes.append(f"{name} starts {nth(g['position'])}{why}")
        elif q is None:
            row["note"] = "no quali time"
            notes.append(f"{name} set no qualifying time")
        elif isinstance(q, int) and g["position"] > q and not g.get("gridPenalty"):
            row["note"] = f"qualified P{q}"
            notes.append(f"{name} qualified {nth(q)} and starts {nth(g['position'])}")
        elif g.get("gridPenalty"):
            gp_ = g["gridPenalty"]
            txt = f"{gp_}-place grid penalty" if isinstance(gp_, int) else str(gp_)
            row["note"] = f"{gp_}-place penalty" if isinstance(gp_, int) else txt.lower()
            notes.append(f"{name}: {txt}")
        # editorial.json can replace a grid tag where f1db's figure is disputed
        if g["driverId"] in grid_fix:
            row["note"] = grid_fix[g["driverId"]]
        grid.append(row)
    pen = "Formula 1's official starting grid. " + ("; ".join(notes) + ". " if notes else "No grid penalties. ")
    pen += f'Pole: {driver_name(f1db, pole["driverId"]).split()[-1]}, {pole_time}.'

    # ---- standings entering the race ----
    st = {"season": season, "after_round": rnd - 1, "rounds_total": rounds_total, "drivers": [], "constructors": []}
    if rnd > 1:
        prev = sorted(glob.glob(f"{data}/seasons/{season}/races/*/race.yml"))
        pdir = os.path.dirname(next(p for p in prev if load(p)["round"] == rnd - 1))
        pr = load(f"{pdir}/race.yml")
        st["race"] = load(f"{data}/grands-prix/{pr['grandPrixId']}.yml")["fullName"]
        # each driver's team: their latest entry up to the previous round
        team = {}
        for p in prev:
            r = load(p)
            if r["round"] >= rnd:
                continue
            for x in load(os.path.join(os.path.dirname(p), "race-results.yml")) or []:
                team[x["driverId"]] = TEAM[x["constructorId"]]
        for d in load(f"{pdir}/driver-standings.yml"):
            st["drivers"].append({"name": driver_name(f1db, d["driverId"]), "team": team.get(d["driverId"], ""),
                                  "points": int(d["points"]) if float(d["points"]).is_integer() else d["points"]})
        for c in load(f"{pdir}/constructor-standings.yml"):
            st["constructors"].append({"name": TEAM[c["constructorId"]],
                                       "points": int(c["points"]) if float(c["points"]).is_integer() else c["points"]})
    # a Sprint weekend: Saturday's Sprint points are in before the race
    sprint = load(f"{rdir}/sprint-race-results.yml")
    if sprint:
        dpts, cpts = {}, {}
        for x in sprint:
            if x.get("points"):
                dpts[driver_name(f1db, x["driverId"])] = x["points"]
                cpts[TEAM[x["constructorId"]]] = cpts.get(TEAM[x["constructorId"]], 0) + x["points"]
                if driver_name(f1db, x["driverId"]) not in [d["name"] for d in st["drivers"]]:
                    st["drivers"].append({"name": driver_name(f1db, x["driverId"]), "team": TEAM[x["constructorId"]], "points": 0})
        for d in st["drivers"]:
            d["points"] += dpts.get(d["name"], 0)
        for c in st["constructors"]:
            c["points"] += cpts.get(c["name"], 0)
        # stable sort keeps the earlier countback order on equal points
        st["drivers"].sort(key=lambda d: -d["points"])
        st["constructors"].sort(key=lambda c: -c["points"])
        st["includes_sprint"] = True
    st["note"] = ("Season opener: no points yet." if rnd == 1 else
                  f"Standings after Round {rnd - 1} ({st['race']}){', plus this weekend' + chr(39) + 's Sprint' if sprint else ''}, from f1db. A snapshot for this edition: it never changes.")

    auto = {
        **ed,
        "circuit": {"facts": facts, "lap_m": round(race["courseLength"] * 1000)},
        "strategy": {
            "pit_loss_rows": [
                {"condition": "Green flag", "pit_lane": lane, "pit_lane_kind": lane_kind, "net_loss": "see note", "saving": "—", "net_kind": "estimate", "net_source": "f1db"},
                {"condition": "Virtual Safety Car", "pit_lane": lane, "pit_lane_kind": lane_kind, "net_loss": "less than green", "saving": "roughly 17–40%", "net_kind": "estimate", "net_source": "vsc"},
                {"condition": "Safety Car", "pit_lane": lane, "pit_lane_kind": lane_kind, "net_loss": "less again", "saving": "roughly 35–60%", "net_kind": "estimate", "net_source": "vsc"},
            ],
            "pit_lane_medians": med_txt,
            "history": history,
        },
        "briefing": {"grid": grid, "penalties": pen, "schedule": schedule, "schedule_kind": "verified"},
    }
    out = merge(merge(auto, json.loads(json.dumps(COMMON))), edi)
    for m in out["circuit"].get("map_markers", []):
        if "at_m" in m:
            m["at"] = round(m.pop("at_m") / out["circuit"]["lap_m"] * 100, 1)
        m.setdefault("dx", 0)
        m.setdefault("dy", 14)
    # notes that quote the measured pit-lane medians
    out["strategy"]["pit_loss_notes"] = [n.replace("{medians}", med_txt) for n in out["strategy"]["pit_loss_notes"]]
    out.pop("utc_offset", None)
    json.dump(out, open(os.path.join(folder, "edition.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    json.dump(st, open(os.path.join(folder, "standings.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    print(f"{slug}: {ed['race_date']} {ed['race_time']} | lane {med_txt} | history {[(h['year'], h['detail']) for h in history]}")
    print(f"  record {rec} | pole {pole_time} | {pen}")
    print("  leaders", [(d["name"], d["team"], d["points"]) for d in st["drivers"][:5]])
    print("  schedule", [(s["day"], s["session"], s["time"]) for s in schedule])


if __name__ == "__main__":
    if len(sys.argv) != 5:
        sys.exit(__doc__)
    main(sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4])
