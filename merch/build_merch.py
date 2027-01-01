#!/usr/bin/env python3
"""Quarter-zip spec pack: embroidery badge (SVG/PNG) and spec sheets (PDF).

  python3 merch/build_merch.py      (needs Playwright + network for Google Fonts)

Writes merch/out/. Badge geometry comes from img/insignia.svg, flattened to
two thread colours and with the thin details thickened so they stitch at 75 mm.
"""
import os, subprocess, textwrap
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, "out")
os.makedirs(OUT, exist_ok=True)
GOLD, BLACK = "#C49A45", "#1B1A17"
ANTIQUE = "#8E6A2C"   # the dark end of the Annual's gold: reads on cream (about 4:1) where bright gold fades (2:1)

def badge(field=True, gold=GOLD, black=BLACK):
    f = f'<path d="M17.5 8.5 H82.5 L91.5 17.5 V82.5 L82.5 91.5 H17.5 L8.5 82.5 V17.5 Z" fill="{black}"/>' if field else ""
    return f'''<path d="M16 4 H84 L96 16 V84 L84 96 H16 L4 84 V16 Z M17.5 8.5 L8.5 17.5 V82.5 L17.5 91.5 H82.5 L91.5 82.5 V17.5 L82.5 8.5 Z" fill="{gold}" fill-rule="evenodd"/>{f}
<g fill="{gold}">
<path d="M11.5 49 Q20 33 42 27.2 Q25 38 11.5 49 Z"/>
<path d="M10.5 52 L28 50.2 L10.5 54.6 Z"/>
<path d="M24.8 36.4 H30.3 L28 41.2 H22.5 Z"/><path d="M35.8 36.4 H40.4 L38.1 41.2 H33.5 Z"/>
<path d="M19.6 41.2 H25.7 L23.4 46 H17.3 Z"/><path d="M30.6 41.2 H36.1 L33.8 46 H28.3 Z"/>
<path d="M70 29.6 L89.5 28 L70 33 Z"/><path d="M74 34.6 L87.2 33.9 L74 37.6 Z"/><path d="M75.6 39.4 L84.6 39.3 L75.6 42 Z"/>
<path d="M41 30 H50 V61 Q50 73 39.5 73 Q29 73 29 62 V59 H37.5 V61 Q37.5 64.5 39.5 64.5 Q41 64.5 41 61 Z"/>
<path d="M53 30 H66 Q76.5 30 76.5 41.5 Q76.5 53 66 53 H62 V73 H53 Z M62 37.5 V45.5 H65 Q68.5 45.5 68.5 41.5 Q68.5 37.5 65 37.5 Z" fill-rule="evenodd"/>
</g>'''

def badge_svg(gold, garment):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="75mm" height="75mm">\n<!-- JP Motorsport Journal badge, embroidery version for the {garment} quarter-zip. 75 x 75 mm. One thread: {gold}. No fill: the garment shows through. -->\n{badge(False, gold)}\n</svg>\n'

for f in os.listdir(OUT):
    if f.startswith("JPMJ-badge-embroidery"): os.remove(os.path.join(OUT, f))
open(os.path.join(OUT, "JPMJ-badge-embroidery-75mm-ink.svg"), "w").write(badge_svg(GOLD, "ink"))
open(os.path.join(OUT, "JPMJ-badge-embroidery-75mm-cream.svg"), "w").write(badge_svg(ANTIQUE, "cream"))

def garment(view, body, shade, line, trim, thread=GOLD):
    g = []
    for d in ('M118,62 L72,84 Q52,100 46,140 L28,330 L74,336 L104,170 Z', 'M282,62 L328,84 Q348,100 354,140 L372,330 L326,336 L296,170 Z'):
        g.append(f'<path d="{d}" fill="{body}" stroke="{line}" stroke-width="2"/>')
    for d in ('M30,308 L28,332 L74,338 L77,314 Z', 'M370,308 L372,332 L326,338 L323,314 Z'):
        g.append(f'<path d="{d}" fill="{shade}" stroke="{line}" stroke-width="2"/>')
    g.append(f'<path d="M118,62 Q150,52 160,48 L240,48 Q250,52 282,62 L300,170 L304,410 Q200,420 96,410 L100,170 Z" fill="{body}" stroke="{line}" stroke-width="2"/>')
    g.append(f'<path d="M97,384 L303,384 L304,410 Q200,420 96,410 Z" fill="{shade}" stroke="{line}" stroke-width="2"/>')
    g.append(''.join(f'<line x1="{x}" y1="388" x2="{x}" y2="411" stroke="{line}" stroke-opacity=".35"/>' for x in range(104, 300, 8)))
    g.append(f'<path d="M104,170 Q112,175 120,172 M296,170 Q288,175 280,172" fill="none" stroke="{line}" stroke-opacity=".5" stroke-width="1.5"/>')
    if view == "front":
        g += [f'<path d="M158,50 L156,20 Q200,10 244,20 L242,50 Q200,60 158,50 Z" fill="{shade}" stroke="{line}" stroke-width="2"/>',
              f'<path d="M193,16 L193,152 L207,152 L207,16" fill="{shade}" stroke="{line}" stroke-width="1.5"/>',
              f'<line x1="200" y1="16" x2="200" y2="152" stroke="{trim}" stroke-width="2.5"/>',
              f'<rect x="196" y="40" width="8" height="12" rx="2" fill="{trim}"/><path d="M197,52 L203,52 L204,76 Q200,80 196,76 Z" fill="{trim}"/>']
        g.append(f'<g transform="translate(232,96) scale(.46)">{badge(False, thread)}</g>')
    else:
        g += [f'<path d="M158,50 L156,22 Q200,14 244,22 L242,50 Q200,44 158,50 Z" fill="{shade}" stroke="{line}" stroke-width="2"/>']
    return "".join(g)

def dims(col):
    # dimension lines for badge placement on the front view
    return f'''<g stroke="{col}" stroke-width="1.2" fill="none">
<path d="M282,62 L330,30 M255,96 L355,96" stroke-dasharray="3 3"/>
<path d="M348,34 L348,96"/><path d="M344,38 L348,34 L352,38 M344,92 L348,96 L352,92"/>
<path d="M200,182 L232,182"/><path d="M204,178 L200,182 L204,186 M228,178 L232,182 L228,186"/>
<path d="M232,142 L232,186 M200,152 L200,186" stroke-dasharray="3 3"/></g>
<g font-family="IBM Plex Mono" font-size="11" fill="{col}" font-weight="600">
<text x="356" y="70">A</text><text x="212" y="200">B</text></g>'''

def sheet(name, body, shade, line, trim, note, thread, thread_name):
    front = garment("front", body, shade, line, trim, thread)
    back = garment("back", body, shade, line, trim)
    return f'''<section class="page">
<header><div><div class="kick">JP Motorsport Journal · Spec sheet</div><h1>Quarter-zip · <em>{name}</em></h1></div>
<p>Style: 1/4-zip pullover, stand collar<br>Decoration: embroidery, left chest only</p></header>
<div class="views">
<figure><svg viewBox="0 -12 400 440">{front}{dims("#7A5C22")}</svg><figcaption>Front</figcaption></figure>
<figure><svg viewBox="0 -12 400 440">{back}</svg><figcaption>Back · plain, no print</figcaption></figure>
<aside><h2>Specification</h2><dl>
<dt>Body colour</dt><dd><i style="background:{body}"></i>{name} ({body}). {note}</dd>
<dt>Fabric</dt><dd>Heavyweight cotton fleece or loopback, around 400 gsm. Ribbed cuffs and hem in the body colour.</dd>
<dt>Zip</dt><dd>Metal zip in gold or brass tone, with a matching gold pull. Placket in the body colour.</dd>
<dt>Embroidery</dt><dd>JP badge, 75 × 75 mm, left chest (wearer's left). No fill inside the frame: the garment shows through. File: JPMJ-badge-embroidery-75mm-{name.lower()}.svg</dd>
<dt>Thread</dt><dd><i style="background:{thread}"></i>{thread_name} {thread}, one colour only</dd>
<dt>Placement</dt><dd><b>A</b> Top of badge about 18 cm below the high point of the shoulder.<br><b>B</b> Inner edge of badge about 9 cm from the centre front (zip).<br>Typical left-chest positions; confirm on a sample size M.</dd>
<dt>Other</dt><dd>No other logos, text or prints, front or back.</dd>
</dl></aside></div>
<footer><span>Flat sketch for reference, not to scale. Measurements are a starting point for the maker to confirm.</span><span>{name} · 1/4-zip</span></footer>
</section>'''

badge_page = f'''<section class="page">
<header><div><div class="kick">JP Motorsport Journal · Embroidery artwork</div><h1>The JP badge · <em>75 mm</em></h1></div>
<p>One thread colour per garment<br>No fill · the garment shows through</p></header>
<div class="bp">
<figure class="act cream"><div class="ruler"><svg viewBox="0 0 100 100">{badge(False, ANTIQUE)}</svg><span>75 mm</span></div><figcaption>Cream quarter-zip · antique gold {ANTIQUE}<br>Actual size when printed at 100%</figcaption></figure>
<figure class="act dark"><div class="ruler"><svg viewBox="0 0 100 100">{badge(False)}</svg><span>75 mm</span></div><figcaption>Ink quarter-zip · gold {GOLD}<br>Actual size when printed at 100%</figcaption></figure>
<aside><h2>Notes for the embroiderer</h2><ul>
<li>Made from the vector logo, not traced: shapes are exact.</li>
<li>Thin details were thickened so they stitch at this size: the speed lines and the arc are at least about 2 mm wide at their base.</li>
<li>Satin stitch for the frame, the J and the P; fill or satin for the small blocks and lines.</li>
<li>No fill inside the frame on either garment: only the frame, J, P and details are stitched, in one thread.</li>
<li>Ink: bright gold {GOLD}, metallic if available. Cream: a deeper antique gold {ANTIQUE} so the badge reads on the pale fabric; a bright gold would look faint.</li>
<li>Please send a stitch-out photo before running the order.</li>
</ul></aside></div>
<footer><span>Files: JPMJ-badge-embroidery-75mm-cream.svg · JPMJ-badge-embroidery-75mm-ink.svg · PNG previews</span><span>Embroidery artwork</span></footer>
</section>'''

css = textwrap.dedent('''
@page{size:A4 landscape;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Manrope,sans-serif;color:#1B1A17;background:#fff}
.page{width:297mm;height:210mm;padding:14mm 16mm 12mm;background:#FBF6EA;display:flex;flex-direction:column;page-break-after:always;overflow:hidden}
header{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:1.5px solid #B8892E;padding-bottom:4mm;margin-bottom:6mm}
.kick{font:600 9pt 'IBM Plex Mono',monospace;letter-spacing:.28em;text-transform:uppercase;color:#7A5C22}
h1{font:400 28pt/1.05 'DM Serif Display',serif;margin-top:2mm} h1 em{font-style:normal;color:#7A5C22}
header p{font:500 8.5pt/1.6 'IBM Plex Mono',monospace;letter-spacing:.08em;text-transform:uppercase;color:#6B6455;text-align:right}
.views{flex:1;display:grid;grid-template-columns:1fr 1fr 92mm;gap:6mm;min-height:0}
figure{display:flex;flex-direction:column;align-items:center;justify-content:center;background:#F3ECDD;border:1px solid #E2D7BF;min-height:0}
figure svg{width:100%;height:100%;max-height:120mm}
figcaption{font:600 8pt 'IBM Plex Mono',monospace;letter-spacing:.16em;text-transform:uppercase;color:#6B6455;padding:2mm 0 3mm;text-align:center;line-height:1.5}
aside h2{font:400 15pt 'DM Serif Display',serif;border-bottom:1px solid #D9CDB2;padding-bottom:2mm;margin-bottom:2mm}
dl dt{font:600 7.5pt 'IBM Plex Mono',monospace;letter-spacing:.14em;text-transform:uppercase;color:#7A5C22;margin-top:2.6mm}
dl dd{font-size:9pt;line-height:1.45;color:#2E2B25}
dd i,.sw i{display:inline-block;width:9pt;height:9pt;border:1px solid #9C8E72;vertical-align:-1pt;margin-right:4pt}
aside ul{padding-left:4mm;font-size:9.5pt;line-height:1.5;color:#2E2B25} aside li{margin-top:2mm}
footer{display:flex;justify-content:space-between;border-top:1px solid #D9CDB2;margin-top:5mm;padding-top:3mm;font:500 7.5pt 'IBM Plex Mono',monospace;letter-spacing:.08em;text-transform:uppercase;color:#6B6455}
.bp{flex:1;display:grid;grid-template-columns:92mm 92mm 1fr;gap:6mm;min-height:0}
.act svg{width:75mm;height:75mm}
.act.cream{background:#EFE7D6} .act.dark{background:#1F1E1B} .act.dark figcaption{color:#CFC6B2} .act.dark .ruler span{color:#E2BE6E;border-color:#E2BE6E}
.ruler{display:flex;flex-direction:column;align-items:center} .ruler span{font:600 7.5pt 'IBM Plex Mono',monospace;color:#7A5C22;margin-top:2mm;border-top:1px solid #7A5C22;width:75mm;text-align:center;padding-top:1mm}
''')
html = f'''<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=Manrope:wght@500;700&family=IBM+Plex+Mono:wght@500;600&display=swap">
<style>{css}</style></head><body>
{badge_page}
{sheet("Ink", "#1F1E1B", "#151412", "#0A0A09", "#C9A04A", "The everyday one.", GOLD, "Gold (metallic if available)")}
{sheet("Cream", "#EFE7D6", "#E2D8C2", "#9C8E72", "#B8892E", "Match the Annual's paper: warm off-white, not bright white.", ANTIQUE, "Antique gold")}
</body></html>'''
open(os.path.join(OUT, "spec.html"), "w").write(html)

js = r'''
const {chromium}=require('playwright');(async()=>{const out=process.argv[2];const b=await chromium.launch();
const p=await b.newPage({viewport:{width:1123,height:794}});await p.goto('file://'+out+'/spec.html');await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(500);
await p.pdf({path:out+'/JPMJ-quarter-zip-spec-pack.pdf',width:'297mm',height:'210mm',printBackground:true});
const q=await b.newPage({viewport:{width:1123,height:794},deviceScaleFactor:2});await q.goto('file://'+out+'/spec.html');await q.evaluate(()=>document.fonts.ready);await q.waitForTimeout(500);
const pages=await q.$$('.page');const names=['badge','ink','cream'];for(let i=0;i<pages.length;i++)await pages[i].screenshot({path:out+'/sheet-'+names[i]+'.png'});
for(const f of ['JPMJ-badge-embroidery-75mm-cream','JPMJ-badge-embroidery-75mm-ink']){const r=await b.newPage({viewport:{width:1000,height:1000},deviceScaleFactor:2});
await r.setContent('<html><body style="margin:0;background:transparent"><img src="file://'+out+'/'+f+'.svg" style="width:1000px;height:1000px;display:block"></body></html>');await r.waitForTimeout(200);
await r.screenshot({path:out+'/'+f+'.png',omitBackground:true});}
await b.close()})();'''
open(os.path.join(OUT, "_render.js"), "w").write(js)
subprocess.run(["node", os.path.join(OUT, "_render.js"), OUT], check=True)
os.remove(os.path.join(OUT, "_render.js"))
print("\n".join(sorted(os.listdir(OUT))))
