#!/usr/bin/env python3
"""Write season-<year>.html, the season hub: countdown, what's new, calendar with
session times, and the grid.

  python3 tools/build_season_hub.py 2027

Reads:
  data/season-<year>.json        official schedule (tools/fetch_season.py)
  data/grid-<year>.json          confirmed line-ups, with source
  data/season-<year>-notes.json  calendar changes, checked against f1db, with source
  data/circuit-guides.json + data/circuit3d/*.json   outlines and 3D guide links

Nothing on the page is written here by hand: facts come from those files, and the
page names its sources.
"""
import datetime as dt, html, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
esc = lambda s: html.escape(str(s), quote=True)
MON = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()


def load(name):
    return json.load(open(os.path.join(ROOT, "data", name), encoding="utf-8"))


def when(iso):
    return dt.datetime.fromisoformat(iso)


def date_range(a, b):
    a, b = dt.date.fromisoformat(a), dt.date.fromisoformat(b)
    if a.month == b.month:
        return f"{a.day}–{b.day} {MON[a.month - 1]}"
    return f"{a.day} {MON[a.month - 1]} – {b.day} {MON[b.month - 1]}"


def track_time(iso):
    t = when(iso)
    off = t.utcoffset()
    h = int(off.total_seconds() // 3600); m = int(abs(off.total_seconds()) % 3600 // 60)
    return f"{t.strftime('%a')} {t.day} {MON[t.month - 1]} · {t.strftime('%H:%M')}", f"UTC{'+' if h >= 0 else '−'}{abs(h)}{':%02d' % m if m else ''}"


def thumb(points, step=4):
    pts = points[::step]
    xs = [p[0] for p in pts]; ys = [-p[1] for p in pts]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys); pad = 80
    d = "M" + " L".join(f"{x:.0f} {y:.0f}" for x, y in zip(xs, ys)) + " Z"
    return (f'<svg class="sh-trace" viewBox="{x0 - pad:.0f} {y0 - pad:.0f} {x1 - x0 + 2 * pad:.0f} {y1 - y0 + 2 * pad:.0f}" '
            f'aria-hidden="true" focusable="false"><path d="{d}"/></svg>')


def main():
    year = sys.argv[1] if len(sys.argv) > 1 else "2027"
    season = load(f"season-{year}.json")
    grid = load(f"grid-{year}.json")
    notes = load(f"season-{year}-notes.json")
    guides = load("circuit-guides.json")["circuits"]
    by_event = {}
    for cid, cfg in guides.items():
        p = os.path.join(ROOT, "data", "circuit3d", f"{cid}.json")
        if cfg.get("f1_event") and cfg.get("slug") and os.path.exists(p):
            by_event[cfg["f1_event"]] = (cfg, json.load(open(p, encoding="utf-8")))

    onboard_slugs = []
    events = season["events"]
    races = [e for e in events if not e["test"]]
    sprints = sum(e["sprint"] for e in races)
    n_drivers = sum(len(t["drivers"]) for t in grid["teams"])
    first, last = races[0], races[-1]
    test = next((e for e in events if e["test"]), None)
    oz = next((e for e in races if e["slug"] == "australia"), None)
    note_by_slug = {n["slug"]: n for n in notes["events"]}

    # ---- calendar rows ----
    rows = []
    for e in events:
        g = by_event.get(e["slug"])
        badges = []
        if e["test"]:
            badges.append('<span class="sh-badge">Testing</span>')
        if e["sprint"]:
            badges.append('<span class="sh-badge sh-badge--sprint">Sprint</span>')
        n = note_by_slug.get(e["slug"])
        if n:
            badges.append(f'<span class="sh-badge sh-badge--new">{esc(n["badge"])}</span>')
        sess = []
        for s in e["sessions"]:
            tt, z = track_time(s["start"])
            sess.append(f'<li><span class="sh-s-name">{esc(s["name"])}</span>'
                        f'<time class="sh-s-time" datetime="{esc(s["start"])}" data-end="{esc(s["end"])}">{tt} <small>{z}</small></time></li>')
        meta = " · ".join(x for x in [e["circuit_official"], e["location"] if e["location"] and e["location"] not in (e["circuit_official"] or "") else None,
                                      f'{e["length_km"]:.3f} km' if e["length_km"] else None] if x)
        lap = bool(g) and not e["test"] and os.path.exists(os.path.join(ROOT, "data", "onboard", f'{g[1]["id"]}.json'))
        if lap:
            onboard_slugs.append(g[0]["slug"])
        if lap:
            badges.append('<span class="sh-badge sh-badge--onboard"><span aria-hidden="true">&#9654;</span> Onboard lap</span>')
        href = f'circuit-guide-{g[0]["slug"]}.html' if g else ""
        guide = ("" if not g or e["test"] else
                 f'<a class="sh-guide" href="{href}">3D guide + JP\'s onboard lap<span aria-hidden="true"> →</span></a>'
                 f'<a class="sh-guide sh-guide--lap" href="{href}#onboard">Ride JP\'s lap<span aria-hidden="true"> →</span></a>'
                 if lap else f'<a class="sh-guide" href="{href}">3D guide<span aria-hidden="true"> →</span></a>')
        rnd = "T" if e["test"] else f'{e["round"]:02d}'
        rows.append(f'''      <li class="sh-ev{' sh-ev--test' if e['test'] else ''}" data-start="{esc(e['sessions'][0]['start'] if e['sessions'] else '')}" data-end="{esc(e['sessions'][-1]['end'] if e['sessions'] else '')}" id="ev-{esc(e['slug'])}">
        <div class="sh-ev-round meta-mono" aria-hidden="true">{rnd}</div>
        <div class="sh-ev-thumb">{thumb(g[1]['points']) if g else ''}</div>
        <div class="sh-ev-main">
          <div class="sh-ev-date meta-mono">{date_range(e['start_date'], e['end_date'])}<span class="sh-ev-now" hidden></span></div>
          <h3 class="sh-ev-name">{'' if e['test'] else f'<span class="visually-hidden">Round {e["round"]}: </span>'}{esc(e['name'])}</h3>
          <div class="sh-ev-meta">{esc(meta)}</div>
          <div class="sh-ev-badges">{''.join(badges)}</div>
        </div>
        <div class="sh-ev-side">
          {guide}
          <details class="sh-sessions"><summary>Session times</summary><ul>{''.join(sess)}</ul></details>
        </div>
      </li>''')

    # ---- what's new ----
    rules_link = (f'\n      <a class="sh-predict" href="rules-{year}.html"><b>The {year} rules</b><span>More engine, less battery, shorter races: what changes, in graphics →</span></a>'
                  if os.path.exists(os.path.join(ROOT, f"rules-{year}.html")) else "")
    news = "".join(f'<li><b>{esc(n["title"])}</b> {esc(n["text"])}'
                   + (f' <a href="{esc(n["href"])}">{esc(n["link"])}</a>.' if n.get("href") else "") + '</li>' for n in notes["changes"])
    news += "".join(f'<li><b>{esc(c.split(":")[0])}:</b>{esc(":".join(c.split(":")[1:]))}</li>' if ":" in c else f"<li>{esc(c)}</li>"
                    for c in grid.get("changes", []))

    # ---- grid ----
    teams = []
    for t in grid["teams"]:
        ds = "".join(f'<li><a href="drivers/{num}/index.html">{esc(name)}</a></li>' if num else f"<li>{esc(name)}</li>"
                     for name, num in t["drivers"])
        teams.append(f'<li class="sh-team"><h3>{esc(t["team"])}</h3><ul>{ds}</ul>'
                     f'<p class="sh-tp meta-mono">Team principal: {esc(t["principal"])}</p></li>')

    sched = json.dumps([{"event": e["name"], "sessions": [{"name": s["name"], "start": s["start"], "end": s["end"]} for s in e["sessions"]]}
                        for e in events if e["sessions"]], ensure_ascii=False)
    opener_sessions = json.dumps([{"name": s["name"], "start": s["start"],
                                   "mins": int((when(s["end"]) - when(s["start"])).total_seconds() // 60)} for s in first["sessions"]])
    oz_line = (f' Melbourne is round {oz["round"]}, {date_range(oz["start_date"], oz["end_date"])}.' if oz and oz["round"] != 1 else "")
    test_line = (f' Pre-season testing runs at the {esc(test["circuit_official"])}, {date_range(test["start_date"], test["end_date"])}.' if test else "")

    tpl = open(os.path.join(ROOT, "circuit-guides.html"), encoding="utf-8").read()
    head = tpl[:tpl.index("<main")]
    foot = tpl[tpl.index("</main>"):]
    title = f"The {year} Season — JP Motorsport Journal"
    desc = (f"The {year} Formula 1 season: all {len(races)} rounds with session times in your time zone, "
            f"{sprints} Sprint weekends, and the confirmed {n_drivers}-driver grid.")
    head = (head.replace("3D Circuit Guides — JP Motorsport Journal", title)
                .replace("Formula 1 circuits in 3D: spin each real track, fly to every corner and ride the lap.", desc)
                .replace('<link rel="stylesheet" href="circuit-guide.css">', '<link rel="stylesheet" href="season.css">')
                .replace('<meta name="robots" content="noindex">\n', "")
                .replace(f'<li><a href="season-{year}.html">', f'<li><a href="season-{year}.html" class="active" aria-current="page">'))
    foot = foot.replace('<script type="module" src="js/circuit-guide-3d.js"></script>\n', "")
    foot = foot.replace('<script src="script.js"></script>', '<script src="js/season-hub.js"></script>\n<script src="script.js"></script>')
    globe_file = os.path.join(ROOT, "data", f"season-{year}-globe.json")
    globe = ""
    if os.path.exists(globe_file):
        foot = foot.replace('<script src="js/season-hub.js"></script>', '<script src="js/season-hub.js"></script>\n<script type="module" src="js/season-globe.js"></script>\n<script src="js/season-line.js" defer></script>')
        # the race countries, counting the three US rounds (and Abu Dhabi's UAE) once each
        nation = {"Miami": "United States", "Las Vegas": "United States", "Abu Dhabi": "United Arab Emirates"}
        n_countries = len({nation.get(e["country"], e["country"]) for e in races})
        chips = "".join(f'<button type="button" data-i="{i}" aria-pressed="false"><b>{e["round"]:02d}</b>{esc(e["location"] if e["location"] != e["country"] else e["circuit"])}</button>' for i, e in enumerate(races))
        globe = f'''
  <section class="sg" data-season-globe data-src="data/season-{year}-globe.json" data-onboard="{",".join(onboard_slugs)}" aria-labelledby="sg-h">
    <canvas class="sg-canvas" aria-label="Globe of the {year} season: every circuit joined in race order. Drag to turn it."></canvas>
    <div class="sg-tag" data-sg-tag aria-hidden="true"></div>
    <div class="sg-intro">
      <div class="sg-kick">The season on one planet</div>
      <h2 id="sg-h">{len(races)} races.<br>One planet.</h2>
      <p>Follow the {year} calendar round by round, from {esc(first["location"])} to {esc(last["location"])}. Press Fly the season, or pick a round.</p>
      <div class="sg-stats"><div><b>{len(races)}</b>Rounds</div><div><b>{n_countries}</b>Countries</div><div><b data-sg-km>…</b>Travel, roughly</div></div>
      <button type="button" class="sg-fly" data-sg-fly>Fly the season</button>
    </div>
    <div class="sg-card sg-card--hide" data-sg-card aria-live="polite">
      <div class="sg-r" data-sg-r></div><h3 data-sg-gp></h3><div class="sg-c" data-sg-c></div>
      <svg viewBox="-110 -110 220 220" aria-hidden="true"><path data-sg-path/></svg>
      <div class="sg-facts" data-sg-facts></div><div class="sg-when" data-sg-when></div>
      <a class="sg-guide" data-sg-guide hidden></a>
    </div>
    <div class="sg-list" data-sg-list role="group" aria-label="Rounds">{chips}</div>
  </section>

  <section class="sl wrap" data-season-line data-src="data/season-{year}-globe.json" data-onboard="{",".join(onboard_slugs)}" aria-labelledby="sl-h" tabindex="-1">
    <div class="sl-info">
      <h2 id="sl-h" class="sh-kicker">The season in one line</h2>
      <div data-sl-swap>
        <div class="sl-r" data-sl-r aria-hidden="true">01</div>
        <h3 class="sl-gp" data-sl-gp>{esc(first["name"])}</h3>
        <div class="sl-c" data-sl-c></div>
        <div class="sl-facts" data-sl-facts></div>
        <div class="sl-when meta-mono" data-sl-when></div>
        <a class="sl-guide" data-sl-guide hidden></a>
      </div>
    </div>
    <div class="sl-art">
      <svg viewBox="-115 -115 230 230" aria-hidden="true" focusable="false">
        <defs><linearGradient id="sl-gr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c9a14f"/><stop offset=".5" stop-color="#8a6420"/><stop offset="1" stop-color="#191A1C"/></linearGradient></defs>
        <path class="sl-glow" data-sl-glow/><path class="sl-line" data-sl-line/><path class="sl-tail" data-sl-tail/><circle class="sl-comet" data-sl-comet r="2.4" cx="-999"/>
      </svg>
    </div>
    <div class="sl-rail" data-sl-rail role="group" aria-label="Pick a round (or use the arrow keys)"></div>
  </section>
'''
    gen = dt.date.fromisoformat(season["fetched"])
    body = f'''<main id="main" tabindex="-1">
  <div class="countdown-strip">
    <div class="wrap">
      <div class="countdown-label" data-countdown-label>Season opener: <strong>{esc(first["sessions"][0]["name"])}</strong> · {esc(first["name"])}</div>
      <div class="countdown-clock" data-countdown="{esc(first["sessions"][0]["start"])}"
           data-event="{esc(first["name"])}"
           data-after="Season complete · {esc(last["name"])}"
           data-sessions='{esc(opener_sessions)}'>
        <div class="countdown-unit"><span class="num" data-d>00</span><span class="unit-label">Days</span></div>
        <div class="countdown-unit"><span class="num" data-h>00</span><span class="unit-label">Hrs</span></div>
        <div class="countdown-unit"><span class="num" data-m>00</span><span class="unit-label">Min</span></div>
        <div class="countdown-unit"><span class="num" data-s>00</span><span class="unit-label">Sec</span></div>
      </div>
    </div>
  </div>

  <section class="sh-hero wrap" aria-labelledby="sh-h">
    <div class="sh-hero-main">
      <div class="hero-eyebrow">Season two · {year}</div>
      <div class="sh-year" aria-hidden="true">{year}</div>
      <h1 id="sh-h">The {year} season</h1>
      <p class="lede">The {esc(first["name"])} opens the year, {date_range(first["start_date"], first["end_date"])}, and the {esc(last["name"])} closes it, {date_range(last["start_date"], last["end_date"])}.{oz_line}{test_line}</p>
      <div class="sh-stats">
        <div><b>{len(races)}</b><span>Grands Prix</span></div>
        <div><b>{sprints}</b><span>Sprint weekends</span></div>
        <div><b>{len(grid["teams"])}</b><span>Teams</span></div>
        <div><b>{n_drivers}</b><span>Drivers</span></div>
      </div>
      <a class="sh-predict" href="predict-{year}.html"><b>Predict {year}</b><span>Pick the Drivers' and Constructors' champions before Bahrain →</span></a>{rules_link}
    </div>
    <aside class="sh-new" aria-labelledby="sh-new-h">
      <h2 id="sh-new-h" class="sh-kicker">What's new for {year}</h2>
      <ul>{news}</ul>
    </aside>
  </section>
{globe}
  <section class="wrap sh-cal" aria-labelledby="sh-cal-h">
    <div class="sh-head">
      <h2 id="sh-cal-h">Calendar</h2>
      <div class="sh-tz" role="group" aria-label="Show session times in">
        <button type="button" data-tz="local" aria-pressed="true">Your time</button>
        <button type="button" data-tz="track" aria-pressed="false">Track time</button>
      </div>
    </div>
    <p class="sh-tz-note meta-mono" data-tz-note>Times shown at the track. Your browser can switch them to your own time zone.</p>
    <ol class="sh-list">
{chr(10).join(rows)}
    </ol>
  </section>

  <section class="wrap sh-grid-sec" aria-labelledby="sh-grid-h">
    <div class="sh-head"><h2 id="sh-grid-h">The grid</h2></div>
    <ul class="sh-grid">{''.join(teams)}</ul>
  </section>

  <section class="wrap sh-sources">
    <p class="meta-mono">Schedule from <a href="{esc(season["source"])}">formula1.com</a>, checked {gen.day} {MON[gen.month - 1]} {gen.year}: F1 can still move session times. Line-ups from <a href="{esc(grid["source"])}">Formula 1's confirmed {year} line-ups</a> ({esc(grid["source_date"])}){f'; team principals from <a href="{esc(grid["principals_source"])}">formula1.com team pages</a> ({esc(grid["principals_checked"])})' if grid.get("principals_checked") else ""}. Calendar history from <a href="https://github.com/f1db/f1db">f1db</a> (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>).</p>
  </section>
  <script type="application/json" id="sh-schedule">{sched.replace("</", "<\\/")}</script>
'''
    out = os.path.join(ROOT, f"season-{year}.html")
    open(out, "w", encoding="utf-8").write(head + body + foot)
    print(f"wrote season-{year}.html: {len(races)} rounds, {sprints} sprints, {len(by_event)} with 3D guides, {n_drivers} drivers")


if __name__ == "__main__":
    main()
