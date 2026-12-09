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


CAR = '''<svg class="ep-car" viewBox="0 0 620 150" aria-hidden="true">
<defs><linearGradient id="car-g" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#EBD28E"/><stop offset=".45" stop-color="#B8892E"/><stop offset="1" stop-color="#7A5C22"/></linearGradient></defs>
<g fill="url(#car-g)">
<path d="M24 50 H82 L80 59 H24 Z"/><path d="M28 63 H78 L77 68 H28 Z"/>
<path d="M26 46 H36 V114 H26 Z"/>
<path d="M58 60 H65 L68 100 H60 Z"/>
<path d="M40 104 L100 96 C150 92 178 80 210 66 L236 50 Q246 45 256 48 L264 72 L302 74 L342 80 C410 88 480 98 546 108 L566 114 L562 121 L470 124 L300 127 L160 127 L80 125 L40 119 Z"/>
<path d="M42 119 L80 125 L84 131 L50 129 Z"/>
<path d="M80 128 H520 V132 H80 Z"/>
<circle cx="287" cy="66" r="9"/>
<path d="M548 119 H556 L558 129 H550 Z"/>
<path d="M512 128 H596 V134 H516 Z"/><path d="M520 122 H592 V125 H522 Z"/>
<path d="M588 108 H597 V136 H588 Z"/>
</g>
<path d="M266 73 Q290 52 324 77" fill="none" stroke="url(#car-g)" stroke-width="4" stroke-linecap="round"/>
<g fill="#1B1A17"><circle cx="132" cy="110" r="30"/><circle cx="470" cy="112" r="28"/></g>
<g fill="none" stroke="url(#car-g)" stroke-width="2.5"><circle cx="132" cy="110" r="17"/><circle cx="470" cy="112" r="15"/></g>
<g fill="url(#car-g)"><circle cx="132" cy="110" r="4"/><circle cx="470" cy="112" r="4"/></g>
<path d="M0 140.5 H620" stroke="#B8892E" stroke-width="1"/>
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
