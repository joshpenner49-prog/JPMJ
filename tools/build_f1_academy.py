#!/usr/bin/env python3
"""
Builds the F1 Academy section from data/f1-academy-2027.json.

  python3 tools/build_f1_academy.py

Phase 1, step 1: the hub page (f1-academy.html) with The Flip. The Vacancy
ring, calendar, Seats page and season preview follow once Josh has tried
The Flip.

Everything shown comes from the data file. After a race, edit the data and
rerun this; never the HTML.

Josh writes the opinions: anything in [JOSH: ...] is a placeholder for his
words and is listed by --placeholders.
"""
import html
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data", "f1-academy-2027.json")
MONTHS = ["January", "February", "March", "April", "May", "June", "July",
          "August", "September", "October", "November", "December"]


def esc(s):
    return html.escape(str(s), quote=True)


def load():
    with open(DATA, encoding="utf-8") as f:
        return json.load(f)


def nice_date(iso):
    y, m, d = (int(x) for x in iso.split("-"))
    return f"{d} {MONTHS[m - 1]} {y}"


def initials(name):
    return "".join(p[0] for p in name.split() if p[:1].isalpha())[:2].upper()


def plate_mark(d):
    """The plate face: race number if confirmed for the driver, else initials."""
    return d["number"] if d.get("number") else initials(d["name"])


def driver_meta(d):
    bits = [d.get("team") or "Team TBA"]
    if d.get("partner"):
        bits.append(d["partner"])
    elif d.get("supporter"):
        bits.append(d["supporter"])
    return " · ".join(bits)


# ------------------------------------------------------------------ shell
def shell_parts(title, desc, css, canonical):
    shell = open(os.path.join(ROOT, "season-2027.html"), encoding="utf-8").read()
    head_end = shell.index("<title>")
    header = shell[shell.index("<body>"):shell.index('<main id="main"')]
    header = header.replace(' class="active" aria-current="page"', "")
    footer = shell[shell.index("<footer"):shell.index("</footer>") + len("</footer>")]
    head = shell[:head_end] + f'''<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:image" content="og-image.png">
<meta property="og:site_name" content="JP Motorsport Journal">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{esc(title)}">
<meta name="twitter:description" content="{esc(desc)}">
<meta name="twitter:image" content="og-image.png">
<link rel="canonical" href="https://jpmotorsportjournal.com/{canonical}">

<link rel="icon" href="img/insignia.svg" type="image/svg+xml">
<link rel="manifest" href="manifest.webmanifest">
<meta name="theme-color" content="#191A1C">
<link rel="apple-touch-icon" href="img/icons/apple-touch-icon.png">
<link rel="preload" href="fonts/dm-serif-display-400-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="fonts/manrope-400-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="fonts.css">
<link rel="stylesheet" href="styles.css">
<link rel="stylesheet" href="race-week.css">
{css}
</head>
'''
    return head, header, footer


# ------------------------------------------------------------------ the flip
def flip_section(data):
    drivers = data["drivers"]
    pts = data["points"]
    static = "\n".join(
        f'''        <li class="fa-plate">
          <span class="fa-pos">{i}</span>
          <span class="fa-num" aria-hidden="true">{esc(plate_mark(d))}</span>
          <span class="fa-who"><span class="fa-name">{esc(d["name"])}</span><span class="fa-meta">{esc(driver_meta(d))}</span></span>
        </li>''' for i, d in enumerate(drivers, 1))
    payload = {
        "drivers": [{"id": i, "name": d["name"], "short": d["name"].split()[-1], "mark": plate_mark(d),
                     "meta": driver_meta(d)} for i, d in enumerate(drivers)],
        "points": {k: pts[k] for k in ("reverse_grid", "feature", "pole", "reversed_places")},
    }
    rg = ", ".join(str(x) for x in pts["reverse_grid"])
    fr = ", ".join(str(x) for x in pts["feature"][:len(drivers)])
    return f'''  <section class="wrap fa-flip" id="flip" aria-labelledby="flip-h">
    <div class="fa-kicker">Your scenario · not a prediction</div>
    <h2 id="flip-h">The Flip</h2>
    <p class="fa-lede">One race each F1 Academy weekend reverses the top {pts["reversed_places"]} from qualifying: qualify 8th and you start on pole. Set a qualifying order, flip the grid, then decide how both races finish. The points add up as you go.</p>

    <noscript><p class="fa-note">The Flip needs JavaScript. These are the eight confirmed 2027 drivers:</p></noscript>

    <div class="fa-board" data-flip>
      <p class="fa-sr" aria-live="polite" data-live></p>
      <div class="fa-stage" data-stage="grid">
        <div class="fa-stage-head">
          <h3 data-grid-title>1 · Qualifying</h3>
          <p class="fa-hint" data-grid-hint>Drag a plate, or use its arrows, to set the qualifying order.</p>
        </div>
        <ol class="fa-list" data-list="grid">
{static}
        </ol>
        <button type="button" class="fa-flipbtn" data-flip-btn hidden aria-describedby="flip-explain">Flip the grid</button>
        <p class="fa-hint" id="flip-explain" hidden data-flip-explain>Turns the top {pts["reversed_places"]} over: 1st starts 8th, 8th starts 1st. Flip again to go back.</p>
      </div>

      <div class="fa-stage" data-stage="rg" hidden>
        <div class="fa-stage-head">
          <h3>2 · Reverse-grid race</h3>
          <p class="fa-hint">Starts from the flipped grid. Set the finishing order.</p>
        </div>
        <ol class="fa-list" data-list="rg"></ol>
      </div>

      <div class="fa-stage" data-stage="fr" hidden>
        <div class="fa-stage-head">
          <h3>3 · Feature race</h3>
          <p class="fa-hint">Starts from qualifying. Set the finishing order.</p>
        </div>
        <ol class="fa-list" data-list="fr"></ol>
      </div>

      <div class="fa-stage fa-score" data-stage="score" hidden>
        <div class="fa-stage-head">
          <h3>Points, your version</h3>
        </div>
        <table class="fa-table">
          <thead><tr><th scope="col">Driver</th><th scope="col">Qual</th><th scope="col">Reverse grid</th><th scope="col">Feature</th><th scope="col">Total</th></tr></thead>
          <tbody data-score></tbody>
        </table>
        <div class="fa-question" aria-live="polite">
          <p class="fa-q">Would you rather qualify 1st or 8th?</p>
          <div class="fa-answer">
            <div><span class="fa-label">Qualified 1st</span><strong data-q1></strong><span class="fa-sub" data-q1-who></span></div>
            <div><span class="fa-label">Qualified 8th</span><strong data-q8></strong><span class="fa-sub" data-q8-who></span></div>
          </div>
        </div>
        <div class="fa-actions">
          <button type="button" class="fa-btn" data-copy>Copy my grid</button>
          <button type="button" class="fa-btn fa-ghost" data-reset>Reset</button>
          <span class="fa-note" data-copy-msg aria-live="polite"></span>
        </div>
      </div>
    </div>

    <p class="fa-fine">Points use the 2026 rules: reverse-grid race {rg} for 1st to {len(pts["reverse_grid"])}th; feature race {fr} for 1st to {len(drivers)}th, plus {pts["pole"]} for pole. Fastest-lap points are left out. Only the eight confirmed drivers are on this grid, so the real races will have more cars.</p>
    <script type="application/json" id="flip-data">{json.dumps(payload, ensure_ascii=False)}</script>
  </section>'''


def build_hub(data):
    title = "F1 Academy 2027 — JP Motorsport Journal"
    desc = ("F1 Academy 2027: the title is vacant. Flip a reverse grid, set both races and see what "
            "qualifying 1st or 8th is really worth.")
    head, header, footer = shell_parts(title, desc, '<link rel="stylesheet" href="f1-academy.css">', "f1-academy.html")
    page = f'''{head}{header}<main id="main" tabindex="-1">
  <section class="wrap fa-hero" aria-labelledby="fa-h">
    <div class="hero-eyebrow">F1 Academy · 2027</div>
    <h1 id="fa-h">The Vacancy</h1>
    <p class="lede">The 2026 champion, Alisha Palmowski, cannot return, and runner-up Nina Gademan has left too. The title has no owner.</p>
    <p class="fa-placeholder">[JOSH: intro to the 2027 season]</p>
    <p class="fa-updated meta-mono">Last updated {esc(nice_date(data["updated"]))}</p>
  </section>

{flip_section(data)}
</main>

{footer}

<script src="js/f1-academy-flip.js" defer></script>
<script src="script.js"></script>
<script src="js/precision-mark.js" defer></script>
<script src="analytics.js" defer></script>
</body>
</html>
'''
    with open(os.path.join(ROOT, "f1-academy.html"), "w", encoding="utf-8") as f:
        f.write(page)
    return "f1-academy.html"


def placeholders():
    out = []
    for fn in ("f1-academy.html",):
        p = os.path.join(ROOT, fn)
        if os.path.exists(p):
            out += [(fn, m) for m in re.findall(r"\[JOSH:[^\]]*\]", open(p, encoding="utf-8").read())]
    return out


if __name__ == "__main__":
    if sys.argv[1:] == ["--placeholders"]:
        for fn, m in placeholders():
            print(fn, m)
        sys.exit()
    d = load()
    built = [build_hub(d)]
    print("wrote", ", ".join(built), f"· {len(d['drivers'])} drivers, {len(d['calendar'])} rounds")
