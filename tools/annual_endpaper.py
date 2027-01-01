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
<path d="M28 150C61 138 113.6 124 162.2 114L191.1 106L251.9 104L258 80Q261 68 271.7 68L285.4 70C321.8 78 366.7 92 416.1 102L437 106L440.8 152L421.8 160L136.4 166L73 162L28 160Z"/>
<path d="M151.6 152C163.8 124 194.2 113 227.6 112L321.8 112C344.6 116 364.8 132 378.1 152Z"/>
<path d="M91 158H412.3V168H91Z"/>
<path d="M7 136H21.2V175H7Z"/>
<path d="M14.5 174L17.5 150L61 145L98.5 155L100 170L61 173Z"/><path d="M171.4 104H186.6V110H172.9Z"/><path d="M179 110H182V116H179Z"/>
<path d="M408.5 58L476.9 46L480.7 96L471.2 100L473.1 152L437 154L427.5 112Z"/>
<circle cx="224.6" cy="98" r="12"/>
</g>
<g fill="none" stroke="{W}" stroke-linecap="round">
<path d="M20.5 164L97 164" stroke-width="1.8"/><path d="M22 156L89.5 155" stroke-width="1.5"/>
<path d="M416.1 68L478.8 58M418 80L478.8 72" stroke-width="2.2"/><path d="M433.2 118L473.1 117" stroke-width="1.6"/>
<path d="M261 76L270.2 72" stroke-width="3"/>
<path d="M179 128C204.8 120 227.6 119 250.4 119L326.4 119" stroke-width="1.6"/>
<path d="M162.2 152C172.9 134 189.6 126 209.4 124" stroke-width="1.4"/>
<path d="M273.2 80C318.8 88 364.8 100 412.3 108" stroke-width="1.4"/>
<path d="M94 158H410.4" stroke-width="1.6"/>
<path d="M191.1 106Q220 76 255 103" stroke-width="9"/>
</g>
<path d="M191.1 106Q220 76 255 103" fill="none" stroke="{G}" stroke-width="5" stroke-linecap="round"/>
<path d="M197.2 104L201.8 92" stroke="{G}" stroke-width="4"/>'''
CAR=f'''<svg class="ep-car" viewBox="0 0 490 186" aria-hidden="true">
<defs><linearGradient id="car-g" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#E3C377"/><stop offset=".5" stop-color="#B8892E"/><stop offset="1" stop-color="#8A6524"/></linearGradient></defs>
{body}{wheel(106.0,138,36)}{wheel(361.4,136,38)}
<path d="M0 174.5 H490" stroke="#B8892E" stroke-width="1"/>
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
