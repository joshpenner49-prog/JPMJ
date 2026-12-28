#!/usr/bin/env python3
"""
Write sitemap.xml and robots.txt for search engines.

  python3 tools/build_sitemap.py

The sitemap lists every page in the repo that search engines may index:
tracked .html files outside tools/ and annual/, minus templates, the offline
page and anything carrying <meta name="robots" content="noindex">. lastmod is
the date of the page's last commit. Run it after adding or hiding pages
(tools/site_check.js checks it is up to date).
"""
import os, re, subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = "https://jpmotorsportjournal.com/"
SKIP_DIRS = ("tools/", "annual/", ".github/", ".claude/", "merch/", "promo/")  # working files, not reader pages
SKIP = {"offline.html", "driver-template.html", "drivers-list-template.html", "404.html", "search.html"}
NOINDEX = re.compile(r'<meta name="robots" content="[^"]*noindex', re.I)


def pages():
    files = subprocess.run(["git", "ls-files", "*.html"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split()
    out = []
    for f in sorted(files):
        if f.startswith(SKIP_DIRS) or f in SKIP or not os.path.exists(os.path.join(ROOT, f)):
            continue
        if NOINDEX.search(open(os.path.join(ROOT, f), encoding="utf-8", errors="ignore").read(6000)):
            continue
        out.append(f)
    return out


def lastmod(f):
    d = subprocess.run(["git", "log", "-1", "--format=%cs", "--", f], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    return d


def url(f):
    if f == "index.html":
        return SITE
    if f.endswith("/index.html"):
        return SITE + f[: -len("index.html")]
    return SITE + f


def main():
    ps = pages()
    rows = []
    for f in ps:
        m = lastmod(f)
        rows.append(f"  <url><loc>{url(f)}</loc>" + (f"<lastmod>{m}</lastmod>" if m else "") + "</url>")
    xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "\n".join(rows) + "\n</urlset>\n"
    open(os.path.join(ROOT, "sitemap.xml"), "w", encoding="utf-8").write(xml)
    robots = f"User-agent: *\nDisallow: /tools/\nDisallow: /merch/\nDisallow: /promo/\nDisallow: /search.html\n\nSitemap: {SITE}sitemap.xml\n"
    open(os.path.join(ROOT, "robots.txt"), "w", encoding="utf-8").write(robots)
    print(f"wrote sitemap.xml: {len(ps)} pages; robots.txt")


if __name__ == "__main__":
    main()
