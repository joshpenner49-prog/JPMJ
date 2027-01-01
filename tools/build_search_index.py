#!/usr/bin/env python3
"""Build data/search-index.json for search.html.

  python3 tools/build_search_index.py

Indexes every public page (anything without a noindex robots tag), split into
sections: each element with an id that holds a passage of text becomes its own
result, so a search lands on the right race in the archive or the right verdict.
Re-run after content changes; site_check.js fails if the index is stale
(--check compares without writing).
"""
import glob, hashlib, json, os, re, sys
from bs4 import BeautifulSoup

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP = {"search.html", "privacy.html", "thank-you-2026.html", "drivers-list-template.html", "driver-template.html"}
MIN, MAX = 120, 2400  # characters of text per section kept in the index
DROP = "script, style, noscript, svg, header.masthead, footer, nav, .ticker, .countdown-strip, .skip-link, form, iframe, [aria-hidden=true], .visually-hidden"


def clean(t):
    return re.sub(r"\s+", " ", t).strip()


def page_title(soup):
    t = soup.title.get_text() if soup.title else ""
    return clean(t.split(" — ")[0])


def heading(el):
    h = el.find(["h1", "h2", "h3", "h4"])
    if h:
        return clean(h.get_text(" "))
    for sel in (".gp", ".rv-title", ".title", "strong", "b"):
        x = el.select_one(sel)
        if x and len(clean(x.get_text(" "))) < 90:
            return clean(x.get_text(" "))
    return ""


def sections(soup):
    main = soup.find("main") or soup.body
    for el in main.select(DROP):
        el.decompose()
    cands = [el for el in main.find_all(id=True) if el.get("id") != "main" and not el.get("id").endswith("-h")]
    out = []
    for el in cands:
        text = clean(el.get_text(" "))
        if len(text) < MIN:
            continue
        # innermost wins: skip an element when a qualifying child section covers it
        kids = [k for k in el.find_all(id=True) if len(clean(k.get_text(" "))) >= MIN and not k.get("id").endswith("-h")]
        if kids and sum(len(clean(k.get_text(" "))) for k in kids) > 0.6 * len(text):
            continue
        out.append((el["id"], heading(el), text))
    return out, clean(main.get_text(" "))


def main():
    files = sorted(glob.glob(os.path.join(ROOT, "*.html")) + glob.glob(os.path.join(ROOT, "drivers", "*", "index.html")))
    docs = []
    for f in files:
        rel = os.path.relpath(f, ROOT).replace(os.sep, "/")
        if os.path.basename(f) in SKIP:
            continue
        soup = BeautifulSoup(open(f, encoding="utf-8").read(), "html.parser")
        robots = soup.find("meta", attrs={"name": "robots"})
        if robots and "noindex" in robots.get("content", ""):
            continue
        title = "Home" if rel == "index.html" else page_title(soup)
        desc = soup.find("meta", attrs={"name": "description"})
        desc = clean(desc["content"]) if desc and desc.get("content") else ""
        secs, whole = sections(soup)
        covered = sum(len(t) for _, _, t in secs)
        # the page itself: its description plus whatever no section covers
        docs.append({"u": rel, "p": title, "t": title, "x": (desc + " " + (whole if covered < 0.5 * len(whole) else ""))[:MAX].strip()})
        for sid, h, text in secs:
            docs.append({"u": f"{rel}#{sid}", "p": title, "t": h or title, "x": text[:MAX]})
    body = json.dumps(docs, ensure_ascii=False, separators=(",", ":"))
    out = {"v": hashlib.sha1(body.encode()).hexdigest()[:10], "docs": docs}
    path = os.path.join(ROOT, "data", "search-index.json")
    if "--check" in sys.argv:
        old = json.load(open(path, encoding="utf-8")).get("v") if os.path.exists(path) else None
        print("search index", "up to date" if old == out["v"] else "STALE: run python3 tools/build_search_index.py")
        sys.exit(0 if old == out["v"] else 1)
    json.dump(out, open(path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"wrote data/search-index.json: {len(docs)} entries from {len({d['u'].split('#')[0] for d in docs})} pages, {os.path.getsize(path) // 1024} KB")


if __name__ == "__main__":
    main()
