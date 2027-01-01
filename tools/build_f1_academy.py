#!/usr/bin/env python3
"""
Builds the F1 Academy section from data/f1-academy-2027.json.

  python3 tools/build_f1_academy.py               # build with today's date
  python3 tools/build_f1_academy.py --today 2027-05-17   # build as if it were that day
  python3 tools/build_f1_academy.py --placeholders       # list Josh's open placeholders

Pages:
  f1-academy.html           hub: the Vacancy ring, next round, how a weekend works,
                            calendar, standings, rookie watch, latest stories
  f1-academy-drivers.html   driver files, the F1 team map, team-mate battles
  f1-academy-preview.html   season preview (Josh writes it)
  f1-academy/<n>-<place>.html   one page per round, written only from the Monday
                            of that round's race week. Until then the hub points
                            at the next round instead.

Everything shown comes from the data file. After a round, add its result to
"results" and rerun this; never edit the HTML. Josh writes the opinions:
anything in [JOSH: ...] is a placeholder for his words.
"""
import datetime as dt
import html
import json
import math
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data", "f1-academy-2027.json")
MONTHS = ["January", "February", "March", "April", "May", "June", "July",
          "August", "September", "October", "November", "December"]
RACE_NAMES = {"OR": "Opening Race", "RG": "Reverse Grid Race", "FR": "Feature Race"}
PAGES = ["f1-academy.html", "f1-academy-drivers.html", "f1-academy-preview.html"]


def esc(s):
    return html.escape(str(s), quote=True)


def load():
    with open(DATA, encoding="utf-8") as f:
        return json.load(f)


def day(iso):
    return dt.date.fromisoformat(iso)


def nice_date(iso):
    d = day(iso)
    return f"{d.day} {MONTHS[d.month - 1]} {d.year}"


def date_range(a, b):
    a, b = day(a), day(b)
    if a.month == b.month:
        return f"{a.day}–{b.day} {MONTHS[a.month - 1]}"
    return f"{a.day} {MONTHS[a.month - 1]} – {b.day} {MONTHS[b.month - 1]}"


def ordinal(n):
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def initials(name):
    return "".join(p[0] for p in name.split() if p[:1].isalpha())[:2].upper()


def plate_mark(d):
    return d["number_2027"] if d.get("number_2027") else initials(d["name"])


def slug(s):
    s = s.lower().replace("ä", "a").replace("ö", "o").replace("ü", "u").replace("é", "e")
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def surname(name):
    return name.split()[-1]


def reported_tag(d):
    return "" if d.get("confirmed") else ' <span class="fa-tag" title="Reported, not yet confirmed by F1 Academy">Reported</span>'


def partner_tag(d):
    if d.get("partner") and d.get("confirmed") and not d.get("partner_confirmed"):
        return ' <span class="fa-tag" title="Her 2026 partner; not restated for 2027">2026 partner</span>'
    return ""


def link_of(d):
    return d.get("partner") or d.get("supporter")


def race_week_start(rnd):
    """Monday of the week the round starts in."""
    s = day(rnd["start"])
    return s - dt.timedelta(days=s.weekday())


def round_file(rnd):
    return f"f1-academy/{rnd['round']}-{slug(rnd['place'])}.html"


def round_is_open(rnd, today):
    return today >= race_week_start(rnd)


# ------------------------------------------------------------------ results and points
def result_of(data, rnd_no):
    for r in data.get("results", []):
        if r["round"] == rnd_no:
            return r
    return None


def race_points(data, race):
    """Points per driver name for one race, using the official table."""
    pts = data["points"]
    table = {"RG": pts["reverse_grid"], "FR": pts["feature"], "OR": pts["opening"]}[race["code"]]
    out = {}
    for i, name in enumerate(race.get("order", [])):
        p = table[i] if i < len(table) else 0
        if race.get("fastest_lap") == name and i < len(table):
            p += pts["fastest_lap"]
        out[name] = out.get(name, 0) + p
    if race["code"] == "FR" and race.get("pole"):
        out[race["pole"]] = out.get(race["pole"], 0) + pts["pole"]
    return out


def standings(data):
    tot, wins, best = {}, {}, {}
    for r in data.get("results", []):
        for race in r["races"]:
            for name, p in race_points(data, race).items():
                tot[name] = tot.get(name, 0) + p
            if race.get("order"):
                w = race["order"][0]
                wins[w] = wins.get(w, 0) + 1
            for i, name in enumerate(race.get("order", [])):
                best[name] = min(best.get(name, 99), i + 1)
    rows = sorted(tot, key=lambda n: (-tot[n], -wins.get(n, 0), best.get(n, 99), n))
    return [(n, tot[n], wins.get(n, 0)) for n in rows]


def feature_winner(data, rnd_no):
    r = result_of(data, rnd_no)
    if not r:
        return None
    for race in r["races"]:
        if race["code"] == "FR" and race.get("order"):
            return race["order"][0]
    return None


def next_round(data, today):
    for rnd in data["calendar"]:
        if day(rnd["end"]) >= today:
            return rnd
    return None


# ------------------------------------------------------------------ shared bits
def track_svg(circuit, cls="fa-trace", step=4):
    p = os.path.join(ROOT, "data", "circuit3d", f"{circuit}.json")
    pts = json.load(open(p, encoding="utf-8"))["points"][::step]
    xs = [q[0] for q in pts]; ys = [-q[1] for q in pts]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys); pad = 90
    d = "M" + " L".join(f"{x:.0f} {y:.0f}" for x, y in zip(xs, ys)) + " Z"
    return (f'<svg class="{cls}" viewBox="{x0 - pad:.0f} {y0 - pad:.0f} {x1 - x0 + 2 * pad:.0f} {y1 - y0 + 2 * pad:.0f}" '
            f'aria-hidden="true" focusable="false"><path d="{d}"/></svg>')


def shell_parts(title, desc, canonical, prefix=""):
    shell = open(os.path.join(ROOT, "season-2027.html"), encoding="utf-8").read()
    head_end = shell.index("<title>")
    header = shell[shell.index("<body>"):shell.index('<main id="main"')]
    header = header.replace(' class="active" aria-current="page"', "")
    header = header.replace('<a href="f1-academy.html">F1 Academy</a>', '<a href="f1-academy.html" class="active" aria-current="page">F1 Academy</a>')
    footer = shell[shell.index("<footer"):shell.index("</footer>") + len("</footer>")]
    if prefix:
        # pages one folder down: make the shell's relative links climb out
        fix = lambda s: re.sub(r'(href|src)="(?!https?:|mailto:|#|/|data:)([^"]+)"', lambda m: f'{m.group(1)}="{prefix}{m.group(2)}"', s)
        header, footer = fix(header), fix(footer)
        head0 = fix(shell[:head_end])
    else:
        head0 = shell[:head_end]
    img = "https://jpmotorsportjournal.com/img/og/f1-academy.png"
    head = head0 + f'''<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:image" content="{img}">
<meta property="og:site_name" content="JP Motorsport Journal">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{esc(title)}">
<meta name="twitter:description" content="{esc(desc)}">
<meta name="twitter:image" content="{img}">
<link rel="canonical" href="https://jpmotorsportjournal.com/{canonical}">

<link rel="icon" href="{prefix}img/insignia.svg" type="image/svg+xml">
<link rel="manifest" href="{prefix}manifest.webmanifest">
<meta name="theme-color" content="#191A1C">
<link rel="apple-touch-icon" href="{prefix}img/icons/apple-touch-icon.png">
<link rel="preload" href="{prefix}fonts/dm-serif-display-400-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="{prefix}fonts/manrope-400-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="{prefix}fonts.css">
<link rel="stylesheet" href="{prefix}styles.css">
<link rel="stylesheet" href="{prefix}f1-academy.css">
</head>
'''
    return head, header, footer


def write_page(path, title, desc, body, updated, prefix="", scripts=()):
    head, header, footer = shell_parts(title, desc, path, prefix)
    preview_link = (f'''    <a href="{prefix}f1-academy-preview.html"{' aria-current="page"' if path == "f1-academy-preview.html" else ''}>Season preview</a>
''' if PREVIEW_ON else "")
    sub = f'''  <nav class="wrap fa-subnav" aria-label="F1 Academy">
    <a href="{prefix}f1-academy.html"{' aria-current="page"' if path == "f1-academy.html" else ''}>Hub</a>
    <a href="{prefix}f1-academy-drivers.html"{' aria-current="page"' if path == "f1-academy-drivers.html" else ''}>Drivers</a>
{preview_link}  </nav>
'''
    extra = "".join(f'<script src="{prefix}{s}" defer></script>\n' for s in scripts)
    page = f'''{head}{header}<main id="main" tabindex="-1" class="fa">
{sub}{body}
  <p class="wrap fa-small fa-disclaimer">JP Motorsport Journal is an independent fan publication. It is not affiliated with, or endorsed by, F1 Academy, Formula 1 or any team. Last updated {esc(nice_date(updated))}.</p>
</main>

{footer}

{extra}<script src="{prefix}script.js"></script>
<script src="{prefix}js/precision-mark.js" defer></script>
<script src="{prefix}analytics.js" defer></script>
</body>
</html>
'''
    full = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, "w", encoding="utf-8") as f:
        f.write(page)
    return path


# "hide_placeholders": true in the data file (set for launch) leaves Josh's unwritten
# parts out of the pages instead of showing a dashed [JOSH: ...] box. The season
# preview is only published once every part of it is written (PREVIEW_KEYS).
HIDE = False
PREVIEW_ON = True
PREVIEW_KEYS = ["standfirst", "open_title", "title_pick", "strongest_team", "rookie", "dark_horse",
                "round_to_watch", "prediction"]


def placeholder(text):
    if HIDE:
        return ""
    return f'<p class="fa-placeholder">[JOSH: {esc(text)}]</p>'


def section_head(kicker, title, hid, intro=None):
    s = f'''    <div class="fa-kicker">{esc(kicker)}</div>
    <h2 id="{hid}">{esc(title)}</h2>
'''
    if intro:
        s += f'    <p class="fa-lede">{intro}</p>\n'
    return s


# ------------------------------------------------------------------ the vacancy ring
def ring_svg(data):
    cal = data["calendar"]; n = len(cal)
    cx = cy = 160; r_out, r_in = 150, 112; gap = 2.2  # degrees between segments
    segs, labels = [], []
    for i, rnd in enumerate(cal):
        a0 = -90 + i * 360 / n + gap / 2
        a1 = -90 + (i + 1) * 360 / n - gap / 2
        def pt(rr, a):
            return cx + rr * math.cos(math.radians(a)), cy + rr * math.sin(math.radians(a))
        p1, p2, p3, p4 = pt(r_out, a0), pt(r_out, a1), pt(r_in, a1), pt(r_in, a0)
        d = (f"M{p1[0]:.1f} {p1[1]:.1f} A{r_out} {r_out} 0 0 1 {p2[0]:.1f} {p2[1]:.1f} "
             f"L{p3[0]:.1f} {p3[1]:.1f} A{r_in} {r_in} 0 0 0 {p4[0]:.1f} {p4[1]:.1f} Z")
        w = feature_winner(data, rnd["round"])
        segs.append(f'<path class="fa-seg{" is-won" if w else ""}" d="{d}"><title>Round {rnd["round"]}, {esc(rnd["place"])}: '
                    f'{esc("Feature Race won by " + w) if w else "not yet run"}</title></path>')
        am = math.radians((a0 + a1) / 2)
        lx, ly = cx + (r_out + 24) * math.cos(am), cy + (r_out + 24) * math.sin(am)
        labels.append(f'<text class="fa-seg-n" x="{lx:.1f}" y="{ly:.1f}">{rnd["round"]}</text>')
    champ = data.get("champion")
    centre = (f'<text class="fa-ring-c" x="{cx}" y="{cy - 4}">{esc(surname(champ))}</text>'
              f'<text class="fa-ring-s" x="{cx}" y="{cy + 26}">2027 champion</text>') if champ else (
              f'<text class="fa-ring-c" x="{cx}" y="{cy - 4}">Vacant</text>'
              f'<text class="fa-ring-s" x="{cx}" y="{cy + 26}">{sum(1 for r in cal if feature_winner(data, r["round"]))} of {n} rounds run</text>')
    return (f'<svg class="fa-ring" viewBox="-30 -30 380 380" role="img" aria-labelledby="ring-t">'
            f'<title id="ring-t">The 2027 title: {"won by " + esc(champ) if champ else "vacant"}. One segment per round, filled once its Feature Race is won.</title>'
            + "".join(segs) + "".join(labels) + centre + "</svg>")


def ring_legend(data):
    rows = []
    for rnd in data["calendar"]:
        w = feature_winner(data, rnd["round"])
        rows.append(f'<li><span class="fa-ln">{rnd["round"]}</span><span>{esc(rnd["place"])}</span>'
                    f'<span class="fa-lw">{esc(w) if w else "—"}</span></li>')
    return '<ol class="fa-ring-key" aria-label="Feature Race winners by round">' + "".join(rows) + "</ol>"


# ------------------------------------------------------------------ hub sections
def next_round_block(data, today):
    rnd = next_round(data, today)
    if not rnd:
        return '''  <section class="wrap fa-next" aria-labelledby="next-h">
    <div class="fa-kicker">Season complete</div>
    <h2 id="next-h">That's 2027</h2>
  </section>
'''
    lt = rnd.get("last_time")
    if lt:
        last = "".join(f'<li><span>{esc(nm)}</span><strong>{esc(w)}</strong></li>' for nm, w in lt["races"])
        last = (f'<div class="fa-last"><h3>Last time here · {lt["season"]}</h3><ul>{last}</ul>'
                f'<p class="fa-small">Winners from <a href="{esc(lt["source"])}" rel="noopener">f1academy.com</a>.</p></div>')
    else:
        last = '<div class="fa-last"><h3>Last time here</h3><p>F1 Academy has not raced here before. A first for the series.</p></div>'
    open_ = round_is_open(rnd, today)
    cta = (f'<a class="fa-cta" href="{round_file(rnd)}">Round {rnd["round"]} race week →</a>' if open_ else
           f'<p class="fa-small">The race-week page for {esc(rnd["place"])} opens on {esc(nice_date(race_week_start(rnd).isoformat()))}.</p>')
    prov = "" if rnd.get("confirmed") else '<p class="fa-small">Dates as announced; not yet on f1academy.com.</p>'
    return f'''  <section class="wrap fa-next" aria-labelledby="next-h">
    <div class="fa-next-map">{track_svg(rnd["circuit"])}</div>
    <div class="fa-next-body">
      <div class="fa-kicker">Next round · Round {rnd["round"]} of {len(data["calendar"])}</div>
      <h2 id="next-h">{esc(rnd["place"])}</h2>
      <p class="fa-next-when">{esc(rnd["country"])} · {esc(date_range(rnd["start"], rnd["end"]))} {day(rnd["start"]).year}</p>
      <p class="fa-count" data-countdown="{rnd["start"]}" data-end="{rnd["end"]}"><span data-days></span></p>
      {prov}
      {last}
      {cta}
    </div>
  </section>
'''


def explainer(data):
    pts, fmt = data["points"], data["format"]
    q = "".join(f'<li><span class="fa-num">{i}</span></li>' for i in range(1, 9))
    rg = "".join(f'<li><span class="fa-num{" is-flipped" if True else ""}">{i}</span></li>' for i in range(8, 0, -1))
    rgp = ", ".join(map(str, pts["reverse_grid"]))
    frp = ", ".join(map(str, pts["feature"]))
    return f'''  <section class="wrap fa-sec" aria-labelledby="how-h">
{section_head("The format", "How a weekend works", "how-h", "Practice, one qualifying session, then two races on one grid turned two ways.")}
    <ol class="fa-steps">
      <li class="fa-step">
        <h3><span class="fa-step-n">1</span> Qualifying</h3>
        <p>One 30-minute session. It sets the grid for both races.</p>
        <ol class="fa-mini" aria-label="Qualifying order 1 to 8">{q}</ol>
      </li>
      <li class="fa-step">
        <h3><span class="fa-step-n">2</span> Reverse Grid Race · Saturday</h3>
        <p>The top {pts["reversed_places"]} from qualifying start in reverse: 8th starts on pole, pole starts 8th. Up to 30 minutes.</p>
        <ol class="fa-mini" aria-label="Starting order: qualifying 8th first, down to qualifying 1st">{rg}</ol>
        <p class="fa-pts">Points for 1st to 8th: {rgp}.</p>
      </li>
      <li class="fa-step">
        <h3><span class="fa-step-n">3</span> Feature Race · Sunday</h3>
        <p>Starts in qualifying order. Up to 30 minutes, and worth the most.</p>
        <ol class="fa-mini" aria-label="Qualifying order 1 to 8">{q}</ol>
        <p class="fa-pts">Points for 1st to 10th: {frp}. Pole is worth {pts["pole"]} more.</p>
      </li>
    </ol>
    <p class="fa-small">Every race also has {pts["fastest_lap"]} point for the fastest lap, if that driver finishes in the points. In 2026, Montreal and Austin added an Opening Race on Saturday, started from each driver's second-fastest qualifying time and scored like the Feature Race. A weekend is worth up to {pts["max_two_race"]} points to one driver, or {pts["max_three_race"]} with an Opening Race. Rules as published for {fmt["season"]} on <a href="{esc(fmt["source"])}" rel="noopener">f1academy.com</a>; the 2027 format has not been published yet.</p>
  </section>
'''


def calendar_block(data, today):
    nr = next_round(data, today)
    items = []
    for rnd in data["calendar"]:
        res = result_of(data, rnd["round"])
        status = ""
        if res:
            w = feature_winner(data, rnd["round"])
            status = f'<span class="fa-status">Feature Race: {esc(w)}</span>' if w else '<span class="fa-status">Run</span>'
        elif nr and rnd["round"] == nr["round"]:
            status = '<span class="fa-status is-next">Next</span>'
        if rnd.get("new"):
            status += '<span class="fa-status is-new">New venue</span>'
        name = esc(rnd["place"])
        if round_is_open(rnd, today):
            name = f'<a href="{round_file(rnd)}">{name}</a>'
        items.append(f'''      <li class="fa-cal-item">
        <span class="fa-cal-n">{rnd["round"]:02d}</span>
        <span class="fa-cal-map">{track_svg(rnd["circuit"])}</span>
        <span class="fa-cal-txt"><span class="fa-cal-place">{name}</span><span class="fa-cal-meta">{esc(rnd["country"])} · {esc(date_range(rnd["start"], rnd["end"]))}</span>{status}</span>
      </li>''')
    prov = "" if all(r.get("confirmed") for r in data["calendar"]) else (
        f'<p class="fa-small">{esc(data["calendar_note"])}</p>')
    return f'''  <section class="wrap fa-sec" aria-labelledby="cal-h">
{section_head("2027 calendar", "Seven rounds", "cal-h")}
    <ol class="fa-cal">
{chr(10).join(items)}
    </ol>
    {prov}
  </section>
'''


def standings_block(data, today):
    rows = standings(data)
    if not rows:
        first = data["calendar"][0]
        body = (f'<p class="fa-empty">The table starts after Round 1, {esc(first["place"])}, '
                f'{esc(date_range(first["start"], first["end"]))}. Until then, this is how 2026 finished:</p>'
                '<table class="fa-table"><caption class="fa-sr">2026 final standings, top five</caption>'
                '<thead><tr><th scope="col">Pos</th><th scope="col">Driver</th><th scope="col" class="num">Points</th><th scope="col">2027</th></tr></thead><tbody>'
                + "".join(f'<tr><td>{r["pos"]}</td><td>{esc(r["name"])}</td><td class="num">{r["points"]}</td>'
                          f'<td>{esc(status_2027(data, r["name"]))}</td></tr>' for r in data["top5_2026"])
                + f'</tbody></table><p class="fa-small">2026 points from <a href="{esc(data["top5_2026_source"])}" rel="noopener">f1academy.com</a>.</p>')
    else:
        body = ('<table class="fa-table"><caption class="fa-sr">2027 standings, drivers on this page</caption>'
                '<thead><tr><th scope="col">Pos</th><th scope="col">Driver</th><th scope="col" class="num">Wins</th><th scope="col" class="num">Points</th></tr></thead><tbody>'
                + "".join(f'<tr><td>{i}</td><td>{esc(n)}</td><td class="num">{w}</td><td class="num">{p}</td></tr>'
                          for i, (n, p, w) in enumerate(rows, 1))
                + '</tbody></table>')
    return f'''  <section class="wrap fa-sec" aria-labelledby="st-h">
{section_head("Season tracker", "Standings", "st-h")}
    {body}
  </section>
'''


def status_2027(data, name):
    if name == "Alisha Palmowski":
        return "Champion; cannot return"
    for d in data["drivers"]:
        if d["name"] == name:
            return "On the 2027 grid" if d.get("confirmed") else "Reported for 2027"
    if name == "Nina Gademan":
        return "Left the series"
    return "Not announced"


def rookie_block(data, today):
    rookies = [d for d in data["drivers"] if d.get("rookie")]
    cards = []
    for d in rookies:
        rows = []
        for r in data.get("results", []):
            rnd = data["calendar"][r["round"] - 1]
            bits = []
            for race in r["races"]:
                o = race.get("order", [])
                bits.append(f'{race["code"]} {("P" + str(o.index(d["name"]) + 1)) if d["name"] in o else "—"}')
            rows.append(f'<li><span>{esc(rnd["place"])}</span><span>{esc(" · ".join(bits))}</span></li>')
        first = data["calendar"][0]
        hist = (f'<ul class="fa-rook-res">{"".join(rows)}</ul>' if rows else
                f'<p class="fa-small">First race: Round 1, {esc(first["place"])}, {esc(nice_date(first["start"]))}.</p>')
        cards.append(f'''      <li class="fa-rook">
        <span class="fa-num">{esc(plate_mark(d))}</span>
        <div><h3>{esc(d["name"])}</h3><p class="fa-meta">{esc(d.get("team") or "Team TBA")} · {esc(link_of(d) or "")}</p>
        {hist}
        {(f'<p>{esc(d["rookie_line"])}</p>' if d.get("rookie_line") else placeholder("one line on what to watch for with " + surname(d["name"])))}</div>
      </li>''')
    return f'''  <section class="wrap fa-sec" aria-labelledby="rk-h">
{section_head("Rookie watch", "First seasons", "rk-h", esc(data["rookie_note"]))}
    <ul class="fa-rooks">
{chr(10).join(cards)}
    </ul>
  </section>
'''


def build_hub(data, today):
    preview_card = ('''    <a class="fa-card" href="f1-academy-preview.html"><span class="fa-kicker">Season preview</span><strong>Who fills the vacancy?</strong></a>
''' if PREVIEW_ON else "")
    if data.get("intro"):
        il = [x for x in data["intro"].split("\n") if x.strip()]
        intro = (f'<p class="fa-intro-h"><strong>{esc(il[0])}</strong></p>' if len(il) > 1 else "") + "".join(f"<p>{esc(x)}</p>" for x in il[1:] or il)
    else:
        intro = placeholder("intro to the 2027 season")
    body = f'''  <section class="wrap fa-hero" aria-labelledby="fa-h">
    <div class="fa-hero-text">
      <div class="fa-kicker">F1 Academy · 2027</div>
      <h1 id="fa-h">The Vacancy</h1>
      <p class="lede">The 2026 champion, Alisha Palmowski, cannot return, and runner-up Nina Gademan has left too. The title has no owner.</p>
      {intro}
    </div>
    <div class="fa-hero-ring">
      {ring_svg(data)}
      {ring_legend(data)}
    </div>
  </section>

{next_round_block(data, today)}
{explainer(data)}
{calendar_block(data, today)}
{standings_block(data, today)}
{rookie_block(data, today)}
  <section class="wrap fa-sec" aria-labelledby="ls-h">
{section_head("From the journal", "Latest Academy stories", "ls-h")}
    <p class="fa-empty">No F1 Academy stories yet. They will appear here.</p>
  </section>

  <section class="wrap fa-sec fa-more">
    <a class="fa-card" href="f1-academy-drivers.html"><span class="fa-kicker">The grid</span><strong>Driver files, the F1 team map and team-mate battles</strong></a>
{preview_card}  </section>
'''
    return write_page("f1-academy.html", "F1 Academy 2027 — The Vacancy · JP Motorsport Journal",
                      "F1 Academy 2027: the champion cannot return and the title is vacant. The next round, the calendar, "
                      "how a weekend works, standings and rookie watch.", body, data["updated"], scripts=["js/f1-academy.js"])


# ------------------------------------------------------------------ drivers page
def record_table(rec):
    rows = []
    for r in rec["rounds"]:
        cells = []
        for code in ("OR", "RG", "FR"):
            if code in r["races"]:
                v = r["races"][code]
                cells.append(f'<td class="num">{"—" if v is None else v}</td>')
            else:
                cells.append('<td class="num fa-na"><span class="fa-sr">no race</span></td>')
        rows.append(f'<tr><th scope="row">{esc(r["round"])}</th>{"".join(cells)}</tr>')
    return ('<table class="fa-table fa-rec"><caption>2026 points by race</caption>'
            '<thead><tr><th scope="col">Round</th><th scope="col" class="num" title="Opening Race">OR</th>'
            '<th scope="col" class="num" title="Reverse Grid Race">RG</th><th scope="col" class="num" title="Feature Race">FR</th></tr></thead>'
            f'<tbody>{"".join(rows)}</tbody></table>')


def driver_file(d):
    rec = d.get("record_2026")
    if rec:
        wc = " as a wild card" if rec.get("wildcard") else ""
        summary = f'2026: {ordinal(rec["pos"])}{wc}, {rec["points"]} points'
        detail = (record_table(rec) + f'<p class="fa-small">"—" means she did not take part. Points from '
                  f'<a href="{esc(rec["source"])}" rel="noopener">f1academy.com</a>, checked {esc(nice_date(rec["checked"]))}.</p>')
    else:
        summary = "2027 is her first F1 Academy season"
        detail = '<p>No F1 Academy races before 2027.</p>'
    rep = "" if d.get("confirmed") else " (reported)"
    pnote = rep or ("" if d.get("partner_confirmed") or not d.get("partner") else " (2026)")
    num = d["number_2027"] if d.get("number_2027") else (
        f'Not announced (#{d["number_2026"]} in 2026)' if d.get("number_2026") else "Not announced")
    facts = [("Team", (d["team"] + rep) if d.get("team") else "Not announced"),
             ("F1 partner" if d.get("partner") else "Supported by", ((link_of(d) or "") + pnote) if link_of(d) else "Not announced"),
             ("2027 number", num)]
    dl = "".join(f'<div><dt>{esc(k)}</dt><dd>{esc(v)}</dd></div>' for k, v in facts)
    src = ""
    if d.get("source"):
        src = f'<p class="fa-small">Announcement: <a href="{esc(d["source"])}" rel="noopener">f1academy.com</a>.</p>'
    note = f'<p class="fa-small">{esc(d["note"])}</p>' if d.get("note") else ""
    jn = f'<p>{esc(d["josh_note"])}</p>' if d.get("josh_note") else placeholder(f"note on {surname(d['name'])}")
    josh_div = f'<div class="fa-josh"><h4>Josh&#8217;s note</h4>{jn}</div>' if jn else ""
    return f'''      <li class="fa-file" data-partner="{esc(slug(d.get("partner") or "none"))}" id="{slug(d["name"])}">
        <details>
          <summary>
            <span class="fa-num">{esc(plate_mark(d))}</span>
            <span class="fa-who"><span class="fa-name">{esc(d["name"])}{reported_tag(d)}{' <span class="fa-tag is-rookie">Rookie</span>' if d.get("rookie") else ''}</span>
            <span class="fa-meta">{esc(d.get("team") or "Team TBA")} · {esc(link_of(d) or "—")}</span>
            <span class="fa-meta">{esc(summary)}</span></span>
            <span class="fa-open" aria-hidden="true"></span>
          </summary>
          <div class="fa-file-body">
            <dl class="fa-facts">{dl}</dl>
            {detail}
            {note}{src}
            {josh_div}
          </div>
        </details>
      </li>'''


def team_map(data):
    rows = []
    for team in data["f1_teams"]:
        ds = [d for d in data["drivers"] if d.get("partner") == team]
        if ds:
            who = "".join(f'<a href="#{slug(d["name"])}">{esc(d["name"])}</a>{reported_tag(d)}{partner_tag(d)}' for d in ds)
        else:
            who = '<span class="fa-none">No driver announced</span>'
        rows.append(f'<li><span class="fa-tm-team">{esc(team)}</span><span class="fa-tm-line" aria-hidden="true"></span><span class="fa-tm-who">{who}</span></li>')
    others = [d for d in data["drivers"] if not d.get("partner")]
    oth = ", ".join(f'{esc(d["name"])} ({esc(d.get("supporter") or "no partner")})' for d in others)
    return f'''  <section class="wrap fa-sec" aria-labelledby="tm-h">
{section_head("F1 team map", "Who backs whom", "tm-h", "Every F1 team for 2027, and the Academy driver it backs. It fills in as seats are announced.")}
    <ul class="fa-tm">
{chr(10).join("      " + r for r in rows)}
    </ul>
    <p class="fa-small">Backed by a partner outside F1: {oth}. "Reported" means named in announcements but not yet on f1academy.com. "2026 partner" means her 2027 announcement did not restate it.</p>
  </section>
'''


def battles(data):
    teams = {}
    for d in data["drivers"]:
        if d.get("team"):
            teams.setdefault(d["team"], []).append(d)
    blocks = []
    for team, ds in teams.items():
        if len(ds) < 2:
            continue
        names = [d["name"] for d in ds]
        tot = {n: 0 for n in names}; ahead = {n: 0 for n in names}; races = 0
        for r in data.get("results", []):
            for race in r["races"]:
                for n, p in race_points(data, race).items():
                    if n in tot:
                        tot[n] += p
                o = race.get("order", [])
                inrace = [n for n in names if n in o]
                if len(inrace) >= 2:
                    races += 1
                    ahead[min(inrace, key=o.index)] += 1
        rows = "".join(f'<tr><th scope="row">{esc(n)}{reported_tag(next(d for d in ds if d["name"] == n))}</th>'
                       f'<td class="num">{ahead[n]}</td><td class="num">{tot[n]}</td></tr>' for n in names)
        empty = "" if races else '<p class="fa-small">Starts at Round 1.</p>'
        blocks.append(f'''      <div class="fa-battle">
        <h3>{esc(team)}</h3>
        <table class="fa-table"><thead><tr><th scope="col">Driver</th><th scope="col" class="num">Ahead</th><th scope="col" class="num">Points</th></tr></thead><tbody>{rows}</tbody></table>
        {empty}
      </div>''')
    return f'''  <section class="wrap fa-sec" aria-labelledby="tb-h">
{section_head("Team-mate battles", "Same car, who's ahead", "tb-h", "Each race, which team-mate finished higher, and the points each has scored in 2027.")}
    <div class="fa-battles">
{chr(10).join(blocks)}
    </div>
  </section>
'''


def build_drivers(data, today):
    partners = sorted({d["partner"] for d in data["drivers"] if d.get("partner")})
    chips = "".join(f'<button type="button" class="fa-chip" data-filter="{slug(p)}" aria-pressed="false">{esc(p)}</button>' for p in partners)
    files = "\n".join(driver_file(d) for d in data["drivers"])
    body = f'''  <section class="wrap fa-hero fa-hero-small" aria-labelledby="fa-h">
    <div class="fa-kicker">F1 Academy · 2027</div>
    <h1 id="fa-h">The grid</h1>
    <p class="lede">{len(data["drivers"])} drivers named for 2027 so far. The rest of the grid has not been announced.</p>
  </section>

  <section class="wrap fa-sec" aria-labelledby="df-h">
{section_head("Driver files", "Everyone named so far", "df-h", "Open a file for her 2026 record, race by race.")}
    <div class="fa-chips" data-chips hidden role="group" aria-label="Filter by F1 partner">
      <button type="button" class="fa-chip" data-filter="" aria-pressed="true">All</button>{chips}
    </div>
    <p class="fa-sr" aria-live="polite" data-filter-msg></p>
    <ul class="fa-files" data-files>
{files}
    </ul>
    <p class="fa-small">Grid size for 2027 not announced. 2027 race numbers have not been published, so each plate shows initials for now.</p>
  </section>

{team_map(data)}
{battles(data)}
'''
    return write_page("f1-academy-drivers.html", "F1 Academy 2027 drivers — JP Motorsport Journal",
                      "Every driver named for F1 Academy 2027: driver files with 2026 records, which F1 team backs whom, "
                      "and team-mate battles.", body, data["updated"], scripts=["js/f1-academy.js"])


# ------------------------------------------------------------------ preview
def build_preview(data, today):
    first = data["calendar"][0]
    words = data.get("preview") or {}

    def pv(key, text):
        return "".join(f"<p>{esc(x)}</p>" for x in words[key].split("\n") if x.strip()) if words.get(key) else placeholder(text)
    body = f'''  <article class="wrap fa-article" aria-labelledby="fa-h">
    <div class="fa-kicker">Season preview · F1 Academy 2027</div>
    <h1 id="fa-h">Who fills the vacancy?</h1>
    {pv("standfirst", "standfirst, one or two sentences")}

    <h2>The empty chair</h2>
    <p>Alisha Palmowski won the 2026 title with 209 points, and a champion may not race in the series again. Nina Gademan, second on 134, has left too. The highest 2026 finisher reported for 2027 is Emma Felbermayr, third on 125; F1 Academy has not confirmed her seat yet.</p>
    {pv("open_title", "what an open title means for 2027")}

    <h2>The favourites</h2>
    {pv("title_pick", "title pick and why")}

    <h2>The team battle</h2>
    <p>ART Grand Prix runs three named drivers: Jade Jacquet, Kokoro Sato and Esmee Kosterman.</p>
    {pv("strongest_team", "which team looks strongest")}

    <h2>Rookies</h2>
    <p>Ella Häkkinen (McLaren, Rodin Motorsport) and Kokoro Sato (Haas, ART Grand Prix) start their first F1 Academy season.</p>
    {pv("rookie", "rookie to watch and why")}

    <h2>Dark horse</h2>
    {pv("dark_horse", "dark horse pick")}

    <h2>The calendar</h2>
    <p>Seven rounds, from {esc(first["place"])} on {esc(nice_date(first["start"]))} to Las Vegas in November. The Hungaroring is new to the series.</p>
    {pv("round_to_watch", "round you are most looking forward to")}

    <h2>My prediction</h2>
    {pv("prediction", "champion, runner-up and third")}
  </article>
'''
    return write_page("f1-academy-preview.html", "F1 Academy 2027 season preview — JP Motorsport Journal",
                      "F1 Academy 2027 preview: the champion cannot return, so who takes the vacant title?",
                      body, data["updated"])


# ------------------------------------------------------------------ round pages
def build_round(data, rnd, today):
    pre = "../"
    res = result_of(data, rnd["round"])
    lt = rnd.get("last_time")
    if lt:
        last = "".join(f'<li><span>{esc(nm)}</span><strong>{esc(w)}</strong></li>' for nm, w in lt["races"])
        last = f'<div class="fa-last"><h3>Last time here · {lt["season"]}</h3><ul>{last}</ul><p class="fa-small">From <a href="{esc(lt["source"])}" rel="noopener">f1academy.com</a>.</p></div>'
    else:
        last = '<div class="fa-last"><h3>Last time here</h3><p>A first for F1 Academy.</p></div>'
    entry = "".join(f'<li><span class="fa-num">{esc(plate_mark(d))}</span>{esc(d["name"])}{reported_tag(d)}</li>' for d in data["drivers"])
    if res:
        races = []
        for race in res["races"]:
            pts = race_points(data, race)
            rows = "".join(f'<tr><td>{i}</td><td>{esc(n)}</td><td class="num">{pts.get(n, 0)}</td></tr>'
                           for i, n in enumerate(race.get("order", []), 1))
            v = (res.get("verdict") or {}).get(race["code"])
            verdict = (f'<div class="fa-verdict"><span class="fa-label">The Verdict</span><strong>{esc(v)}</strong><span class="verdict-score-out">/10</span></div>'
                       if v is not None else f'<div class="fa-verdict">{placeholder("Verdict score out of 10 for the " + RACE_NAMES[race["code"]])}</div>')
            extra = []
            if race.get("pole"):
                extra.append(f'pole ({esc(race["pole"])})')
            if race.get("fastest_lap"):
                extra.append(f'fastest lap ({esc(race["fastest_lap"])})')
            foot = f'<p class="fa-small">Points include {" and ".join(extra)}.</p>' if extra else ""
            races.append(f'<div class="fa-race"><h3>{RACE_NAMES[race["code"]]}</h3>{verdict}'
                         f'<table class="fa-table"><thead><tr><th scope="col">Pos</th><th scope="col">Driver</th><th scope="col" class="num">Pts</th></tr></thead><tbody>{rows}</tbody></table>{foot}</div>')
        results = f'''  <section class="wrap fa-sec" aria-labelledby="res-h">
{section_head("Results", "How it finished", "res-h")}
    <div class="fa-races">{"".join(races)}</div>
    {placeholder("round report")}
  </section>
'''
    else:
        results = f'''  <section class="wrap fa-sec" aria-labelledby="res-h">
{section_head("Results", "Results and The Verdict", "res-h")}
    <p class="fa-empty">Results go here after each race, with The Verdict: my score out of 10 for every race.</p>
  </section>
'''
    body = f'''  <section class="wrap fa-next fa-round" aria-labelledby="fa-h">
    <div class="fa-next-map">{track_svg(rnd["circuit"], step=2)}</div>
    <div class="fa-next-body">
      <div class="fa-kicker">F1 Academy 2027 · Round {rnd["round"]} of {len(data["calendar"])}</div>
      <h1 id="fa-h">{esc(rnd["place"])}</h1>
      <p class="fa-next-when">{esc(rnd["country"])} · {esc(date_range(rnd["start"], rnd["end"]))} {day(rnd["start"]).year}</p>
      <p class="fa-count" data-countdown="{rnd["start"]}" data-end="{rnd["end"]}"><span data-days></span></p>
      {last}
    </div>
  </section>

  <section class="wrap fa-sec" aria-labelledby="pv-h">
{section_head("Preview", "What to watch", "pv-h")}
    {placeholder("round " + str(rnd["round"]) + " preview")}
  </section>

{results}
  <section class="wrap fa-sec" aria-labelledby="en-h">
{section_head("Entry", "Drivers named so far", "en-h")}
    <ul class="fa-entry">{entry}</ul>
    <p class="fa-small"><a href="{pre}f1-academy-drivers.html">Driver files →</a></p>
  </section>
'''
    return write_page(round_file(rnd), f"F1 Academy {rnd['place']} 2027 — JP Motorsport Journal",
                      f"F1 Academy 2027 Round {rnd['round']}, {rnd['place']}: preview, last time here, results and The Verdict.",
                      body, data["updated"], prefix=pre, scripts=["js/f1-academy.js"])


# ------------------------------------------------------------------ main
def placeholders():
    out = []
    files = list(PAGES)
    d = os.path.join(ROOT, "f1-academy")
    if os.path.isdir(d):
        files += [f"f1-academy/{f}" for f in sorted(os.listdir(d))]
    for fn in files:
        p = os.path.join(ROOT, fn)
        if os.path.exists(p):
            out += [(fn, m) for m in re.findall(r"\[JOSH:[^\]]*\]", open(p, encoding="utf-8").read())]
    return out


def main(argv):
    if argv == ["--placeholders"]:
        for fn, m in placeholders():
            print(fn, html.unescape(m))
        return
    today = dt.date.today()
    if argv[:1] == ["--today"]:
        today = day(argv[1])
    data = load()
    global HIDE, PREVIEW_ON
    HIDE = bool(data.get("hide_placeholders"))
    PREVIEW_ON = not HIDE or all((data.get("preview") or {}).get(k) for k in PREVIEW_KEYS)
    built = [build_hub(data, today), build_drivers(data, today)]
    if PREVIEW_ON:
        built.append(build_preview(data, today))
    elif os.path.exists(os.path.join(ROOT, "f1-academy-preview.html")):
        os.remove(os.path.join(ROOT, "f1-academy-preview.html"))
        print("season preview not published yet: not all of it is written")
    # round pages: only from race week on; remove any that should not exist yet
    keep = set()
    for rnd in data["calendar"]:
        if round_is_open(rnd, today):
            built.append(build_round(data, rnd, today)); keep.add(round_file(rnd))
    rd = os.path.join(ROOT, "f1-academy")
    if os.path.isdir(rd):
        for f in os.listdir(rd):
            if f"f1-academy/{f}" not in keep:
                os.remove(os.path.join(rd, f))
        if not os.listdir(rd):
            os.rmdir(rd)
    print("wrote", ", ".join(built), f"· {len(data['drivers'])} drivers, {len(data['calendar'])} rounds, {len(data.get('results', []))} results · as of {today}")


if __name__ == "__main__":
    main(sys.argv[1:])
