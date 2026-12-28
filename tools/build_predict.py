#!/usr/bin/env python3
"""
Builds predict-2027.html: readers pick the 2027 Drivers' and Constructors'
champions before the season starts. Anonymous, two questions.

  python3 tools/build_predict.py                  # build the page
  python3 tools/build_predict.py --tally FILE.csv # count a Netlify export into
                                                  # data/predict-2027-results.json

Picks go to Netlify Forms (form name "predict-2027"); see the submissions in
Netlify > the site > Forms, and download them as CSV there. Netlify only
collects them once "Form detection" is switched on for the site.

The choices come from data/grid-2027.json. Picks close at the start of the
first session of round 1 in data/season-2027.json (Bahrain FP1); the page
locks itself then, and --tally drops anything that arrived later.

Results stay hidden until data/predict-2027-results.json has
"published": true (JP decides when there are enough). --tally writes the
counts but leaves "published" as it is.
"""
import csv
import html
import json
import os
import re
import sys
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from generate_drivers import TEAM_COLORS, team_logo, DRIVERS as _D26  # noqa: E402

# three-letter codes (stable); 2027 race numbers are not shown until F1 publishes the 2027 entry list
CODES = {name: code for _, name, code, _ in _D26}

RESULTS = os.path.join(ROOT, "data", "predict-2027-results.json")


def load(name):
    with open(os.path.join(ROOT, "data", name), encoding="utf-8") as f:
        return json.load(f)


GRID = load("grid-2027.json")
SEASON = load("season-2027.json")
ROUND1 = next(e for e in SEASON["events"] if e.get("round") == 1)
FP1 = ROUND1["sessions"][0]
DEADLINE = FP1["start"]
DEADLINE_DT = datetime.fromisoformat(DEADLINE)
TEAMS = [t["team"] for t in GRID["teams"]]
DRIVERS = [(d[1], d[0], t["team"]) for t in GRID["teams"] for d in t["drivers"]]
MONTHS = ["January", "February", "March", "April", "May", "June", "July",
          "August", "September", "October", "November", "December"]


def esc(s):
    return html.escape(str(s), quote=True)


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def load_results():
    if os.path.exists(RESULTS):
        with open(RESULTS, encoding="utf-8") as f:
            return json.load(f)
    return {"published": False, "entries": 0, "wdc": {}, "wcc": {}, "counted": None}


# ---------------------------------------------------------------- tally
def tally(path):
    """Count a Netlify Forms CSV export. One entry per device (the hidden
    'entry' id): a changed pick replaces the earlier one. Late picks dropped."""
    names = {n for _, n, _ in DRIVERS}
    with open(path, encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    if not rows:
        sys.exit("no rows in " + path)
    cols = {c.lower().strip(): c for c in rows[0].keys()}
    tcol = next((cols[c] for c in cols if "created" in c or c in ("date", "submitted", "time")), None)
    latest, late, bad = {}, 0, 0
    for i, r in enumerate(rows):
        wdc, wcc = (r.get(cols.get("wdc", "wdc")) or "").strip(), (r.get(cols.get("wcc", "wcc")) or "").strip()
        if wdc not in names or wcc not in TEAMS:
            bad += 1
            continue
        when = None
        if tcol and r.get(tcol):
            try:
                when = datetime.fromisoformat(r[tcol].strip().replace("Z", "+00:00").replace(" UTC", "+00:00"))
                if when.tzinfo is None:
                    when = when.replace(tzinfo=timezone.utc)
            except ValueError:
                when = None
        if when and when >= DEADLINE_DT:
            late += 1
            continue
        key = (r.get(cols.get("entry", "entry")) or "").strip() or f"row{i}"
        if key not in latest or (when and latest[key][0] and when > latest[key][0]) or not latest[key][0]:
            latest[key] = (when, wdc, wcc)
    wdc_c, wcc_c = {}, {}
    for _, wdc, wcc in latest.values():
        wdc_c[wdc] = wdc_c.get(wdc, 0) + 1
        wcc_c[wcc] = wcc_c.get(wcc, 0) + 1
    res = load_results()
    res.update({
        "entries": len(latest),
        "wdc": dict(sorted(wdc_c.items(), key=lambda kv: -kv[1])),
        "wcc": dict(sorted(wcc_c.items(), key=lambda kv: -kv[1])),
        "counted": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
    })
    with open(RESULTS, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"{len(rows)} rows -> {len(latest)} entries ({late} after the deadline, {bad} unreadable, "
          f"{len(rows) - len(latest) - late - bad} replaced by a later pick from the same device). "
          f"published={res['published']}")


# ---------------------------------------------------------------- page
def nice_deadline():
    d = DEADLINE_DT
    return f"{d.day} {MONTHS[d.month - 1]} {d.year}, {d.strftime('%H:%M')} at the track"


def driver_cards():
    out = []
    for num, name, team in DRIVERS:
        c = TEAM_COLORS[team]
        out.append(
            f'''        <label class="pk-card" style="--tc:{c}">
          <input type="radio" name="wdc" value="{esc(name)}" required>
          <span class="pk-num" aria-hidden="true">{CODES.get(name, "")}</span>
          <span class="pk-name">{esc(name)}</span>
          <span class="pk-sub">{esc(team)}</span>
        </label>''')
    return "\n".join(out)


def team_cards():
    out = []
    for team in TEAMS:
        c = TEAM_COLORS[team]
        logo = team_logo(team, "")
        mark = (f'<img src="{logo}" alt="" width="40" height="40" loading="lazy">' if logo
                else '<span class="pk-chip"></span>')
        drivers = " · ".join(n.split(" ")[-1] for _, n, t in DRIVERS if t == team)
        out.append(
            f'''        <label class="pk-card pk-card--team" style="--tc:{c}">
          <input type="radio" name="wcc" value="{esc(team)}" required>
          <span class="pk-logo" aria-hidden="true">{mark}</span>
          <span class="pk-name">{esc(team)}</span>
          <span class="pk-sub">{esc(drivers)}</span>
        </label>''')
    return "\n".join(out)


def bars(counts, total, colour_of):
    rows = []
    for name, n in counts.items():
        pct = round(100 * n / total) if total else 0
        rows.append(f'''        <li style="--tc:{colour_of(name)};--w:{pct}%"><span class="pk-bn">{esc(name)}</span><span class="pk-bp">{pct}%</span><span class="pk-bar" aria-hidden="true"></span></li>''')
    return "\n".join(rows)


def results_block(res):
    if not res.get("published") or not res.get("entries"):
        return '''  <section class="wrap pk-results pk-results--wait" aria-labelledby="pk-r-h">
    <h2 id="pk-r-h" class="pk-kicker">The results</h2>
    <p>The crowd's picks go up here once enough are in. Until then nobody, us included, gets a sneak peek on the page.</p>
  </section>'''
    team_of = {n: t for _, n, t in DRIVERS}
    n = res["entries"]
    return f'''  <section class="wrap pk-results" aria-labelledby="pk-r-h">
    <h2 id="pk-r-h" class="pk-kicker">The results</h2>
    <p class="meta-mono">{n} reader prediction{'s' if n != 1 else ''}, counted {esc(res.get('counted') or '')}. One per device; a changed pick replaces the earlier one.</p>
    <div class="pk-rgrid">
      <div>
        <h3>Drivers' champion</h3>
        <ol class="pk-bars">
{bars(res['wdc'], n, lambda d: TEAM_COLORS.get(team_of.get(d, ''), '#999'))}
        </ol>
      </div>
      <div>
        <h3>Constructors' champion</h3>
        <ol class="pk-bars">
{bars(res['wcc'], n, lambda t: TEAM_COLORS.get(t, '#999'))}
        </ol>
      </div>
    </div>
  </section>'''


def build():
    shell = open(os.path.join(ROOT, "season-2027.html"), encoding="utf-8").read()
    head_end = shell.index("<title>")
    header = shell[shell.index("<body>"):shell.index('<main id="main"')]
    header = header.replace(' class="active" aria-current="page"', "")
    footer = shell[shell.index("<footer"):shell.index("</footer>") + len("</footer>")]
    title = "Predict 2027 — JP Motorsport Journal"
    desc = ("Who wins the 2027 Formula 1 titles? Pick the Drivers' and Constructors' champions before "
            "Bahrain. Anonymous, two taps; the crowd's picks are published once enough are in.")
    res = load_results()
    head = shell[:head_end] + f'''<title>{title}</title>
<meta name="description" content="{esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:image" content="og-image.png">
<meta property="og:site_name" content="JP Motorsport Journal">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{title}">
<meta name="twitter:description" content="{esc(desc)}">
<meta name="twitter:image" content="og-image.png">

<link rel="icon" href="img/insignia.svg" type="image/svg+xml">
<link rel="manifest" href="manifest.webmanifest">
<meta name="theme-color" content="#191A1C">
<link rel="apple-touch-icon" href="img/icons/apple-touch-icon.png">
<link rel="preload" href="fonts/dm-serif-display-400-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="fonts/manrope-400-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="fonts.css">
<link rel="stylesheet" href="styles.css">
<link rel="stylesheet" href="race-week.css">
<link rel="stylesheet" href="predict.css">
</head>
'''
    page = f'''{head}{header}<main id="main" tabindex="-1">
  <section class="wrap pk-hero" aria-labelledby="pk-h">
    <div class="hero-eyebrow">Season two · 2027</div>
    <div class="pk-year" aria-hidden="true">2027</div>
    <h1 id="pk-h">Predict 2027</h1>
    <p class="lede">Two calls before a wheel turns in Bahrain: who wins the Drivers' Championship, and which team wins the Constructors'. No sign-up, no name. When enough picks are in, we publish what the crowd thinks, and at the end of the year we see how it aged.</p>
    <p class="pk-close meta-mono" data-pk-deadline="{esc(DEADLINE)}">Picks close at Bahrain Practice 1: {esc(nice_deadline())}<span data-pk-local></span>.</p>
  </section>

  <form class="wrap pk-form" name="predict-2027" method="POST" action="/predict-2027.html#pk-thanks" data-netlify="true" netlify-honeypot="bot-field" data-pk-form>
    <input type="hidden" name="form-name" value="predict-2027">
    <input type="hidden" name="entry" value="" data-pk-entry>
    <p class="pk-hp" aria-hidden="true"><label>Leave this empty <input name="bot-field" tabindex="-1" autocomplete="off"></label></p>

    <fieldset class="pk-q">
      <legend><span class="pk-step">1</span> Who wins the 2027 Drivers' Championship?</legend>
      <div class="pk-grid">
{driver_cards()}
      </div>
    </fieldset>

    <fieldset class="pk-q">
      <legend><span class="pk-step">2</span> Who wins the 2027 Constructors' Championship?</legend>
      <div class="pk-grid pk-grid--teams">
{team_cards()}
      </div>
    </fieldset>

    <div class="pk-send">
      <button type="submit" class="pk-btn" data-pk-btn>Lock in my picks</button>
      <p class="pk-note" data-pk-msg aria-live="polite"></p>
    </div>
  </form>

  <section class="wrap pk-thanks" id="pk-thanks">
    <h2 class="pk-kicker">Thanks, your picks are in</h2>
    <p>Your prediction was received. Results go up on this page once enough are in.</p>
  </section>

  <section class="wrap pk-done" id="pk-done" data-pk-done hidden aria-live="polite">
    <h2 class="pk-kicker">Your picks are in</h2>
    <p class="pk-mine" data-pk-mine></p>
    <p>Changed your mind? You can change them until Practice 1 starts; your newest pick replaces the old one.</p>
    <button type="button" class="pk-btn pk-ghost" data-pk-again>Change my picks</button>
  </section>

  <section class="wrap pk-closed" data-pk-closed hidden>
    <h2 class="pk-kicker">Picks are closed</h2>
    <p>The 2027 season is under way, so predictions are locked. Thanks to everyone who made a call.</p>
  </section>

{results_block(res)}

  <section class="wrap pk-fine">
    <p class="meta-mono">The choices are the confirmed 2027 line-ups from <a href="https://www.formula1.com/en/latest/article/2027-f1-line-ups-confirmed-in-full-who-is-on-the-grid-for-next-season.4CSw0BzYUotJ459iJ8jEGX">Formula 1</a> ({esc(GRID.get('source_date', ''))}). Your picks are sent to Netlify, which hosts this site, with the time you sent them and a random code your browser keeps so a changed pick replaces the old one; no name, email or account. See <a href="privacy.html">Privacy</a>.</p>
  </section>
</main>

{footer}

<script src="js/predict.js" defer></script>
<script src="script.js"></script>
<script src="js/precision-mark.js" defer></script>
<script src="analytics.js" defer></script>
</body>
</html>
'''
    with open(os.path.join(ROOT, "predict-2027.html"), "w", encoding="utf-8") as f:
        f.write(page)
    if not os.path.exists(RESULTS):
        with open(RESULTS, "w", encoding="utf-8") as f:
            json.dump(res, f, indent=1)
            f.write("\n")
    print(f"wrote predict-2027.html: {len(DRIVERS)} drivers, {len(TEAMS)} teams, closes {DEADLINE}, "
          f"results {'published' if res.get('published') else 'hidden'}")


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--tally":
        tally(sys.argv[2])
    build()
