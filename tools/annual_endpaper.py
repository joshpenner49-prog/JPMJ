"""Art for The Annual's closing page: JP's insignia recoloured in gold,
and a plain side-on silhouette of a modern F1 car (drawn for this book,
not traced from any team's car).

The gold insignia goes into the book as annual/assets/insignia-gold.png:
drawn as SVG its letters print dull in the PDF. To redraw the PNG:
  python3 tools/annual_endpaper.py
"""
import math
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# chrome and red of the website insignia -> the Annual's golds
GOLD = {
    "m": [("0", "#F6E7B8"), (".26", "#D9B565"), (".46", "#9C7426"), (".6", "#E8CC85"), (".82", "#B08A3A"), ("1", "#F1DDA0")],
    "b": [("0", "#FFF6D8"), (".5", "#C9A04C"), ("1", "#6E5016")],
    "l": [("0", "#FFF3CC"), (".3", "#EDCF85"), (".5", "#C99A3C"), (".66", "#F4DD9E"), ("1", "#D9B05A")],
    "e": [("0", "#E2BE69"), ("1", "#9A7124")],
}


def gold_insignia(size_mm):
    svg = open(os.path.join(ROOT, "img", "insignia.svg"), encoding="utf-8").read()
    svg = re.sub(r"<!--.*?-->", "", svg, flags=re.S)
    for gid, stops in GOLD.items():
        new = "".join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in stops)
        svg = re.sub(rf'(<linearGradient id="{gid}"[^>]*>).*?(</linearGradient>)', lambda m: m.group(1) + new + m.group(2), svg, flags=re.S)
    svg = svg.replace('stroke="#FFFFFF"', 'stroke="#FFF4D2"')
    # rotated gradients print dull in the PDF, so use plain diagonals
    svg = re.sub(r' gradientTransform="[^"]*"', '', svg)
    # unique ids so the inline SVG cannot clash with anything else in the book
    svg = re.sub(r'id="(\w)"', r'id="ins-\1"', svg)
    svg = re.sub(r'url\(#(\w)\)', r'url(#ins-\1)', svg)
    svg = re.sub(r'width="100" height="100"', f'width="{size_mm}mm" height="{size_mm}mm" aria-hidden="true"', svg, count=1)
    return svg


# solid silhouette with paper-white cut lines and spoked wheels
G='url(#car-g)'; W='#FFFFFF'
def wheel(cx,cy,r):
    out=[f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{G}" stroke="{W}" stroke-width="3"/>',
         f'<circle cx="{cx}" cy="{cy}" r="{r*0.64:.1f}" fill="none" stroke="{W}" stroke-width="2.4"/>',
         f'<circle cx="{cx}" cy="{cy}" r="{r*0.18:.1f}" fill="none" stroke="{W}" stroke-width="2"/>']
    for i in range(10):
        a=math.radians(i*36+8)
        x1,y1=cx+r*0.2*math.cos(a),cy+r*0.2*math.sin(a); x2,y2=cx+r*0.6*math.cos(a+0.18),cy+r*0.6*math.sin(a+0.18)
        out.append(f'<path d="M{x1:.1f} {y1:.1f} L{x2:.1f} {y2:.1f}" stroke="{W}" stroke-width="1.6"/>')
    return ''.join(out)
body=f'''<g fill="{G}">
<path d="M36 150 C80 138 150 124 214 114 L252 106 L332 104 L340 80 Q344 68 358 68 L376 70 C424 78 482 92 534 102 L556 106 L560 152 L540 160 L180 166 L96 162 L36 160 Z"/>
<path d="M200 152 C216 124 256 113 300 112 L424 112 C454 116 480 132 494 152 Z"/>
<path d="M120 158 H530 V168 H120 Z"/>
<path d="M8 136 H27 V175 H8 Z"/>
<path d="M18 174 L22 150 L80 145 L130 155 L132 170 L80 173 Z"/><path d="M226 104 H246 V110 H228 Z"/><path d="M236 110 H240 V116 H236 Z"/>
<path d="M526 58 L598 46 L602 96 L592 100 L594 152 L556 154 L546 112 Z"/>
<circle cx="296" cy="98" r="12"/>
</g>
<g fill="none" stroke="{W}" stroke-linecap="round">
<path d="M26 164 L128 164" stroke-width="1.8"/><path d="M28 156 L118 155" stroke-width="1.5"/>
<path d="M534 68 L600 58 M536 80 L600 72" stroke-width="2.2"/><path d="M552 118 L594 117" stroke-width="1.6"/>
<path d="M344 76 L356 72" stroke-width="3"/>
<path d="M236 128 C270 120 300 119 330 119 L430 119" stroke-width="1.6"/>
<path d="M214 152 C228 134 250 126 276 124" stroke-width="1.4"/>
<path d="M360 80 C420 88 480 100 530 108" stroke-width="1.4"/>
<path d="M124 158 H528" stroke-width="1.6"/>
<path d="M252 106 Q290 76 336 103" stroke-width="9"/>
</g>
<path d="M252 106 Q290 76 336 103" fill="none" stroke="{G}" stroke-width="5" stroke-linecap="round"/>
<path d="M260 104 L266 92" stroke="{G}" stroke-width="4"/>'''
CAR=f'''<svg class="ep-car" viewBox="0 0 610 186" aria-hidden="true">
<defs><linearGradient id="car-g" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#E3C377"/><stop offset=".5" stop-color="#B8892E"/><stop offset="1" stop-color="#8A6524"/></linearGradient></defs>
{body}{wheel(140,138,36)}{wheel(476,136,38)}
<path d="M0 174.5 H610" stroke="#B8892E" stroke-width="1"/>
</svg>'''



if __name__ == "__main__":
    import subprocess, tempfile
    page = tempfile.NamedTemporaryFile("w", suffix=".html", delete=False)
    page.write('<html><body style="margin:0;background:transparent">'
               + gold_insignia(30).replace('width="30mm" height="30mm"', 'width="1200" height="1200"') + "</body></html>")
    page.close()
    out = os.path.join(ROOT, "annual", "assets", "insignia-gold.png")
    subprocess.run(["node", "-e", "const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();"
                    "const p=await b.newPage({viewport:{width:1200,height:1200}});await p.goto('file://'+process.argv[1]);"
                    "await p.screenshot({path:process.argv[2],omitBackground:true});await b.close()})()", page.name, out], check=True)
    print("wrote", out)
