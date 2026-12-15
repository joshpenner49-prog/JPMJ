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
'''
    out = os.path.join(ROOT, "the-annual.html")
    open(out, "w", encoding="utf-8").write(head + body + foot)
    print("wrote the-annual.html:", "on sale, " + d["buy_url"] if live else "on sale soon (no buy link yet)")


if __name__ == "__main__":
    main()
