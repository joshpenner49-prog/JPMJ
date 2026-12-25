#!/usr/bin/env python3
"""Fetch a season's official schedule from formula1.com into data/season-<year>.json.

Usage: python3 tools/fetch_season.py 2027 [--cache DIR]

Reads the season page (round order, dates) and each event page (session times
with their UTC offset, circuit, Sprint or not). Re-run whenever F1 updates a
time: the file records when it was fetched. Nothing here is guessed; a field
F1 does not publish yet is left null.
"""
import json, os, re, sys, urllib.request, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = "https://www.formula1.com"


def get(url, cache):
    name = os.path.join(cache, re.sub(r"[^a-z0-9]+", "-", url.lower()) + ".html") if cache else None
    if name and os.path.exists(name):
        return open(name, encoding="utf-8", errors="ignore").read()
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    html = urllib.request.urlopen(req, timeout=40).read().decode("utf-8", "ignore")
    if name:
        open(name, "w", encoding="utf-8").write(html)
    return html


def field(s, key):
    m = re.search(r'"%s":("((?:[^"\\]|\\.)*)"|null|-?[0-9.]+)' % key, s)
    if not m:
        return None
    return m.group(2) if m.group(2) is not None else (None if m.group(1) == "null" else m.group(1))


def main():
    args = [a for a in sys.argv[1:]]
    year = args[0]
    cache = args[args.index("--cache") + 1] if "--cache" in args else None
    if cache:
        os.makedirs(cache, exist_ok=True)
    season_url = f"{BASE}/en/racing/{year}"
    season = get(season_url, cache)
    slugs = list(dict.fromkeys(re.findall(r'href="/en/racing/%s/([a-z0-9-]+)"' % year, season)))
    events = []
    for slug in slugs:
        url = f"{BASE}/en/racing/{year}/{slug}"
        s = get(url, cache).replace('\\"', '"')
        # the event's own block starts at its official name
        i = s.find('"meetingOfficialName"')
        blk = s[max(0, i - 6000): i + 4000] if i >= 0 else s
        sessions = []
        for m in re.finditer(r'\{"session":"(\w+)","shortName":"([^"]*)","description":"([^"]*)","startTime":"([^"]+)","endTime":"([^"]+)","gmtOffset":"([^"]+)"', s):
            key, short, desc, start, end, off = m.groups()
            if not start.startswith(year) and not start.startswith(str(int(year) - 1)):
                continue
            item = {"key": key, "name": desc, "start": start + off, "end": end + off}
            if item not in sessions:
                sessions.append(item)
        sessions.sort(key=lambda x: x["start"])
        is_test = slug.startswith("pre-season")
        ev = {
            "slug": slug,
            "round": None if is_test else int(field(blk, "meetingNumber") or 0) or None,
            "name": field(blk, "meetingName"),
            "official_name": (field(blk, "meetingOfficialName") or "").replace("  ", " ") or None,
            "country": field(blk, "meetingCountryName"),
            "location": field(blk, "meetingLocation"),
            "circuit": field(blk, "circuitShortName"),
            "circuit_official": field(blk, "circuitOfficialName"),
            "circuit_type": field(blk, "circuitType"),
            "length_km": float(field(blk, "trackLength")) if field(blk, "trackLength") else None,
            "laps": int(field(blk, "scheduledLapCount")) if field(blk, "scheduledLapCount") else None,
            "timezone": field(blk, "meetingTimezone"),
            "start_date": (field(blk, "meetingStartDate") or "")[:10] or None,
            "end_date": (field(blk, "meetingEndDate") or "")[:10] or None,
            "test": is_test,
            "sprint": any(x["key"] == "s" for x in sessions),
            "sessions": sessions,
            "source": url,
        }
        events.append(ev)
        print(f"{ev['round'] or 'T':>2} {ev['name']:<28} {ev['circuit'] or '':<26} {ev['start_date']}  {len(sessions)} sessions{'  sprint' if ev['sprint'] else ''}")
    races = [e for e in events if not e["test"]]
    if [e["round"] for e in races] != list(range(1, len(races) + 1)):
        sys.exit("round numbers are not 1..N in order: not writing")
    out = {
        "_about": "Official schedule from formula1.com, fetched by tools/fetch_season.py. Times carry their UTC offset. Re-fetch before each race week: F1 can move sessions.",
        "season": int(year),
        "fetched": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d"),
        "source": season_url,
        "events": events,
    }
    path = os.path.join(ROOT, "data", f"season-{year}.json")
    json.dump(out, open(path, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    print("wrote", path, len(races), "rounds")


if __name__ == "__main__":
    main()
