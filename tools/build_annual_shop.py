#!/usr/bin/env python3
"""Write the-annual.html, the page that sells the printed Annual.

  python3 tools/build_annual_shop.py

Reads data/annual-shop.json. Until buy_url is set the page says the book is
on sale soon and shows no price; once JP's Lulu listing is live, paste its
link and price into the JSON and re-run. Lulu prints, ships and takes the
payment, so the site never handles orders.
"""
import html, json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
esc = lambda s: html.escape(str(s), quote=True)


def write_home_promo(d, live):
    """Fill the "Now in print" card at the top of index.html (empty until the book is on sale)."""
    path = os.path.join(ROOT, "index.html")
    page = open(path, encoding="utf-8").read()
    start, end = "<!-- shop-promo:start (written by tools/build_annual_shop.py) -->", "<!-- shop-promo:end -->"
    if start not in page or end not in page:
        raise SystemExit("index.html is missing the shop-promo markers")
    card = ""
    if live:
        price = f'<p class="an-promo-price"><b>{esc(d["price"])} {esc(d["currency"])}</b> plus shipping</p>' if d.get("price") else ""
        card = f'''
    <aside class="an-promo" aria-labelledby="an-promo-h">
      <a class="an-promo-cover" href="the-annual.html" tabindex="-1" aria-hidden="true"><img src="{esc(d["cover"])}" width="760" height="1014" alt=""></a>
      <div class="an-promo-body">
        <div class="an-promo-kicker">Now in print · Edition {esc(d["edition"])}</div>
        <h2 id="an-promo-h" class="an-promo-h">Get {esc(d["title"])}</h2>
        <p class="an-promo-dek">{esc(d["pages"])} pages, {esc(d["format"].split(",")[0])}.</p>
        {price}
        <div class="an-promo-actions"><a class="an-promo-buy" href="{esc(d["buy_url"])}" rel="noopener">Buy on Lulu<span aria-hidden="true"> →</span></a><a class="an-promo-more" href="the-annual.html">About the book</a></div>
      </div>
    </aside>
    '''
    i, j = page.index(start) + len(start), page.index(end)
    page = page[:i] + (card if card else "\n    ") + page[j:]
    open(path, "w", encoding="utf-8").write(page)


def main():
    d = json.load(open(os.path.join(ROOT, "data", "annual-shop.json"), encoding="utf-8"))
    live = bool(d.get("buy_url"))
    if live and not re.match(r"^https://(www\.)?lulu\.com/", d["buy_url"]):
        raise SystemExit("buy_url should be the book's lulu.com link")
    tpl = open(os.path.join(ROOT, "search.html"), encoding="utf-8").read()
    head = tpl[:tpl.index("<main")]
    foot = tpl[tpl.index("</main>"):]
    title = f"{d['title']}, Edition {d['edition']} — JP Motorsport Journal"
    desc = f"The printed {d['title']}: JP Motorsport Journal's first season in one {d['format'].split(',')[0]} book, {d['pages']} pages."
    head = head.replace("Search — JP Motorsport Journal", title).replace(' class="active" aria-current="page"', "")
    head = head.replace('<link rel="stylesheet" href="search.css">', '<link rel="stylesheet" href="the-annual.css">')
    head = re.sub(r'(<meta (?:name="description"|property="og:description"|name="twitter:description") content=")[^"]*"', lambda m: m.group(1) + esc(desc) + '"', head)
    head = re.sub(r'(<meta (?:property="og:title"|name="twitter:title") content=")[^"]*"', lambda m: m.group(1) + esc(title) + '"', head)
    head = head.replace('content="og-image.png"', f'content="{esc(d["cover"])}"')
    foot = foot.replace('<script src="js/search.js" defer></script>\n', "")

    if live:
        price = f'{d["price"]} {d["currency"]}' if d.get("price") else ""
        buy = (f'<a class="an-buy" href="{esc(d["buy_url"])}" rel="noopener">Buy the book on Lulu<span aria-hidden="true"> →</span></a>'
               + (f'<p class="an-price"><b>{esc(price)}</b> plus shipping, set at checkout</p>' if price else "")
               + '<p class="an-fine">Lulu prints each copy to order and ships it to you. Payment, shipping and returns are handled by Lulu.</p>')
    else:
        buy = ('<p class="an-soon">On sale soon</p>'
               '<p class="an-fine">The first printed copies are being checked now. The book goes on sale here once they pass.</p>'
               '<a class="an-notify" href="https://joshpenner2.substack.com/" rel="noopener">Get the newsletter to hear when it\'s out<span aria-hidden="true"> →</span></a>')
    contents = "".join(f"<li>{esc(c)}</li>" for c in d["contents"])
    # the vault: a 3D copy of the book that opens as you scroll (js/annual-vault.js).
    # Captions are the book's own contents lines; pages are 640 px previews from the print file.
    vault = ""
    inside = os.path.join(ROOT, "img", "annual-2026-inside")
    if os.path.isdir(inside):
        foot = foot.replace('<script src="script.js"></script>', '<script src="script.js"></script>\n<script type="module" src="js/annual-vault.js"></script>')
        c = d["contents"]
        caps = [(0.0, 0.16, "In print · Edition " + d["edition"], d["title"], d["subtitle"]),
                (0.2, 0.42, "Inside", c[0], ""), (0.42, 0.6, "Inside", c[1], ""), (0.6, 0.84, "Inside", c[3], "")]
        cap_html = "".join(f'<div class="an-vault-cap" data-at="{a}" data-to="{b}"><span class="an-vault-k">{esc(k)}</span><p class="an-vault-h">{esc(h)}</p>' + (f'<p class="an-vault-p">{esc(t)}</p>' if t else "") + "</div>" for a, b, k, h, t in caps)
        end = (f'<a class="an-buy" href="{esc(d["buy_url"])}" rel="noopener">Buy the book on Lulu<span aria-hidden="true"> →</span></a>' if live else "")
        vault = f'''
  <section class="an-vault" data-annual-vault data-dir="img/annual-2026-inside" data-pages="p1,p2,p3,p4,p5,p6,p9,p10" data-last="p33" aria-label="A 3D copy of {esc(d["title"])} that opens as you scroll">
    <div class="an-vault-stick">
      <canvas class="an-vault-canvas" aria-hidden="true"></canvas>
      <div class="an-vault-vign" aria-hidden="true"></div>
      {cap_html}
      <div class="an-vault-cap an-vault-end" data-at="0.86" data-to="1.01"><span class="an-vault-k">Yours to keep</span><p class="an-vault-h">{esc(d["title"])}</p><p class="an-vault-p">{esc(d["pages"])} pages · {esc(d["format"].split(",")[0])}</p>{end}</div>
    </div>
  </section>
'''
    body = f'''<main id="main" tabindex="-1">
  <section class="wrap an-shop" aria-labelledby="an-h">
    <figure class="an-cover">
      <img src="{esc(d["cover"])}" width="760" height="1014" alt="The cover of {esc(d["title"])}: gold ANNUAL lettering over the field racing through a corner">
    </figure>
    <div class="an-info">
      <div class="hero-eyebrow">The printed edition · No. {esc(d["edition"])}</div>
      <h1 id="an-h">{esc(d["title"])}</h1>
      <p class="an-sub">{esc(d["subtitle"])}</p>
      <p class="an-dek">Season one of JP Motorsport Journal, printed and bound: every race, every verdict and both championships, in one book to keep on the shelf.</p>
      <div class="an-buybox">{buy}</div>
      <dl class="an-specs">
        <div><dt>Format</dt><dd>{esc(d["format"])}</dd></div>
        <div><dt>Pages</dt><dd>{esc(d["pages"])}</dd></div>
        <div><dt>Edition</dt><dd>{esc(d["edition"])} · Season 2026</dd></div>
        <div><dt>Printing</dt><dd>{esc(d["printer"])}</dd></div>
      </dl>
      <h2 class="an-kicker">Inside</h2>
      <ul class="an-contents">{contents}</ul>
    </div>
  </section>
{vault}'''
    out = os.path.join(ROOT, "the-annual.html")
    open(out, "w", encoding="utf-8").write(head + body + foot)
    write_home_promo(d, live)
    print("wrote the-annual.html:", "on sale, " + d["buy_url"] if live else "on sale soon (no buy link yet)")


if __name__ == "__main__":
    main()
