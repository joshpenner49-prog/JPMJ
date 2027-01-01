#!/usr/bin/env python3
"""
Write the 3D circuit guide pages from data/circuit-guides.json and the built
data/circuit3d/<id>.json files:

  circuit-guide-<slug>.html   one page per built circuit (tools/circuit-guide-template.html)
  circuit-guides.html         the hub listing them, with each outline drawn

  python3 tools/build_circuit_guides.py

Every fact on a page comes from the data files. Hand-written text (lede, intro,
JP's corner notes) is used only where circuit-guides.json has it; otherwise the
page says only what the data says. Pages stay noindex until 'live': true is set
for that circuit (JP's call).
"""
import html, json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NOINDEX = '<meta name="robots" content="noindex">'
SEASON = None


def load():
    g = json.load(open(os.path.join(ROOT, "data", "circuit-guides.json"), encoding="utf-8"))["circuits"]
    out = []
    for cid, cfg in g.items():
        path = os.path.join(ROOT, "data", "circuit3d", f"{cid}.json")
        if not os.path.exists(path) or "slug" not in cfg:
            continue
        out.append((cid, cfg, json.load(open(path, encoding="utf-8"))))
    # in the order of the newest season on file; circuits not on it go last
    seasons = sorted(f for f in os.listdir(os.path.join(ROOT, "data")) if re.fullmatch(r"season-\d{4}\.json", f))
    cal = {}
    if seasons:
        sz = json.load(open(os.path.join(ROOT, "data", seasons[-1]), encoding="utf-8"))
        cal = {e["slug"]: (sz["season"], e["round"]) for e in sz["events"] if e["round"]}
        global SEASON
        SEASON = sz["season"]
    for cid, cfg, d in out:
        d["_cal"] = cal.get(cfg.get("f1_event"))
    return sorted(out, key=lambda x: (x[2]["_cal"] is None, x[2]["_cal"] or (0, 0), x[2]["f1db"]["season"], x[2]["f1db"]["round"]))


def about(cfg, d):
    f = d["f1db"]
    off = abs(d["outline_length_m"] / 1000 - f["length_km"]) / f["length_km"] * 100
    height = d["elev_max"] - d["elev_min"]
    parts = [f"The track is the real outline, which measures within {max(off, 0.1):.1f}% of the official {f['length_km']:.3f} km lap."]
    if d.get("elevation") is False:
        parts.append("There is no public satellite elevation data for this country, so the track is drawn flat and has no height profile.")
    else:
        parts.append("Heights come from 30 m satellite data that includes trees and buildings, smoothed along the track, so treat them as approximate"
                     + (": the circuit is close to flat, which is why the Height button can exaggerate them ten times." if height < 15 else "."))
    if d.get("water"):
        parts.append("Water is drawn from the same satellite data.")
    if d.get("numbering_checked"):
        src = "the FIA's circuit map and F1's timing data" if "FIA" in str(d["numbering_checked"]) else "F1's own timing data"
        parts.append(f"The corner numbers come from {src}.")
    else:
        parts.append("The corner numbers have not been checked against an official map yet.")
    parts.append("The ground around the track is shaped from the track's own heights rather than surveyed, and the 14 m track width, kerbs, verges, barriers and the Halo in the onboard view are drawn for feel. The ride's pace is illustrative, not real lap speed.")
    return " ".join(parts)


def onboard(cid, short, d):
    """JP's recorded lap for this circuit, when data/onboard/<id>.json exists."""
    path = os.path.join(ROOT, "data", "onboard", cid + ".json")
    if not os.path.exists(path):
        return "", ""
    ob = json.load(open(path, encoding="utf-8"))
    labels = [c.get("label") or str(c["n"]) for c in d["corners"]]
    bad = [k for k in ob["corners"] if k not in labels]
    if bad:
        raise SystemExit(f"{cid}: onboard corners not on this circuit: {bad}")
    gears = ob.get("gears", {})
    badg = [k for k, g in gears.items() if k not in labels or not (isinstance(g, int) and 1 <= g <= 8)]
    if badg:
        raise SystemExit(f"{cid}: onboard gears must be 1-8 for corners on this circuit: {badg}")
    times = [ob["line"][0]] + [ob["corners"][k] for k in labels if k in ob["corners"]] + [ob["line"][1]]
    if times != sorted(times):
        raise SystemExit(f"{cid}: onboard times must run in lap order, line to line")
    v = ob["video"]
    if v.get("youtube"):
        if not re.fullmatch(r"[A-Za-z0-9_-]{11}", v["youtube"]):
            raise SystemExit(f"{cid}: onboard YouTube id looks wrong: {v['youtube']}")
    elif v.get("hls"):
        # streamed in small pieces (Netlify: single files over ~10 MB can stall a drag-and-drop deploy)
        pl = os.path.join(ROOT, v["hls"])
        if not os.path.exists(pl):
            raise SystemExit(f"{cid}: onboard stream missing: {v['hls']}")
        base = os.path.dirname(pl)
        parts = [ln.strip() for ln in open(pl) if ln.strip() and not ln.startswith("#")]
        parts += re.findall(r'URI="([^"]+)"', open(pl).read())
        for part in parts:
            fp = os.path.join(base, part)
            if not os.path.exists(fp):
                raise SystemExit(f"{cid}: onboard stream piece missing: {part}")
            if os.path.getsize(fp) > 8_000_000:
                raise SystemExit(f"{cid}: onboard stream piece over 8 MB: {part}")
    elif not os.path.exists(os.path.join(ROOT, v["src"])):
        raise SystemExit(f"{cid}: onboard video missing: {v['src']}")
    if v.get("poster") and not os.path.exists(os.path.join(ROOT, v["poster"])):
        raise SystemExit(f"{cid}: onboard poster missing: {v['poster']}")
    e = lambda v: html.escape(str(v))
    poster = f' poster="{e(ob["video"]["poster"])}"' if ob["video"].get("poster") else ""
    how = " · ".join(e(ob[k]) for k in ("mode", "camera") if ob.get(k))
    if v.get("youtube"):
        # nothing loads from YouTube until the visitor presses play
        player = (f'        <div class="cg-ob-video cg-ob-yt" data-yt="{e(v["youtube"])}">\n'
                  f'          <button type="button" class="cg-ob-ytgo"><b>&#9654;</b> Play the onboard lap<span>Plays from YouTube when you press play</span></button>\n'
                  f'        </div>')
    elif v.get("hls"):
        player = (f'        <video class="cg-ob-video" controls playsinline preload="none"{poster} data-hls="{e(v["hls"])}"></video>')
    else:
        player = (f'        <video class="cg-ob-video" controls playsinline preload="metadata"{poster}>\n'
                  f'          <source src="{e(v["src"])}" type="video/mp4">\n        </video>')
    gear_note = " Gears are the ones JP used on this lap; speed type follows the gear (2nd&ndash;3rd low, 4th&ndash;5th medium, 6th and up high)." if gears else ""
    # The block is in the page from the start (it used to arrive hidden and pop in once the
    # script ran, pushing the whole guide down). Without JavaScript it stays out of the way;
    # the empty .cg-pw-slot holds the pit wall's space until js/onboard-pitwall.js fills it.
    block = f'''    <noscript><style>.cg-ob {{ display: none; }}</style></noscript>
    <div class="cg-ob" id="onboard" data-onboard="data/onboard/{cid}.json">
      <div class="cg-ob-head">
        <span class="cat-label">Onboard lap</span>
        <h2 class="cg-ob-h">A lap of {e(short)}</h2>
        <p class="meta-mono">Driven and recorded by JP in {e(ob["game"])}{" · " + how if how else ""}</p>
      </div>
      <div class="cg-ob-stage">
{player}
        <div class="cg-ob-card" hidden>
          <span class="cat-label">Corner</span>
          <div class="cg-turn"><span class="cg-turn-num">Turn <b class="cg-ob-n"></b></span><span class="cg-turn-name cg-ob-name" hidden></span><span class="cg-ob-dir"></span></div>
          <p class="cg-ob-gear" hidden></p>
          <p class="cg-ob-note" hidden></p>
          <button type="button" class="btn btn--red">&#9654; Continue</button>
        </div>
        <button type="button" class="cg-ob-again btn btn--red" hidden>&#8635; Watch again</button>
      </div>
      <div class="cg-pw-slot" aria-hidden="true"></div>
      <div class="cg-ob-bar">
        <label class="cg-ob-toggle"><input type="checkbox" class="cg-ob-stop"> Stop at each corner</label>
        <div class="cg-ob-chips" role="group" aria-label="Play from a corner"></div>
      </div>
      <p class="cg-ob-legal">Recorded in {e(ob["game"])}. Game footage; not affiliated with or endorsed by Electronic Arts, Codemasters or Formula 1.{gear_note}</p>
    </div>
'''
    return block, '<script src="js/onboard.js" defer></script>\n<script src="js/onboard-pitwall.js" defer></script>\n'


def page(tpl, cid, cfg, d):
    f = d["f1db"]
    short = cfg["short"]
    vals = {
        "ID": cid, "SHORT": short, "NAME": d["name"], "CORNERS": str(len(d["corners"])),
        "LENGTH": f"{f['length_km']:.3f}", "LAPS": str(f["laps"]), "SEASON": str(f["season"]),
        "HEIGHT": f"About {round(d['elev_max'] - d['elev_min'])} m" if d.get("elevation") is not False else "No data",
        "EYEBROW": "" if cfg.get("live") else "Prototype",
        # the coming season's round when the circuit is on it; otherwise when it was last raced
        "LEDE": cfg.get("lede") or ((f"{d['place']}, Round {d['_cal'][1]} of the {d['_cal'][0]} season. " if d.get("_cal")
                                     else f"{d['place']}. Last raced in {f['season']}. ")
                                    + ("Spin the real circuit, pick any corner, or ride JP's onboard lap."
                                       if os.path.exists(os.path.join(ROOT, "data", "onboard", cid + ".json"))
                                       else "Spin the real circuit, fly to any corner, or ride a lap from the cockpit's point of view.")),
        "INTRO": cfg.get("intro") or f"{len(d['corners'])} corners over {f['length_km']:.3f} km. Pick a corner to fly to it, or ride the lap.",
        "ABOUT": "<b>About this guide.</b> " + about(cfg, d),
        "ROBOTS": "" if cfg.get("live") else NOINDEX,
    }
    ob_html, ob_js = onboard(cid, short, d)
    out = tpl.replace("{{ONBOARD}}", ob_html).replace("{{ONBOARD_JS}}", ob_js)
    for k, v in vals.items():
        safe = v if k in ("ABOUT", "ROBOTS") else html.escape(v, quote=False).replace('"', "&quot;")
        out = out.replace("{{" + k + "}}", safe)
    out = out.replace("3D Circuit Guide · </div>", "3D Circuit Guide</div>")
    left = re.findall(r"\{\{[A-Z]+\}\}", out)
    if left:
        raise SystemExit(f"{cid}: unfilled {left}")
    return out


def thumb(d, step=3):
    pts = d["points"][::step]  # every 30 m is plenty for a thumbnail
    xs = [p[0] for p in pts]; ys = [-p[1] for p in pts]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys); pad = 60
    path = "M" + " L".join(f"{x:.0f} {y:.0f}" for x, y in zip(xs, ys)) + " Z"
    return (f'<svg viewBox="{x0 - pad:.0f} {y0 - pad:.0f} {x1 - x0 + 2 * pad:.0f} {y1 - y0 + 2 * pad:.0f}" aria-hidden="true">'
            f'<path d="{path}"/></svg>')


def cal_label(d):
    if d.get("_cal"):
        return f"Round {d['_cal'][1]} · {d['_cal'][0]}"
    return f"Not on the {SEASON} calendar · last raced {d['f1db']['season']}"


def hub(tpl, items):
    cards = []
    for cid, cfg, d in items:
        f = d["f1db"]
        cards.append(
            f'<li><a class="cgh-card" href="circuit-guide-{cfg["slug"]}.html">{thumb(d)}'
            f'<span class="cgh-round meta-mono">{cal_label(d)}</span>'
            f'<span class="cgh-name">{html.escape(cfg["short"])}</span>'
            f'<span class="cgh-meta meta-mono">{f["length_km"]:.3f} km · {len(d["corners"])} corners · '
            f'{round(d["elev_max"] - d["elev_min"])} m height range</span></a></li>')
    head = tpl[:tpl.index("<main")]
    foot = tpl[tpl.index("</main>"):].replace("{{ONBOARD_JS}}", "")
    head = (head.replace("{{SHORT}} 3D Circuit Guide", "3D Circuit Guides")
                .replace("{{SHORT}} in 3D: spin the real circuit, fly to every corner and ride the lap. A JP Motorsport Journal circuit guide.",
                         "Formula 1 circuits in 3D: spin each real track, fly to every corner and ride the lap.")
                .replace("{{ROBOTS}}", "" if all(c.get("live") for _, c, _ in items) else NOINDEX))
    body = f'''<main id="main" tabindex="-1">
  <section class="hero wrap cg-hero" style="grid-template-columns: 1fr; padding-bottom: 20px;">
    <div>
      <div class="hero-eyebrow">3D Circuit Guides</div>
      <h1>The circuits in 3D</h1>
      <span class="rw-rule" aria-hidden="true"></span>
      <p class="lede">Spin each real track, fly to any corner, and ride the lap. Built from the real circuit outlines, satellite elevation and F1's official corner numbering.</p>
    </div>
  </section>
  <section class="wrap cgh" aria-label="Circuit guides">
    <ul class="cgh-grid">
      {"".join(cards)}
    </ul>
  </section>
'''
    return head + body + foot


def main():
    tpl = open(os.path.join(ROOT, "tools", "circuit-guide-template.html"), encoding="utf-8").read()
    items = load()
    for cid, cfg, d in items:
        p = os.path.join(ROOT, f"circuit-guide-{cfg['slug']}.html")
        with open(p, "w", encoding="utf-8") as f:
            f.write(page(tpl, cid, cfg, d))
        print(f"wrote {os.path.relpath(p, ROOT)} ({len(d['corners'])} corners{'' if cfg.get('live') else ', noindex'})")
    with open(os.path.join(ROOT, "circuit-guides.html"), "w", encoding="utf-8") as f:
        f.write(hub(tpl, items))
    print(f"wrote circuit-guides.html ({len(items)} guides)")


if __name__ == "__main__":
    main()
