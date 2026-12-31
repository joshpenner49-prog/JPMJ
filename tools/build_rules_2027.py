#!/usr/bin/env python3
"""Build rules-2027.html: what changes in the F1 rules for 2027, with graphics.

Every number comes from the FIA 2027 F1 Regulations (Section C Technical, Issue 05,
and Section B Sporting, Issue 02, both 10 December 2026), compared with the 2026
Regulations (Section C Issue 21, Section B Issue 09), or from formula1.com reports of
the F1 Commission and World Motor Sport Council. Sources are listed on the page.
The page shell (head, menu, footer) is copied from about.html so it matches the site.

  python3 tools/build_rules_2027.py
"""
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = "rules-2027.html"
TITLE = "The 2027 F1 rules, explained — JP Motorsport Journal"
DESC = ("What changes in Formula 1 for 2027: more fuel energy for the engine, a simpler cap on "
        "electric power, a bigger battery window, shorter races, faster active aero and four days of testing.")

INK, MUTED, GOLD, RED, RULE = "#ECE8E1", "#A29E97", "#d9b26a", "#E0485C", "#3a3b3f"


# ------------------------------------------------------------------ graphics
def deploy_chart():
    """Most electric (MGU-K) power allowed to drive the car.
    2026 C5.2.8 i/ii: up to 350 kW (C5.2.7 cap) whether Overtake is on or off; Overtake keeps it to a higher speed.
    2027 C5.2.8 i/ii: 300 kW normally, 350 kW with Overtake."""
    W, H, L = 460, 250, 10
    base, top = 196, 26
    Y = lambda kw: base - (base - top) * kw / 400
    groups = [("Normal", 350, 300), ("Overtake on", 350, 350)]
    g = [f'<line x1="{L}" x2="{W-10}" y1="{base}" y2="{base}" stroke="{RULE}" stroke-width="2"/>']
    gw = (W - L - 10) / 2
    for i, (lab, v26, v27) in enumerate(groups):
        x0 = L + i * gw + 22
        for j, (yr, v, col) in enumerate((("2026", v26, MUTED), ("2027", v27, GOLD))):
            x = x0 + j * 96
            g.append(f'<rect x="{x}" y="{Y(v):.1f}" width="80" height="{base-Y(v):.1f}" fill="{col}" opacity="{.6 if j == 0 else 1}"/>'
                     f'<text class="val" x="{x+40}" y="{Y(v)-10:.1f}" text-anchor="middle" fill="{col}">{v}</text>'
                     f'<text x="{x+40}" y="{base+20}" text-anchor="middle" fill="{col}">{yr}</text>')
        g.append(f'<text class="lab" x="{x0+88}" y="{base+46}" text-anchor="middle" fill="{INK}">{lab}</text>')
    return (f'<svg class="rg-svg" viewBox="0 0 {W} {H}" role="img" aria-label="Most electric power to drive the car, in kW: '
            f'normal running 350 in 2026 and 300 in 2027; with Overtake 350 in both years">{"".join(g)}</svg>')


def bars(title, unit, rows, top, fmt="{:g}"):
    """Horizontal step bars, e.g. 2026 / 2027 / 2028. rows = [(label, value, highlight)]"""
    W, rowh, L = 360, 46, 52
    H = rowh * len(rows) + 4
    g = []
    for i, (lab, val, hi) in enumerate(rows):
        y = 4 + i * rowh
        w = (W - L - 104) * val / top
        col = GOLD if hi == 1 else (INK if hi == 0 else "#6f6a62")
        g.append(f'<text class="lab" x="0" y="{y+24}" fill="{col}">{lab}</text>'
                 f'<rect x="{L}" y="{y+6}" width="{w:.1f}" height="26" fill="{col}" opacity="{1 if hi != 2 else .55}"/>'
                 f'<text class="val" x="{L+w+10:.1f}" y="{y+27}" fill="{col}">{fmt.format(val)}<tspan class="u"> {unit}</tspan></text>')
    return f'<svg class="rg-svg" viewBox="0 0 {W} {H}" role="img" aria-label="{title}">{"".join(g)}</svg>'


def battery():
    out = []
    for yr, mj, hi in (("2026", 4.0, 0), ("2027", 4.5, 1), ("2028", 5.0, 2)):
        pct = mj / 5.0 * 100
        out.append(f'<div class="rg-bat{" is-on" if hi == 1 else ""}{" is-next" if hi == 2 else ""}">'
                   f'<div class="rg-bat-cell"><i style="height:{pct:.0f}%"></i></div>'
                   f'<b>{mj:.1f} MJ</b><span>{yr}</span></div>')
    return '<div class="rg-bats" role="img" aria-label="Usable battery window: 4.0 MJ in 2026, 4.5 MJ in 2027, 5.0 MJ in 2028">' + "".join(out) + "</div>"


def wings():
    """Side view of a wing: main plane plus two flaps. Corner Mode steep, Straight Mode flat."""
    import math

    def wing(x0, flat, col):
        y0 = 92
        parts = [f'<path d="M{x0} {y0} q70 -12 140 -4 l0 8 q-70 -3 -140 8z" fill="{INK}"/>']
        x, y = x0 + 136, y0 - 6
        for length, ang in ((74, 6 if flat else 26), (56, 10 if flat else 48)):
            parts.append(f'<rect x="0" y="-4.5" width="{length}" height="9" rx="4.5" fill="{col}" '
                         f'transform="translate({x:.1f} {y:.1f}) rotate({-ang})"/>')
            x += (length - 8) * math.cos(math.radians(ang))
            y -= (length - 8) * math.sin(math.radians(ang)) + 3
        return "".join(parts)
    return (f'<svg class="rg-svg" viewBox="0 0 640 150" role="img" aria-label="Wing flaps: steep in Corner Mode, flat in Straight Mode">'
            f'{wing(14, False, MUTED)}<text class="lab" x="14" y="136" fill="{INK}">Corner Mode · more grip</text>'
            f'<text class="val" x="320" y="80" fill="{GOLD}" text-anchor="middle">→</text>'
            f'{wing(370, True, GOLD)}<text class="lab" x="370" y="136" fill="{GOLD}">Straight Mode · less drag</text>'
            f'</svg><div class="rg-switch"><span>Time allowed to switch</span><b class="is-old">0.4 s</b><b>0.3 s</b></div>')


def distance():
    return bars("Race distance: 305 km in 2026, 290 km in 2027", "km", [("2026", 305, 0), ("2027", 290, 1)], 305)


def testing():
    def row(n, lab, on):
        cells = "".join(f'<i class="{"is-on" if on else ""}">Day {k+1}</i>' for k in range(n))
        return f'<div class="rg-days"><span>{lab}</span>{cells}</div>'
    return row(3, "2026", False) + row(4, "2027", True)


# ------------------------------------------------------------------ page
def body():
    return f'''  <article class="rg wrap" aria-labelledby="rg-h">
    <div class="rg-kicker">The rules · 2027</div>
    <h1 id="rg-h">What changes in 2027</h1>
    <p class="rg-lede">2026 brought all-new cars and engines. For 2027 the FIA keeps that formula, but rebalances
      the power unit towards the engine and away from the battery, shortens the races and tidies up the rest.
      Here is every change that matters, and what stays the same.</p>

    <nav class="rg-toc" aria-label="On this page">
      <a href="#power">Power unit</a><a href="#aero">Aero</a><a href="#race">Race weekend</a><a href="#same">What stays</a><a href="#next">2028</a><a href="#sources">Sources</a>
    </nav>

    <section class="rg-sec" id="power" aria-labelledby="power-h">
      <h2 id="power-h"><span>01</span>Power unit: more engine, less battery</h2>
      <p>The 2026 cars ask a lot of the battery, and drivers spent much of the lap managing energy.
        F1 says the 2027 package is meant to address "energy management and fuel energy flow" and to
        "make Qualifying more flat-out". In May the FIA described the aim as roughly 50 kW more from the
        engine and 50 kW less from the battery. Here is how the final rules do it.</p>

      <div class="rg-card">
        <h3>The engine gets more fuel energy</h3>
        <p>The fuel energy the engine may burn rises by 5%, so it can make more power. It goes up again in 2028.</p>
        <div class="rg-half">{bars("Maximum fuel energy flow: 3000 MJ/h in 2026, 3150 in 2027, 3400 in 2028", "MJ/h",
              [("2026", 3000, 0), ("2027", 3150, 1), ("2028", 3400, 2)], 3400)}</div>
        <p class="rg-note">Maximum fuel energy flow, Article C5.2.3. 2028 is already approved.</p>
      </div>

      <div class="rg-card">
        <h3>A new cap on electric power</h3>
        <p>In 2026 the electric motor could give up to 350 kW in normal running, and Overtake, the boost a driver
          gets when close to the car ahead, mainly let it keep that power to a higher top speed. For 2027 the normal limit
          drops to <b>300 kW</b> while Overtake stays at <b>350 kW</b>, so the boost becomes a clear 50 kW step.
          As before, electric power fades away at very high speed; for 2027 those speed curves sit in a separate
          FIA document rather than the rulebook. On some sectors the FIA names at each circuit, a lower 250 kW
          limit can apply.</p>
        <div class="rg-half">{deploy_chart()}</div>
        <p class="rg-note">Most electric power to drive the car, in kW. Articles C5.2.7 and C5.2.8.</p>
      </div>

      <div class="rg-grid">
        <div class="rg-card">
          <h3>A bigger battery window</h3>
          <p>The battery can swing through more charge between full and empty, so there is more energy to play with each lap.</p>
          {battery()}
          <p class="rg-note">Usable state-of-charge window, Article C5.2.9. 2028 is already approved.</p>
        </div>
        <div class="rg-card">
          <h3>More headroom for the motor</h3>
          <p>The motor's absolute limit rises from <b>350 kW to 375 kW</b> (400 kW in 2028). Power to drive the car is still
            capped at 350 kW, which means the extra headroom can only be used when recovering energy. The 8.5 MJ limit on energy recovered per lap stays.</p>
          {bars("Absolute MGU-K power: 350 kW in 2026, 375 in 2027, 400 in 2028", "kW",
                [("2026", 350, 0), ("2027", 375, 1), ("2028", 400, 2)], 400)}
          <p class="rg-note">Articles C5.2.7 and C5.2.10.</p>
        </div>
      </div>
    </section>

    <section class="rg-sec" id="aero" aria-labelledby="aero-h">
      <h2 id="aero-h"><span>02</span>Aero: same idea, quicker wings</h2>
      <p>Active aerodynamics stays. On the straights the front and rear wings flatten into <b>Straight Mode</b>
        to cut drag, and they go back to <b>Corner Mode</b> for grip in the corners. For 2027 both wings must make the
        switch in 0.3 seconds instead of 0.4. Otherwise the aero changes are small details, such as how the front
        wing is mounted and bits of floor bodywork, rather than a new concept.</p>
      <div class="rg-card">{wings()}<p class="rg-note">Mode switching time, Articles C3.10 (front wing) and C3.11 (rear wing). Drawing simplified.</p></div>
    </section>

    <section class="rg-sec" id="race" aria-labelledby="race-h">
      <h2 id="race-h"><span>03</span>Race weekend</h2>
      <div class="rg-grid">
        <div class="rg-card">
          <h3>Shorter races</h3>
          <p>In line with the higher fuel flow, Grands Prix get shorter: the fewest laps that make more than 290 km, down from 305 km.
            F1 says that is two or three laps fewer. Monaco stays at 260 km.</p>
          {distance()}
          <p class="rg-note">Article B2.5.2.</p>
        </div>
        <div class="rg-card">
          <h3>Rain-hit races</h3>
          <p>The two-hour limit on racing stays. The old cap of three hours from start to finish, stoppages included,
            goes. Instead each race has a fixed <b>cut-off time</b>, which F1 says gives fans the best chance of
            seeing a full race when there are disruptions. Interrupted practice sessions can also be extended more easily.</p>
          <div class="rg-time" role="img" aria-label="Two hours of racing, and a fixed cut-off time in place of the three-hour cap">
            <div><span>Racing</span><b>2 h</b></div><div class="is-old"><span>3-hour cap</span><b>Gone</b></div><div class="is-on"><span>New</span><b>Cut-off time</b></div>
          </div>
          <p class="rg-note">Article B2.5.3, and the F1 Commission, 21 September 2026.</p>
        </div>
        <div class="rg-card">
          <h3>One more day of testing</h3>
          <p>Pre-season testing goes from three days to four, which F1 puts down to how complex these cars are.</p>
          {testing()}
          <p class="rg-note">World Motor Sport Council, 23 June 2026.</p>
        </div>
        <div class="rg-card">
          <h3>Gearboxes</h3>
          <p>Gearbox homologation, the rule that locks a gearbox design in place, is removed for 2027.
            F1 says this preserves suppliers' freedom to develop them.</p>
          <p class="rg-note">F1 Commission, 21 September 2026.</p>
        </div>
      </div>
    </section>

    <section class="rg-sec" id="same" aria-labelledby="same-h">
      <h2 id="same-h"><span>04</span>What stays the same</h2>
      <ul class="rg-same">
        <li><b>724 kg</b><span>Minimum weight before tyres (726 kg in qualifying)</span></li>
        <li><b>3400 mm</b><span>Maximum wheelbase</span></li>
        <li><b>Active aero</b><span>Corner Mode and Straight Mode on both wings</span></li>
        <li><b>Overtake</b><span>Extra electric power when close to the car ahead</span></li>
        <li><b>Sustainable fuel</b><span>Fuel made only from advanced sustainable components</span></li>
        <li><b>8.5 MJ</b><span>Most energy the battery can recover per lap</span></li>
      </ul>
    </section>

    <section class="rg-sec" id="next" aria-labelledby="next-h">
      <h2 id="next-h"><span>05</span>Already set for 2028</h2>
      <p>The second step of the rebalance is already in the rulebook: fuel energy flow rises to 3400 MJ/h, the motor's
        absolute limit to 400 kW and the battery window to 5.0 MJ, with turbochargers allowed a little more boost.</p>
    </section>

    <section class="rg-sec rg-src" id="sources" aria-labelledby="src-h">
      <h2 id="src-h">Sources</h2>
      <ul>
        <li><a href="https://www.fia.com/system/files/documents/fia_2027_f1_regulations_-_section_c_technical_-_iss_05_-_2026-12-10.pdf" rel="noopener">FIA 2027 F1 Regulations, Section C (Technical), Issue 05, 10 December 2026</a></li>
        <li><a href="https://www.fia.com/system/files/documents/fia_2027_f1_regulations_-_section_b_sporting_-_iss_02_-_2026-12-10.pdf" rel="noopener">FIA 2027 F1 Regulations, Section B (Sporting), Issue 02, 10 December 2026</a></li>
        <li><a href="https://www.fia.com/system/files/documents/fia_2026_f1_regulations_-_section_c_technical_-_iss_21_-_2026-10-19.pdf" rel="noopener">FIA 2026 F1 Regulations, Section C (Technical), Issue 21</a>, for the 2026 figures</li>
        <li><a href="https://www.formula1.com/en/latest/article/proposals-agreed-in-principle-for-further-evolutionary-changes-to-2026-regulations.2nNLMoEsoD8JYt9rb8zcJB" rel="noopener">Formula 1: proposals agreed in principle (8 May 2026)</a></li>
        <li><a href="https://www.formula1.com/en/latest/article/agreement-reached-on-proposed-f1-regulatory-changes-for-2027-and-2028.dlv3dZcWoXsXGbhw2WWyb" rel="noopener">Formula 1: agreement reached on changes for 2027 and 2028 (10 June 2026)</a></li>
        <li><a href="https://www.formula1.com/en/latest/article/various-2027-regulation-tweaks-agreed-during-latest-f1-commission-meeting.4eu25WswZmTMpSfh13eE9A" rel="noopener">Formula 1: various 2027 tweaks agreed (2 June 2026)</a></li>
        <li><a href="https://www.formula1.com/en/latest/article/fias-wmsc-ratifies-f1-regulatory-changes-for-2027-and-2028.ACyRcPvBKo8LRiOleCSJU" rel="noopener">Formula 1: WMSC ratifies changes for 2027 and 2028 (23 June 2026)</a></li>
        <li><a href="https://www.formula1.com/en/latest/article/regulatory-changes-for-2026-and-2027-agreed-at-latest-f1-commission-meeting.2wFfaMinLUT40dRVw3FeCC" rel="noopener">Formula 1: F1 Commission, race distance and rain rules (21 September 2026)</a></li>
      </ul>
      <p class="rg-note">Simplified for readers. The FIA rulebook is the final word. Checked 31 December 2026.</p>
    </section>
  </article>
'''


CSS = """
.rg{padding-top:44px;padding-bottom:56px;max-width:980px}
.rg-kicker{font:600 12px var(--mono);letter-spacing:.16em;text-transform:uppercase;color:var(--gold)}
.rg h1{font:400 clamp(44px,7vw,84px)/1 var(--serif);margin:12px 0 18px}
.rg-lede{font:400 clamp(19px,2.2vw,23px)/1.5 var(--serif);max-width:60ch;margin:0 0 26px}
.rg-toc{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 40px}
.rg-toc a{font:600 12px var(--mono);letter-spacing:.1em;text-transform:uppercase;padding:9px 14px;border:1px solid var(--gold);color:inherit;text-decoration:none}
.rg-toc a:hover,.rg-toc a:focus-visible{background:var(--gold);color:#111}
.rg-sec{margin-top:52px}
.rg-sec>p{font:400 17px/1.65 var(--sans);max-width:66ch}
.rg h2{font:400 clamp(28px,3.6vw,40px)/1.1 var(--serif);margin:0 0 16px;display:flex;gap:14px;align-items:baseline}
.rg h2 span{font:600 14px var(--mono);color:var(--gold);letter-spacing:.1em}
.rg-card{background:#191A1C;color:#ECE8E1;border-top:3px solid var(--gold);padding:24px 26px;margin-top:20px}
.rg-card h3{font:400 26px/1.15 var(--serif);margin:0 0 10px}
.rg-card p{font:400 16px/1.6 var(--sans);color:#d6d1c8;margin:0 0 14px}
.rg-card b{color:#fff}
.rg-note{font:500 12px/1.5 var(--mono)!important;color:#8f8a82!important;margin:12px 0 0!important}
.rg-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px}
.rg-grid .rg-card{margin-top:20px}
.rg-svg{display:block;width:100%;height:auto;margin-top:8px;font:500 13px var(--mono);fill:#A29E97}
.rg-svg .lab{font:600 14px var(--mono)}
.rg-svg .val{font:400 22px var(--serif)}
.rg-svg .u{font:500 13px var(--mono)}
.rg-half{max-width:520px}
.rg-switch{display:flex;align-items:baseline;gap:18px;margin-top:6px;font:500 12px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:#A29E97}
.rg-switch b{font:400 34px/1 var(--serif);letter-spacing:0;text-transform:none;color:#d9b26a}
.rg-switch b.is-old{color:#8f8a82;text-decoration:line-through;font-size:26px}
.rg-bats{display:flex;gap:22px;margin-top:8px}
.rg-bat{display:flex;flex-direction:column;align-items:center;gap:6px;color:#A29E97;font:500 13px var(--mono)}
.rg-bat b{font:400 22px var(--serif);color:#ECE8E1;font-weight:400}
.rg-bat-cell{position:relative;width:58px;height:110px;border:3px solid #6f6a62;border-radius:6px;display:flex;align-items:flex-end;padding:4px}
.rg-bat-cell::before{content:"";position:absolute;top:-9px;left:50%;width:22px;height:6px;margin-left:-11px;background:#6f6a62;border-radius:2px 2px 0 0}
.rg-bat-cell i{display:block;width:100%;background:#ECE8E1;border-radius:2px}
.rg-bat.is-on .rg-bat-cell{border-color:#d9b26a}.rg-bat.is-on .rg-bat-cell::before{background:#d9b26a}
.rg-bat.is-on i{background:#d9b26a}.rg-bat.is-on b{color:#d9b26a}
.rg-bat.is-next{opacity:.55}
.rg-time{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:6px}
.rg-time div{border:1px solid #3a3b3f;padding:12px;display:flex;flex-direction:column;gap:4px}
.rg-time span{font:500 11px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:#A29E97}
.rg-time b{font:400 22px/1.1 var(--serif);font-weight:400}
.rg-time .is-old b{text-decoration:line-through;color:#8f8a82}
.rg-time .is-on{border-color:#d9b26a}.rg-time .is-on b{color:#d9b26a}
.rg-days{display:flex;gap:8px;align-items:center;margin-top:10px}
.rg-days span{width:48px;font:600 13px var(--mono);color:#A29E97}
.rg-days i{flex:1;font:500 11px var(--mono);font-style:normal;text-align:center;padding:12px 0;border:1px solid #3a3b3f;color:#A29E97}
.rg-days i.is-on{background:#d9b26a;border-color:#d9b26a;color:#111}
.rg-same{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.rg-same li{border:1px solid var(--gold);padding:18px;display:flex;flex-direction:column;gap:6px}
.rg-same b{font:400 26px/1.1 var(--serif);font-weight:400}
.rg-same span{font:400 14px/1.45 var(--sans);opacity:.8}
.rg-src ul{padding-left:18px;font:400 15px/1.6 var(--sans)}
.rg-src a{color:inherit}
@media (max-width:760px){.rg-grid,.rg-same{grid-template-columns:1fr}.rg-same{grid-template-columns:1fr 1fr}.rg-card{padding:20px}}
"""


def main():
    src = open(os.path.join(ROOT, "about.html"), encoding="utf-8").read()
    head_end = src.index('<main id="main" tabindex="-1">')
    main_end = src.index("</main>") + len("</main>")
    head, foot = src[:head_end], src[main_end:]
    m = re.search(r"<title>(.*?)</title>", head)
    old_title = m.group(1)
    old_desc = re.search(r'<meta name="description" content="([^"]*)"', head).group(1)
    head = head.replace(old_title, TITLE).replace(old_desc, DESC).replace(
        "jpmotorsportjournal.com/about.html", "jpmotorsportjournal.com/" + OUT)
    head = re.sub(r' class="active" aria-current="page"', "", head)
    head = head.replace("</head>", f"<style>{CSS}</style>\n</head>", 1)
    page = head + '<main id="main" tabindex="-1">\n' + body() + "</main>" + foot
    open(os.path.join(ROOT, OUT), "w", encoding="utf-8").write(page)
    print("wrote", OUT)


if __name__ == "__main__":
    main()
