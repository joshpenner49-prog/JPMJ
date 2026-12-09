"""Art for The Annual's closing page: JP's insignia recoloured in gold,
and a plain side-on silhouette of a modern F1 car (drawn for this book,
not traced from any team's car).

The gold insignia goes into the book as annual/assets/insignia-gold.png:
drawn as SVG its letters print dull in the PDF. To redraw the PNG:
  python3 tools/annual_endpaper.py
"""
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


CAR = '''<svg class="ep-car" viewBox="0 0 640 196" aria-hidden="true">
<defs><linearGradient id="car-g" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#EBD28E"/><stop offset=".45" stop-color="#B8892E"/><stop offset="1" stop-color="#7A5C22"/></linearGradient></defs>
<g fill="url(#car-g)">
<path d="M40 152 C90 140 170 126 232 118 L268 108 L300 110 L348 104 L352 84 Q356 72 372 72 L392 74 C440 84 500 96 560 112 L584 118 L584 150 L560 158 L500 162 L180 164 L120 160 L40 158 Z"/>
<path d="M236 152 C258 130 298 122 340 121 L440 121 C470 125 496 138 512 152 Z"/>
<path d="M170 161 H506 V169 H170 Z"/>
<path d="M578 56 H612 L616 152 L586 154 Z"/>
<path d="M552 56 H616 V67 H556 Z"/><path d="M556 72 H616 V80 H560 Z"/>
<path d="M546 128 H600 V135 H548 Z"/>
<path d="M22 172 L128 165 L130 171 L24 178 Z"/><path d="M30 161 L118 151 L120 157 L32 167 Z"/>
<path d="M16 146 H32 L35 180 H19 Z"/>
<path d="M246 104 H264 V109 H248 Z"/><path d="M256 109 H260 V114 H256 Z"/>
<circle cx="322" cy="97" r="11"/>
</g>
<path d="M270 109 Q296 80 352 103" fill="none" stroke="url(#car-g)" stroke-width="5" stroke-linecap="round"/>
<path d="M276 108 V96" stroke="url(#car-g)" stroke-width="4"/>
<path d="M300 132 L440 130" stroke="#FFFFFF" stroke-opacity=".35" stroke-width="1.5"/>
<g fill="#1B1A17"><circle cx="150" cy="148" r="32"/><circle cx="520" cy="146" r="34"/></g>
<g fill="none" stroke="url(#car-g)" stroke-width="2.5"><circle cx="150" cy="148" r="20"/><circle cx="520" cy="146" r="21"/></g>
<g stroke="url(#car-g)" stroke-width="2.2">
<path d="M150 128 V168 M131 142 L169 154 M131 154 L169 142"/>
<path d="M520 125 V167 M500 140 L540 152 M500 152 L540 140"/></g>
<g fill="url(#car-g)"><circle cx="150" cy="148" r="5"/><circle cx="520" cy="146" r="5"/></g>
<g stroke="url(#car-g)" stroke-width="3" stroke-linecap="round"><path d="M150 148 L236 130 M150 148 L236 146 M520 146 L476 126 M520 146 L476 150"/></g>
<path d="M0 180.5 H640" stroke="#B8892E" stroke-width="1"/>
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
