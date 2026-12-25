#!/usr/bin/env python3
import os
"""
Build THE ANNUAL, JP Motorsport Journal's printed season book, as a print-ready
A4 PDF with real, selectable text.

  python3 tools/build_annual.py 2026 <f1-circuits clone>

Everything in the book comes from what the site already publishes, so the book
and the site can never disagree:
  thank-you-2026.html   JP's foreword (his words, verbatim)
  index.html            the season-in-numbers cards
  archive.html          every race recap and podium
  verdict.html          JP's Verdicts (his words, verbatim; reply links dropped)
  data/standings.json, data/driver-stats.json (f1db)   tables and the title-fight chart
  data/raceday.json     the Race Day programme covers
  img/JP-Motorsport-Journal-Annual-<year>.jpg          the front cover
Circuit outlines come from f1-circuits (MIT) and are only drawn when the outline's
length is within 2% of f1db's official lap length for that race.

Writes annual/<year>/: annual.html (open it in a browser to review), the PDF and
cover-front.png. The page count is padded to a multiple of four for printing.
Requires: node + playwright (same as tools/build_raceday.py), beautifulsoup4, pyyaml.
"""
import glob, html, json, math, os, re, subprocess, sys

from bs4 import BeautifulSoup

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from generate_drivers import TEAM_COLORS  # noqa: E402

FONTS = ("https://fonts.googleapis.com/css2?family=DM+Serif+Display:ital@0;1"
         "&family=Manrope:wght@400;500;600;700;800&family=IBM+Plex+Mono:wght@400;500;600&display=swap")
E = html.escape
CIRCUIT_FILES = {
    "melbourne": "au-1953", "shanghai": "cn-2004", "suzuka": "jp-1962", "miami": "us-2022", "montreal": "ca-1978",
    "monaco": "mc-1929", "catalunya": "es-1991", "spielberg": "at-1969", "silverstone": "gb-1948",
    "spa-francorchamps": "be-1925", "hungaroring": "hu-1986", "zandvoort": "nl-1948", "monza": "it-1922",
    "madring": "es-2026", "baku": "az-2016", "sepang": "my-1999", "marina-bay": "sg-2008", "austin": "us-2012",
    "mexico-city": "mx-1962", "interlagos": "br-1940", "las-vegas": "us-2023", "lusail": "qa-2004", "yas-marina": "ae-2009",
}


WEB_ONLY = re.compile(r"\s*Full write-up on the home page\.?")


def soup(name):
    with open(os.path.join(ROOT, name), encoding="utf-8") as f:
        return BeautifulSoup(f.read(), "html.parser")


def inner(el):
    """An element's inner HTML with links flattened to text (print has no links)."""
    for a in el.find_all("a"):
        a.unwrap()
    return "".join(str(c) for c in el.contents).strip()


# ---------------------------------------------------------------- content
def load_content(year, f1c):
    c = {}
    ty = soup(f"thank-you-{year}.html")
    c["foreword"] = [inner(p) for p in ty.select(".signoff-letter > p") if "signoff-by" not in (p.get("class") or [])
                     and "verdict-reply" not in (p.get("class") or [])]

    idx = soup("index.html")
    c["numbers"] = [{"big": card.b.get_text(strip=True), "h": card.h3.get_text(strip=True), "p": inner(card.p)}
                    for card in idx.select("#season-numbers .annual-card")]

    arc = soup("archive.html")
    races = []
    for row in arc.select('.race-row[id^="round-"]'):
        head = row.select_one(".race-row-head")
        gp = head.select_one(".gp"); circ = gp.select_one(".circuit")
        circuit_text = circ.get_text(strip=True); circ.extract()
        det = row.select_one(".race-detail")
        paras = [WEB_ONLY.sub("", inner(p)).strip() for p in det.find_all("p", recursive=False) if "row-links" not in (p.get("class") or [])]
        podium = [d.get_text(" ", strip=True) for d in det.select(".podium-mini > div")]
        races.append({"round": int(head.select_one(".round").get_text()), "gp": gp.get_text(strip=True),
                      "where": circuit_text, "winner": head.select_one(".winner").get_text(strip=True).lstrip("●"),
                      "date": head.select_one(".date").get_text(strip=True), "recap": paras, "podium": podium})
    races.sort(key=lambda r: r["round"])
    # 2026 had two races in Spain: Barcelona's is officially the
    # Barcelona-Catalunya Grand Prix, so it is not confused with Madrid's Spanish GP
    for r in races:
        if r["gp"] == "Spanish GP" and "Barcelona" in r["where"]:
            r["gp"] = "Barcelona-Catalunya GP"

    ver = soup("verdict.html")
    verdicts = {}
    feat = ver.select_one("article.verdict-featured")
    if feat:
        n = int(feat["id"].split("-")[1])
        body = feat.select_one(".verdict-body")
        lead = body.select_one(".verdict-lead")
        verdicts[n] = {"score": feat.select_one(".verdict-score-value").get_text(strip=True),
                       "tagline": inner(lead) if lead else "",
                       "paras": [inner(p) for p in body.find_all("p") if not set(p.get("class") or []) & {"verdict-lead", "verdict-reply"}]}
    for row in ver.select('.race-row[id^="verdict-"]'):
        n = int(row["id"].split("-")[1])
        ps = [p for p in row.select(".verdict-body > p") if "verdict-reply" not in (p.get("class") or [])]
        verdicts[n] = {"score": row.select_one(".verdict-score").get_text(strip=True), "tagline": inner(ps[0]) if ps else "",
                       "paras": [inner(p) for p in ps[1:]]}
    # Verdicts written for the book (Rounds before the website's Verdict began); the site's own come first
    book_v = os.path.join(ROOT, "data", f"annual-{year}-verdicts.json")
    extra = json.load(open(book_v, encoding="utf-8"))["verdicts"] if os.path.exists(book_v) else {}
    c["book_verdict_rounds"] = sorted(int(k) for k in extra if int(k) not in verdicts)
    for r in races:
        r["verdict"] = verdicts.get(r["round"]) or extra.get(str(r["round"]))

    # official lap length per round from f1db's race.yml, for the outline check
    import yaml
    f1db = os.path.join(os.path.dirname(f1c.rstrip("/")), "f1db", "src", "data", "seasons", str(year), "races")
    for r in races:
        r["outline"] = None
        rd = [d for d in os.listdir(f1db) if d.startswith(f"{r['round']:02d}-")] if os.path.isdir(f1db) else []
        if not rd:
            continue
        race = yaml.safe_load(open(os.path.join(f1db, rd[0], "race.yml")))
        ld = lambda f: yaml.safe_load(open(os.path.join(f1db, rd[0], f))) if os.path.exists(os.path.join(f1db, rd[0], f)) else []
        dn = lambda d: yaml.safe_load(open(os.path.join(f1db, "..", "..", "..", "drivers", f"{d}.yml")))["name"]
        grid, fl, dotd, res = ld("starting-grid-positions.yml"), ld("fastest-laps.yml"), ld("driver-of-the-day-results.yml"), ld("race-results.yml")
        first = lambda rows: next((x for x in rows if x.get("position") in (1, "1")), None)
        g1, f1, d1 = first(grid), first(fl), first(dotd)
        r["file"] = {
            "pole": dn(g1["driverId"]) if g1 else None,
            "fastest": f"{dn(f1['driverId'])} · {f1['time']} (lap {f1['lap']})" if f1 else None,
            "dotd": dn(d1["driverId"]) if d1 else None,
            "classified": f"{sum(1 for x in res if isinstance(x.get('position'), int))} of {len(res)}",
        }
        gid = CIRCUIT_FILES.get(race["circuitId"])
        path = os.path.join(f1c, "circuits", f"{gid}.geojson") if gid else None
        if path and os.path.exists(path):
            r["outline"] = outline_svg(path, race["courseLength"])
            r["laps"] = race.get("laps"); r["length"] = race.get("courseLength")

    c["races"] = races
    c["standings"] = json.load(open(os.path.join(ROOT, "data", "standings.json"), encoding="utf-8"))
    c["stats"] = json.load(open(os.path.join(ROOT, "data", "driver-stats.json"), encoding="utf-8"))
    c["raceday"] = json.load(open(os.path.join(ROOT, "data", "raceday.json"), encoding="utf-8"))
    # Annual editions: programmes made after the season for this book
    # (tools/raceday_retro.py), for races that had none at the time
    annual = []
    for f in sorted(glob.glob(os.path.join(ROOT, "raceday", f"{year}-*", "edition.json"))):
        ed = json.load(open(f, encoding="utf-8"))
        folder = os.path.relpath(os.path.dirname(f), ROOT)
        if (ed.get("series") == "annual" and ed.get("status") == "final"
                and os.path.exists(os.path.join(ROOT, folder, "cover.png")) and os.path.exists(os.path.join(ROOT, folder, ed["filename"]))):
            annual.append({"series": "annual", "season": year, "round": ed["round"], "short_name": ed["short_name"], "folder": folder})
    c["annual_programmes"] = annual
    for r in races:
        r["programme"] = next((e for e in c["raceday"]["editions"] if e.get("status") == "published"
                               and e["season"] == year and e["round"] == r["round"]), None) or next(
            (e for e in annual if e["round"] == r["round"]), None)
    return c


def outline_svg(path, official_km):
    feat = json.load(open(path))["features"][0]
    co = feat["geometry"]["coordinates"]
    lat0 = sum(p[1] for p in co) / len(co)
    k = math.cos(math.radians(lat0)); R = 6371.0088
    pts = [(p[0] * k, -p[1]) for p in co]
    length = sum(math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1)) * math.radians(1) * R
    if abs(length - official_km) / official_km > 0.02:
        return None
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    w, h = max(xs) - min(xs), max(ys) - min(ys); s = 100 / max(w, h)
    d = "M" + "L".join(f"{(x - min(xs)) * s:.2f} {(y - min(ys)) * s:.2f}" for x, y in pts) + "Z"
    return f'<svg class="outline" viewBox="-6 -6 {w * s + 12:.1f} {h * s + 12:.1f}" aria-hidden="true"><path d="{d}"/></svg>'


# ---------------------------------------------------------------- pages
def page(body, cls="", folio=None, section=""):
    foot = ""
    if folio is not None:
        foot = (f'<footer class="folio"><span>The Annual · 2026</span><span>{E(section)}</span>'
                f'<span class="num">{folio}</span></footer>')
    return f'<section class="page {cls}">{body}{foot}</section>'


def team_bar(team):
    return f'<i class="bar" style="background:{TEAM_COLORS.get(team, "#999")}"></i>'


def build_pages(c, year):
    pages = []
    cover = f"../../img/JP-Motorsport-Journal-Annual-{year}.jpg"
    pages.append(("cover", f'<div class="cover-art"><img src="{cover}" alt=""></div>', "cover", None))

    pages.append(("title", f'''
      <div class="title-page">
        <div class="tp-kicker">JP Motorsport Journal</div>
        <div class="tp-the">The</div>
        <div class="tp-annual">Annual</div>
        <div class="tp-rule"></div>
        <div class="tp-year">{year} · Season one</div>
        <p class="tp-dek">Twenty-three races, six winners and a title decided in Mexico City.<br>The year in review, with every recap and every one of JP&rsquo;s Verdicts.</p>
      </div>''', "plain", None))

    toc_rows = [("Foreword: Thank you for 2026", "foreword"), ("The season in numbers", "numbers"),
                ("The Drivers&rsquo; Championship", "drivers"), ("The Constructors&rsquo; Championship", "constructors"),
                ("Race by race", "races"), ("JP&rsquo;s Verdicts, ranked", "ranked"), ("The Race Day programmes", "raceday")]
    pages.append(("toc", '<div class="kicker">In this issue</div><h1 class="ph">Contents</h1><ol class="toc">'
                  + "".join(f'<li><span>{t}</span><span class="dots"></span><span class="toc-n" data-toc="{k}"></span></li>' for t, k in toc_rows)
                  + "</ol>", "", "Contents"))

    fw = "".join(f"<p>{p}</p>" for p in c["foreword"])
    pages.append(("foreword", f'<div class="kicker">Foreword</div><h1 class="ph">Thank you for {year}</h1>'
                  f'<div class="foreword">{fw}<p class="sig"><img src="../assets/signature-gold.png" alt="JP"></p></div>', "", "Foreword"))

    cards = "".join(f'<div class="num-card"><b>{E(n["big"])}</b><h3>{E(n["h"])}</h3><p>{n["p"]}</p></div>' for n in c["numbers"])
    winners = "".join(f'<li><span class="wr">{r["round"]:02d}</span><span class="wg">{E(r["gp"])} <span class="muted">{E(r["where"].split("·")[0].strip())}</span></span><span class="ww">{E(r["winner"])}</span></li>'
                      for r in c["races"])
    pages.append(("numbers", f'<div class="kicker">The season</div><h1 class="ph">The season in numbers</h1>'
                  f'<div class="num-grid">{cards}</div><h2 class="sh">All 23 winners</h2><ol class="winners">{winners}</ol>',
                  "", "The season in numbers"))

    st, stats = c["standings"], c["stats"]["drivers"]
    norm = lambda s: re.sub(r"\s+(Jr\.?|Sr\.?)$", "", s).strip()
    by_name = {norm(v["name"]): v for v in stats.values()}
    rows = ""
    for i, d in enumerate(st["drivers"], 1):
        s = by_name.get(norm(d["name"]), {}).get("season")
        if s is None:
            sys.exit(f"no f1db stats for {d['name']}")
        rows += (f'<tr><td class="num">{i}</td><td>{team_bar(d["team"])}{E(d["name"])}</td><td class="muted">{E(d["team"])}</td>'
                 f'<td class="num">{s.get("wins", "")}</td><td class="num">{s.get("podiums", "")}</td><td class="num">{s.get("poles", "")}</td>'
                 f'<td class="num strong">{d["points"]}</td></tr>')
    pages.append(("drivers", f'<div class="kicker">Final standings</div><h1 class="ph">The Drivers&rsquo; Championship</h1>'
                  f'<p class="dek">Kimi Antonelli is the {year} World Champion. Poles count starts from P1 on the grid.</p>'
                  f'<table><thead><tr><th class="num">Pos</th><th>Driver</th><th>Team</th><th class="num">Wins</th><th class="num">Podiums</th>'
                  f'<th class="num">Poles</th><th class="num">Points</th></tr></thead><tbody>{rows}</tbody></table>', "", "Drivers' Championship"))

    crow = "".join(f'<tr><td class="num">{i}</td><td>{team_bar(t["name"])}{E(t["name"])}</td><td class="num strong">{t["points"]}</td></tr>'
                   for i, t in enumerate(st["constructors"], 1))
    pages.append(("constructors", f'<div class="kicker">Final standings</div><h1 class="ph">The Constructors&rsquo; Championship</h1>'
                  f'<p class="dek">Mercedes are Constructors&rsquo; Champions. Red Bull took third from McLaren by a single point.</p>'
                  f'<table class="narrow"><thead><tr><th class="num">Pos</th><th>Team</th><th class="num">Points</th></tr></thead><tbody>{crow}</tbody></table>'
                  f'<h2 class="sh">The title fight, round by round</h2>{title_chart(st, stats)}', "", "Constructors' Championship"))

    # races: one page each; a race without a verdict keeps its recap only
    for k, r in enumerate(c["races"]):
        pages.append(("races" if k == 0 else "", race_block(r, full=bool(r["verdict"])), "", "Race by race"))

    ranked = sorted([r for r in c["races"] if r["verdict"]], key=lambda r: -float(r["verdict"]["score"]))
    rk = "".join(f'<tr><td class="num">{i}</td><td class="score">{E(r["verdict"]["score"])}</td><td>{E(r["gp"])}</td>'
                 f'<td class="muted tag">{r["verdict"]["tagline"]}</td></tr>' for i, r in enumerate(ranked, 1))
    pages.append(("ranked", f'<div class="kicker">JP&rsquo;s Verdict</div><h1 class="ph">Every Verdict, ranked</h1>'
                  f'<p class="dek">All {len(ranked)} races of {year}, rated out of ten.</p>'
                  f'<table class="ranked"><thead><tr><th class="num">#</th><th>Score</th><th>Grand Prix</th><th>In a line</th></tr></thead><tbody>{rk}</tbody></table>',
                  "", "JP's Verdicts"))

    live = [e for e in c["raceday"]["editions"] if e.get("status") == "published" and e["season"] == year]
    eds = sorted(live + c["annual_programmes"], key=lambda e: e["round"])
    rd = [f'<figure class="rd"><img src="../../{e["folder"]}/cover.png" alt=""><figcaption><b>{prog_label(e)}</b>'
          f'{E(e["short_name"])}</figcaption></figure>' for e in eds]
    dek = (f'{num_word(len(live))} free programmes went out live in the first season, from Austin to Abu Dhabi: grid, circuit, strategy and the viewer&rsquo;s briefing for race day.')
    if c["annual_programmes"]:
        dek += (f' {num_word(len(c["annual_programmes"]))} more were made for this book in December, using only what was known on race morning,'
                ' and are marked Annual edition.')
    # four covers fill a page two by two; more go four across, twelve to a page
    per = 4 if len(rd) <= 4 else 12
    for i in range(0, len(rd), per):
        first = i == 0
        pages.append(("raceday" if first else f"raceday-{i // per + 1}",
                      (f'<div class="kicker">JP Race Day</div><h1 class="ph">The Race Day programmes</h1><p class="dek">{dek}</p>' if first
                       else '<div class="kicker">JP Race Day</div><h1 class="ph">The Race Day programmes, continued</h1>')
                      + f'<div class="rd-grid{"" if per == 4 else " rd-grid--many"}">{"".join(rd[i:i + per])}</div>', "", "Race Day"))
    return pages


def prog_label(e):
    return "Annual edition" if e.get("series") == "annual" else f'Edition {e["edition"]:02d}'


def num_word(n):
    words = ("Zero One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen "
             "Fifteen Sixteen Seventeen Eighteen Nineteen Twenty").split()
    return words[n] if 0 <= n < len(words) else str(n)


def race_block(r, full=False):
    pod = "".join(f"<li>{E(p.lstrip('🥇🥈🥉 '))}</li>" for p in r["podium"])
    recap = "".join(f"<p>{p}</p>" for p in r["recap"])
    facts = ""
    if r.get("laps"):
        facts = f'<span>{r["laps"]} laps · {r["length"]:.3f} km</span>'
    out = r["outline"] or ""
    words = len(re.sub("<[^>]+>", " ", " ".join(r["recap"] + ((r["verdict"] or {}).get("paras") or []))).split())
    rf = ""
    # the race file fills the space a shorter page leaves; a programme cover takes about 120 words of room.
    # (raceday_render.js refuses to finish if anything is clipped, so a wrong guess can't ship.)
    if r.get("file") and words + (120 if r.get("programme") else 0) < 373:
        f = r["file"]
        items = [("Laps", r.get("laps")), ("Lap length", f'{r["length"]:.3f} km' if r.get("length") else None),
                 ("Pole position", f["pole"]), ("Fastest lap", f["fastest"]), ("Driver of the Day", f["dotd"]),
                 ("Classified finishers", f["classified"])]
        dl = "".join(f"<div><dt>{k}</dt><dd>{E(str(v))}</dd></div>" for k, v in items if v)
        big = (r["outline"] or "").replace('class="outline"', 'class="outline-big"')
        rf = f'<section class="race-file"><div class="rf-map">{big}</div><div class="rf-facts"><div class="v-tag">Race file</div><dl>{dl}</dl></div></section>'
    head = (f'<header class="race-head"><div class="race-num">{r["round"]:02d}</div><div class="race-title">'
            f'<h2>{E(r["gp"])}</h2><div class="race-meta"><span>{E(r["where"])}</span><span>{E(r["date"])}</span>{facts}</div></div>{out}</header>')
    prog = ""
    if r.get("programme"):
        e = r["programme"]
        prog = (f'<figure class="prog"><img src="../../{e["folder"]}/cover.png" alt=""><figcaption><b>JP Race Day</b>'
                f'{prog_label(e)}</figcaption></figure>')
    body = f'<div class="race-body"><div class="recap">{recap}</div><div class="side"><ol class="podium">{pod}</ol>{prog}</div></div>'
    if not full:
        return f'<article class="race">{head}{body}</article>{rf}'
    v = r["verdict"]
    vp = "".join(f"<p>{p}</p>" for p in v["paras"])
    verdict = (f'<aside class="verdict"><div class="v-score"><b>{E(v["score"])}</b><span>/10</span></div>'
               f'<div class="v-body"><div class="v-tag">JP&rsquo;s Verdict</div><p class="v-lead">{v["tagline"]}</p>{vp}</div></aside>')
    return f'<article class="race race--full">{head}{body}{verdict}</article>{rf}'


def title_chart(st, stats):
    top = sorted(stats.values(), key=lambda d: d["position"])[:6]
    labels = st["progression"]["rounds"]
    W, H, L, B, T, Rm = 520, 190, 30, 22, 8, 96
    n = len(labels)
    series = []
    for d in top:
        acc, out = 0, []
        for v in d["rounds"][:n]:
            acc += v or 0; out.append(acc)
        series.append((d, out))
    mx = max(s[-1] for _, s in series)
    X = lambda i: L + i * (W - L - Rm) / (n - 1)
    Y = lambda v: T + (H - T - B) * (1 - v / mx)
    team = {x["name"]: x["team"] for x in st["drivers"]}
    g = ""
    for v in range(0, int(mx) + 1, 100):
        g += f'<line x1="{L}" x2="{W - Rm}" y1="{Y(v):.1f}" y2="{Y(v):.1f}" class="grid"/><text x="{L - 4}" y="{Y(v) + 3:.1f}" class="ax" text-anchor="end">{v}</text>'
    for i, lab in enumerate(labels):
        if i % 2 == 0 or i == n - 1:
            g += f'<text x="{X(i):.1f}" y="{H - 6}" class="ax" text-anchor="middle">{lab}</text>'
    ends = []
    for d, s in series:
        col = TEAM_COLORS.get(team.get(d["name"]), "#888")
        g += f'<polyline fill="none" stroke="{col}" stroke-width="1.6" points="{" ".join(f"{X(i):.1f},{Y(v):.1f}" for i, v in enumerate(s))}"/>'
        ends.append([Y(s[-1]), d["name"].split()[-1].replace("Jr.", ""), s[-1], col])
    ends.sort()
    for k in range(1, len(ends)):  # keep end labels from overlapping
        ends[k][0] = max(ends[k][0], ends[k - 1][0] + 9)
    for y, nm, v, col in ends:
        g += f'<text x="{W - Rm + 6}" y="{y + 3:.1f}" class="end" fill="{col}">{E(nm)} {v}</text>'
    return f'<svg class="chart" viewBox="0 0 {W} {H}">{g}</svg>'


# ---------------------------------------------------------------- document
CSS = r"""
@page { size: A4 portrait; margin: 0; }
:root { --ink: #1B1A17; --grey: #6B6455; --rule: #DDD3BF; --gold: #B8892E; --gold-text: #7A5C22; --paper: #FFFFFF;
  --serif: 'DM Serif Display', Georgia, serif; --sans: 'Manrope', Arial, sans-serif; --mono: 'IBM Plex Mono', monospace; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #8A8780; }
body { font-family: var(--sans); color: var(--ink); font-size: 9.4pt; line-height: 1.5; -webkit-print-color-adjust: exact; print-color-adjust: exact; font-synthesis: none; }
.page { width: 210mm; height: 297mm; overflow: hidden; position: relative; background: var(--paper); padding: 18mm 17mm 20mm; break-after: page; display: flex; flex-direction: column; }
.page:last-child { break-after: auto; }
@media screen { .page { margin: 0 auto 8mm; box-shadow: 0 2px 12px rgba(0,0,0,.25); } body { padding: 8mm 0; } }
.folio { position: absolute; left: 17mm; right: 17mm; bottom: 10mm; display: flex; justify-content: space-between; border-top: .6pt solid var(--gold); padding-top: 2mm; font-family: var(--mono); font-size: 6.6pt; letter-spacing: .1em; text-transform: uppercase; color: var(--grey); }
.folio .num { color: var(--ink); font-weight: 600; }
.kicker { font-family: var(--mono); font-weight: 600; font-size: 7.4pt; letter-spacing: .22em; text-transform: uppercase; color: var(--gold-text); }
.ph { font-family: var(--serif); font-weight: 400; font-size: 34pt; line-height: 1.02; margin: 2mm 0 4mm; padding-bottom: 4mm; border-bottom: 2.4pt solid var(--ink); position: relative; }
.ph::after { content: ""; position: absolute; left: 0; right: 0; bottom: -2.4mm; border-bottom: .8pt solid var(--gold); }
.dek { font-size: 10.5pt; color: #4A4537; margin: 3mm 0 5mm; max-width: 150mm; }
.sh { font-family: var(--serif); font-weight: 400; font-size: 16pt; margin: 7mm 0 3mm; }
.muted { color: var(--grey); }
p { margin: 0 0 2.2mm; }

/* cover: the artwork centred on its own cream ground */
.cover { padding: 0; background: #FBF5EA; justify-content: center; }
.cover-art img { display: block; width: 100%; height: auto; }

/* title page */
.plain { justify-content: center; }
.title-page { text-align: center; }
.tp-kicker { font-family: var(--mono); font-size: 8pt; letter-spacing: .3em; text-transform: uppercase; color: var(--grey); }
.tp-the { font-family: var(--serif); font-size: 26pt; letter-spacing: .3em; padding-left: .3em; margin-top: 30mm; }
.tp-annual { font-family: var(--serif); font-size: 92pt; line-height: .9; letter-spacing: -.01em; color: #A27A2C; }
.tp-rule { width: 40mm; margin: 8mm auto; border-top: 2pt solid var(--ink); border-bottom: .8pt solid var(--gold); height: 2mm; }
.tp-year { font-family: var(--mono); font-size: 9pt; letter-spacing: .3em; text-transform: uppercase; }
.tp-dek { margin: 10mm auto 0; max-width: 120mm; font-size: 10.5pt; color: #4A4537; }

/* contents */
.toc { list-style: none; padding: 0; margin: 8mm 0 0; counter-reset: t; }
.toc li { display: flex; align-items: baseline; gap: 3mm; padding: 4mm 0; border-bottom: .5pt solid var(--rule); font-family: var(--serif); font-size: 17pt; counter-increment: t; }
.toc li::before { content: counter(t, decimal-leading-zero); font-family: var(--mono); font-size: 8pt; color: var(--gold-text); width: 9mm; }
.toc .dots { flex: 1; }
.toc-n { font-family: var(--mono); font-size: 10pt; }

/* foreword */
.foreword { columns: 1; max-width: 140mm; }
.foreword p { font-size: 11pt; line-height: 1.7; }
.foreword p:first-child { font-family: var(--serif); font-size: 16pt; line-height: 1.35; margin-bottom: 4mm; }
.foreword .sig { margin-top: 6mm; }
.foreword .sig img { display: block; width: 58mm; height: auto; }

/* numbers */
.num-grid { display: grid; grid-template-columns: repeat(3, 1fr); border-top: 2pt solid var(--gold); }
.num-card { padding: 4mm 4mm 4mm 0; border-bottom: .5pt solid var(--rule); }
.num-card:not(:nth-child(3n+1)) { padding-left: 4mm; border-left: .5pt solid var(--rule); }
.num-card b { display: block; font-family: var(--serif); font-weight: 400; font-size: 30pt; line-height: 1; color: var(--gold-text); }
.num-card h3 { font-size: 9pt; margin: 2mm 0 1mm; text-transform: uppercase; letter-spacing: .06em; }
.num-card p { font-size: 8.4pt; color: #4A4537; margin: 0; }
.winners { list-style: none; padding: 0; margin: 0; columns: 2; column-gap: 8mm; }
.winners li { display: flex; gap: 3mm; padding: 1.3mm 0; border-bottom: .5pt solid var(--rule); break-inside: avoid; font-size: 8.6pt; }
.wr { font-family: var(--mono); color: var(--gold-text); width: 6mm; }
.wg { flex: 1; } .ww { font-weight: 600; }

/* tables */
table { width: 100%; border-collapse: collapse; font-size: 8.8pt; }
table.narrow { width: 110mm; }
th { text-align: left; font-family: var(--mono); font-weight: 500; font-size: 6.6pt; letter-spacing: .1em; text-transform: uppercase; color: var(--grey); padding: 1.6mm; border-bottom: 1pt solid var(--ink); }
td { padding: 1.5mm 1.6mm; border-bottom: .5pt solid var(--rule); }
td.num, th.num { text-align: right; font-family: var(--mono); font-variant-numeric: tabular-nums; }
td.strong { font-weight: 600; color: var(--ink); }
.bar { display: inline-block; width: 1.2mm; height: 3.6mm; margin-right: 2mm; vertical-align: -.7mm; }
.chart { width: 100%; height: auto; }
.chart .grid { stroke: var(--rule); stroke-width: .5; }
.chart .ax { font-family: var(--mono); font-size: 7px; fill: var(--grey); }
.chart .end { font-family: var(--sans); font-weight: 700; font-size: 7.5px; }

/* races */
.two-races { display: flex; flex-direction: column; gap: 7mm; margin-top: 3mm; }
.race { break-inside: avoid; }
.race-head { display: grid; grid-template-columns: auto 1fr 30mm; gap: 5mm; align-items: end; border-bottom: 2pt solid var(--ink); padding-bottom: 3mm; margin-bottom: 3.5mm; position: relative; }
.race-head::after { content: ""; position: absolute; left: 0; right: 0; bottom: -1.8mm; border-bottom: .6pt solid var(--gold); }
.race-num { font-family: var(--serif); font-size: 44pt; line-height: .8; color: var(--gold); }
.race-title h2 { font-family: var(--serif); font-weight: 400; font-size: 22pt; line-height: 1; margin: 0 0 2mm; }
.race-meta { display: flex; flex-wrap: wrap; gap: 1mm 4mm; font-family: var(--mono); font-size: 7pt; letter-spacing: .06em; text-transform: uppercase; color: var(--grey); }
.outline { width: 30mm; height: 22mm; }
.outline path { fill: none; stroke: var(--ink); stroke-width: 2.4; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.race-body { display: grid; grid-template-columns: 1fr 44mm; gap: 6mm; }
.recap p { font-size: 9.2pt; line-height: 1.55; }
.recap p:first-child::first-letter { font-family: var(--serif); float: left; font-size: 30pt; line-height: .82; padding: 1mm 1.5mm 0 0; color: var(--gold-text); }
.prog { margin: 5mm 0 0; }
.prog img { display: block; width: 30mm; height: auto; box-shadow: 0 1mm 3mm rgba(0,0,0,.18); }
.prog figcaption { margin-top: 1.6mm; font-family: var(--mono); font-size: 6.6pt; letter-spacing: .06em; text-transform: uppercase; color: var(--grey); display: flex; flex-direction: column; }
.prog figcaption b { color: var(--gold-text); font-weight: 600; }
.podium { list-style: none; margin: 0; padding: 0; border-top: 1.4pt solid var(--gold); counter-reset: p; }
.podium li { counter-increment: p; padding: 2mm 0; border-bottom: .5pt solid var(--rule); font-size: 8.4pt; display: flex; gap: 2mm; }
.podium li::before { content: "P" counter(p); font-family: var(--mono); font-weight: 600; color: var(--gold-text); }
.verdict { margin-top: 6mm; display: grid; grid-template-columns: 30mm 1fr; gap: 6mm; background: #FBF5EA; border-top: 2pt solid var(--gold); padding: 5mm 5mm 3mm; }
.v-score b { display: block; font-family: var(--serif); font-weight: 400; font-size: 46pt; line-height: .9; color: var(--gold-text); }
.v-score span { font-family: var(--mono); font-size: 9pt; color: var(--grey); }
.v-tag { font-family: var(--mono); font-weight: 600; font-size: 7pt; letter-spacing: .2em; text-transform: uppercase; color: var(--gold-text); margin-bottom: 2mm; }
.v-lead { font-family: var(--serif); font-size: 13pt; line-height: 1.3; }
.v-body p { font-size: 8.9pt; line-height: 1.55; }

.race-file { margin-top: auto; display: grid; grid-template-columns: 70mm 1fr; gap: 8mm; align-items: center; border-top: .6pt solid var(--gold); padding-top: 5mm; }
.outline-big { width: 70mm; height: 55mm; display: block; }
.outline-big path { fill: none; stroke: var(--ink); stroke-width: 3.2; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.rf-facts dl { margin: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 0 6mm; }
.rf-facts dl div { padding: 2.2mm 0; border-bottom: .5pt solid var(--rule); }
.rf-facts dt { font-family: var(--mono); font-size: 6.4pt; letter-spacing: .1em; text-transform: uppercase; color: var(--grey); }
.rf-facts dd { margin: .6mm 0 0; font-size: 9.2pt; font-weight: 600; }

/* ranked */
.ranked .score { font-family: var(--serif); font-size: 12.5pt; line-height: 1; color: var(--gold-text); }
.ranked td { vertical-align: middle; padding-top: 1.1mm; padding-bottom: 1.1mm; font-size: 8.4pt; }
.ranked .tag { font-size: 7.8pt; line-height: 1.35; }

/* race day */
.rd-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 7mm 9mm; margin-top: 2mm; }
.rd img { display: block; width: 100%; height: auto; border: .5pt solid var(--rule); box-shadow: 0 1.5mm 4mm rgba(0,0,0,.14); }
.rd figcaption { margin-top: 2.5mm; font-size: 9pt; display: flex; gap: 3mm; }
.rd figcaption b { font-family: var(--mono); font-weight: 600; font-size: 7.5pt; letter-spacing: .1em; text-transform: uppercase; color: var(--gold-text); }
.rd-grid .rd { margin: 0; }
.rd-grid { grid-template-columns: repeat(2, 62mm); justify-content: center; }
.rd-grid--many { grid-template-columns: repeat(4, 38mm); gap: 5mm 6mm; }
.rd-grid--many .rd figcaption { flex-direction: column; gap: .6mm; font-size: 7.6pt; margin-top: 1.6mm; }
.rd-grid--many .rd figcaption b { font-size: 6.4pt; }

/* end pages */
.backcover { background: #FBF5EA; justify-content: center; align-items: center; text-align: center; }
.bc-mark img { display: block; width: 34mm; height: 34mm; margin: 0 auto 10mm; }
.bc-title { font-family: var(--serif); font-size: 22pt; }
.bc-url { font-family: var(--mono); font-size: 8pt; letter-spacing: .2em; text-transform: uppercase; color: var(--gold-text); margin-top: 3mm; }
.endpaper { justify-content: center; align-items: center; text-align: center; }
.endpaper .quote { font-family: var(--serif); font-size: 30pt; line-height: 1.15; max-width: 130mm; }
.endpaper .quote em { color: var(--gold-text); }
.ep-mark { margin-bottom: 12mm; }
.ep-sig { width: 62mm; margin-top: 8mm; }
.ep-sig img { display: block; width: 100%; height: auto; }
.ep-car-wrap { width: 132mm; margin-top: 12mm; }
.ep-car { display: block; width: 100%; height: auto; }
.dedication { margin-top: 14mm; max-width: 130mm; }
.dedication p { font-family: var(--serif); font-style: italic; font-size: 17pt; line-height: 1.35; color: var(--gold-text); margin-top: 3mm; }
.ab-notes { display: grid; grid-template-columns: 1fr 1fr; gap: 8mm; margin-top: 12mm; max-width: 176mm; }
.ab-notes p { font-size: 9.6pt; line-height: 1.55; margin-top: 2mm; }
.colophon-lede { font-family: var(--serif); font-size: 15pt; line-height: 1.35; max-width: 150mm; margin-top: 4mm; }
.colophon { margin-top: auto; font-size: 7.6pt; color: var(--grey); line-height: 1.6; max-width: 150mm; }
.colophon b { color: var(--ink); }
"""


def document(pages, year):
    return (f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>The Annual {year} — JP Motorsport Journal</title>'
            f'<link rel="stylesheet" href="{FONTS}"><style>{CSS}</style></head><body>'
            + "".join(pages) + "</body></html>")


# the print edition: pages grow by 0.125 in (3.175 mm) of bleed on every side and every
# margin moves in by the same amount, so the trimmed page matches the A4 book
PRINT_CSS = """
@page { size: 216.408mm 303.276mm; margin: 0; }
.page { width: 216.408mm; height: 303.276mm; padding: 21.175mm 20.175mm 23.175mm; }
.folio { left: 20.175mm; right: 20.175mm; bottom: 16.675mm; }
.cover, .backcover { padding: 0; }
.prog img, .rd img { box-shadow: none; }
.prog img { border: .5pt solid var(--rule); }
"""

# Printers flag see-through images, so the print edition uses copies of the
# gold art flattened onto the colour of the page they sit on, at <= 600 PPI.
PRINT_ASSETS = {  # print copy: (source, page colour, max width px)
    "signature-white.png": ("signature-gold.png", "#FFFFFF", 1200),
    "insignia-white.png": ("insignia-gold.png", "#FFFFFF", 620),
    "insignia-cream.png": ("insignia-gold.png", "#FBF5EA", 680),
    "car-white.png": ("car-gold.png", "#FFFFFF", 2889),
}


# Lulu takes the cover as its own file: one spread, back cover on the left and
# front on the right, no spine (saddle stitch), bleed on the outside edges.
# Spine: Lulu's cover template for the 34-page A4 magazine on 70# paper gives
# 0.134 in. Other page counts fall back to the Book Creation Guide formula
# (pages / 17.48 + 1.524 mm); check them against Lulu's template.
# ANNUAL_SPINE_MM overrides it (0 = saddle stitch, no spine).
# Interior pages are printed at 94%: margins grow from ~17 to ~22 mm inside
# the trim (page numbers ~21 mm) without reflowing any page.
INTERIOR_SCALE = 0.94
LULU_SPINE_MM = {34: 0.134 * 25.4}
SPINE_MM = os.environ.get("ANNUAL_SPINE_MM")


def spread_css(spine):
    # Lulu's A4 template: each half 8.395 in (8.27 trim + 0.125 bleed), 11.94 in tall
    half, H = 213.233, 303.276
    w = 2 * half + spine
    return f"""
@page {{ size: {w:.3f}mm {H}mm; margin: 0; }}
.page.spread {{ width: {w:.3f}mm; height: {H}mm; padding: 0; flex-direction: row; background: #FBF5EA; }}
.spread > .half {{ width: {half}mm; flex: none; height: 100%; display: flex; flex-direction: column; justify-content: center; }}
.spread > .half.back {{ align-items: center; text-align: center; padding-left: 3.175mm; }}
.spread > .spine {{ width: {spine:.3f}mm; flex: none; height: 100%; background: {'#0B0B0C' if spine >= 6 else '#FBF5EA'}; display: flex; align-items: center; justify-content: center; overflow: hidden; }}
.spine span {{ writing-mode: vertical-rl; white-space: nowrap; font-family: 'IBM Plex Mono', monospace; font-size: {min(spine * 0.42, 9):.2f}pt; letter-spacing: .18em; text-transform: uppercase; color: #E9D9AE; }}
/* front: the cover art sits 15 mm inside the trim, well within Lulu's
   safety box (0.5 in from the file edge), on its own cream so the bleed
   and any trim drift stay invisible */
.spread > .half.front {{ background: #FCF4E7; align-items: center; padding-right: 3.175mm; }}
.spread .cover-art {{ width: {half - 3.175 - 2 * 15:.3f}mm; }}
.spread .cover-art img {{ display: block; width: 100%; height: auto; }}
"""


def make_print_assets():
    from PIL import Image
    src_dir = os.path.join(ROOT, "annual", "assets")
    out_dir = os.path.join(src_dir, "print")
    os.makedirs(out_dir, exist_ok=True)
    for name, (src, bg, max_w) in PRINT_ASSETS.items():
        im = Image.open(os.path.join(src_dir, src)).convert("RGBA")
        if im.width > max_w:
            im = im.resize((max_w, round(im.height * max_w / im.width)), Image.LANCZOS)
        flat = Image.new("RGBA", im.size, bg)
        flat.alpha_composite(im)
        flat.convert("RGB").save(os.path.join(out_dir, name), optimize=True)


def make_print_thumbs():
    """Race Day covers at 640 px wide: about 550 PPI as race-page thumbnails,
    under Lulu's 600 PPI ceiling and still over 400 PPI where shown larger."""
    from PIL import Image
    out_dir = os.path.join(ROOT, "annual", "assets", "print", "rd")
    os.makedirs(out_dir, exist_ok=True)
    for src in glob.glob(os.path.join(ROOT, "raceday", "*", "cover.png")):
        im = Image.open(src).convert("RGB")
        if im.width > 640:
            im = im.resize((640, round(im.height * 640 / im.width)), Image.LANCZOS)
        im.save(os.path.join(out_dir, os.path.basename(os.path.dirname(src)) + ".png"), optimize=True)


def print_body(body, cls):
    """Point a page at the flattened print copies of the gold art."""
    ins = "insignia-cream.png" if cls == "backcover" else "insignia-white.png"
    return (body.replace("../assets/signature-gold.png", "../assets/print/signature-white.png")
                .replace("../assets/insignia-gold.png", "../assets/print/" + ins)
                .replace("../assets/car-gold.png", "../assets/print/car-white.png")
                .replace("../../raceday/", "../assets/print/rd/").replace("/cover.png", ".png"))


def render(spec, year, outdir, stem, html_name, extra_css, scale=1.0):
    """Number the pages, write the HTML and render the PDF."""
    toc_at, out = {}, []
    for i, (key, body, cls, section) in enumerate(spec, 1):
        folio = i if section else None
        if key:
            toc_at[key] = i
        out.append(page(body, cls, folio, section or ""))
    docu = document(out, year)
    if extra_css:
        docu = docu.replace("</style>", extra_css + "</style>", 1)
    for k, v in toc_at.items():
        docu = docu.replace(f'data-toc="{k}"></span>', f'data-toc="{k}">{v}</span>')
    hp = os.path.join(outdir, html_name)
    with open(hp, "w", encoding="utf-8") as f:
        f.write(docu)
    pdf = os.path.join(outdir, stem + ".pdf")
    png = os.path.join(outdir, "cover-front.png" if not extra_css else "cover-front-print.png")
    r = subprocess.run(["node", os.path.join(ROOT, "tools", "raceday_render.js"), hp, pdf, png], capture_output=True, text=True)
    if extra_css and os.path.exists(png):
        os.remove(png)  # only the screen edition's thumbnail is kept
    if extra_css and not r.returncode:
        # Chromium rounds the page to whole CSS pixels (216.24 mm for 216.35);
        # set the exact size Lulu expects. The sliver it adds is in the bleed.
        import pypdf
        w, h = (float(v) * 72 / 25.4 for v in re.findall(r"size: ([\d.]+)mm ([\d.]+)mm", extra_css)[-1])
        rd = pypdf.PdfReader(pdf); wr = pypdf.PdfWriter()
        for pg in rd.pages:
            if scale != 1.0:
                # shrink the whole page about its centre: identical layout,
                # with wider margins all round (no full-bleed art inside)
                ow, oh = float(pg.mediabox.width), float(pg.mediabox.height)
                pg.add_transformation(pypdf.Transformation().scale(scale).translate(
                    (w - ow * scale) / 2, (h - oh * scale) / 2))
            pg.mediabox = pypdf.generic.RectangleObject([0, 0, w, h])
            pg.cropbox = pg.mediabox
            wr.add_page(pg)
        with open(pdf, "wb") as f:
            wr.write(f)
    print(r.stdout.strip()); print(r.stderr.strip()[-2000:])
    print(f"{len(spec)} pages -> {pdf}")
    return r


def main(year, f1c):
    year = int(year)
    c = load_content(year, f1c)
    spec = build_pages(c, year)
    # end pages: JP's own cover line, then the colophon
    # end pages: JP's own cover line with his insignia in gold, then the colophon
    spec.append(("", '<div class="ep-mark"><img src="../assets/insignia-gold.png" alt="" style="width:30mm;height:30mm"></div>'
                     '<div class="quote">Cheers to the first year of <em>many</em>.</div>'
                     '<div class="ep-sig"><img src="../assets/signature-gold.png" alt="JP\u2019s signature"></div>'
                     '<div class="ep-car-wrap"><img class="ep-car" src="../assets/car-gold.png" alt=""></div>', "endpaper", None))
    bv = c["book_verdict_rounds"]
    origin = (f"Every recap in this book was first published on the website during the {year} season, as were JP&rsquo;s Verdicts "
              f"from Round {max(bv) + 1} onward. The Verdicts for Rounds {min(bv)}&ndash;{max(bv)} were written for this book."
              if bv else f"Every recap and Verdict in this book was first published on the website during the {year} season.")
    rd = [json.load(open(f, encoding="utf-8")) for f in glob.glob(os.path.join(ROOT, "raceday", f"{year}-*", "edition.json"))]
    rd = [d for d in rd if d.get("season") == year]
    n_annual = sum(1 for d in rd if d.get("series") == "annual")
    live = sorted(d["round"] for d in rd if d.get("series") != "annual")
    live_txt = ", ".join(str(r) for r in live[:-1]) + f" and {live[-1]}" if len(live) > 1 else "".join(map(str, live))
    rd_txt = (f'<p><b>The Race Day programmes.</b> The live programme was published after qualifying for Rounds {live_txt}. '
              f'The other {num_word(n_annual).lower()} were made in December {year} for this book, using only what was known on race morning, '
              f'and are marked Annual edition. Every figure in them carries a label: verified, measured, estimate or analysis.</p>'
              if rd else "")
    colophon = (f'<div class="kicker">The Annual · {year}</div><h1 class="ph">About this book</h1>'
                f'<div class="colophon-lede"><p>The Annual is JP Motorsport Journal&rsquo;s record of the {year} Formula 1 season: '
                f'every race, every Verdict and both championships, collected in one place.</p></div>'
                f'<div class="dedication"><div class="kicker">Dedication</div>'
                f'<p>To all the readers and viewers who have supported JP Motorsport Journal in its first year as a publication.</p></div>'
                f'<div class="ab-notes"><div><div class="kicker">Thanks</div>'
                f'<p>Thank you to F1 Unchained, f1db and the many other publications whose reporting and data helped make this book possible.</p></div>'
                f'<div><div class="kicker">Looking ahead to {year + 1}</div>'
                f'<p>In {year + 1} we plan to take the reader&rsquo;s experience to another level: building on the successes of our first year, '
                f'and learning from what we did not get right.</p></div></div>'
                f'<div class="colophon"><p><b>JP Motorsport Journal</b>. {origin} Read more at jpmotorsportjournal.com.</p>'
                f'{rd_txt}'
                f'<p><b>Data.</b> Results, standings and driver statistics from f1db (github.com/f1db/f1db), licensed CC BY 4.0. '
                f'Circuit outlines from f1-circuits by Tomislav Bacinger (MIT), drawn only where they match the official lap length. '
                f'Tyre, strategy and aero facts in the programmes are credited to their sources on each programme&rsquo;s last page.</p>'
                f'<p><b>Type and art.</b> Set in DM Serif Display, Manrope and IBM Plex Mono. Car silhouette on the closing page from Vecteezy (vecteezy.com), used under its free licence.</p>'
                f'<p>&copy; {year} JP Motorsport Journal. Not affiliated with Formula 1, the FIA or any team.</p></div>')
    spec.append(("", colophon, "", "About this book"))
    base = list(spec)
    while len(spec) % 4:
        spec.insert(-1, ("", "", "blank", None))
    outdir = os.path.join(ROOT, "annual", str(year))
    os.makedirs(outdir, exist_ok=True)
    r = render(spec, year, outdir, f"JP-Motorsport-Journal-The-Annual-{year}", "annual.html", "")

    # print edition: bleed on every side, About this book moved inside,
    # and a back cover, keeping the page count a multiple of four for stapling
    back_body = ('<div class="bc-mark"><img src="../assets/insignia-gold.png" alt=""></div>'
                 f'<div class="bc-title">The Annual &middot; {year}</div>'
                 '<div class="bc-url">jpmotorsportjournal.com</div>')
    pspec = base + [("", back_body, "backcover", None)]
    while len(pspec) % 4:
        pspec.insert(-2, ("", "", "blank", None))
    make_print_assets()
    make_print_thumbs()
    pspec = [(k, print_body(b, c), c, sec) for k, b, c, sec in pspec]
    rp = render(pspec, year, outdir, f"JP-Motorsport-Journal-The-Annual-{year}-PRINT", "annual-print.html", PRINT_CSS)

    # Lulu: the interior without the covers, and the cover as one spread
    # paperback: no blank pages; the closing page and About this book face
    # each other, and an odd count gets one blank at the very end
    inner = [p for p in base if p[2] != "cover"]
    if len(inner) % 2:
        inner.append(("", "", "blank", None))
    inner = [(k, print_body(b, c), c, sec) for k, b, c, sec in inner]
    ri = render(inner, year, outdir, f"JP-Motorsport-Journal-The-Annual-{year}-PRINT-interior", "annual-print-interior.html", PRINT_CSS, scale=INTERIOR_SCALE)
    front = base[0][1]
    # spine text only where Lulu allows it (wide enough to read)
    spine = float(SPINE_MM) if SPINE_MM is not None else LULU_SPINE_MM.get(len(inner), round(len(inner) / 17.48 + 1.524, 3))
    spine_html = ""
    if spine:
        label = f"JP Motorsport Journal &middot; The Annual {year}" if spine >= 6 else ""
        spine_html = f'<div class="spine"><span>{label}</span></div>'
    spread = [("", f'<div class="half back">{print_body(back_body, "backcover")}</div>{spine_html}<div class="half front">{front}</div>', "spread", None)]
    rc = render(spread, year, outdir, f"JP-Motorsport-Journal-The-Annual-{year}-PRINT-cover", "annual-print-cover.html", PRINT_CSS + spread_css(spine))
    rp = next((x for x in (rp, ri, rc) if x.returncode), rp)
    r = r if r.returncode else rp
    missing = [r["gp"] for r in c["races"] if not r["outline"]]
    if missing:
        print("No outline drawn (none matching the official length):", ", ".join(missing))
    if r.returncode:
        sys.exit(r.returncode)


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
