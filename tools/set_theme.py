#!/usr/bin/env python3
"""Switch the site's theme: sets data-race-week on <html> in every page.

  python3 tools/set_theme.py garage     # winter garage (January)
  python3 tools/set_theme.py annual     # the 2026 Annual (December)
  python3 tools/set_theme.py <slug>     # any race-week block in race-week.css
  python3 tools/set_theme.py --show     # what each page uses now

Templates in tools/ and the driver template are switched too, so regenerated
pages match. The slug must have a block in race-week.css. A festive layer
(tools/set_festive.py) is kept as it is.
"""
import glob, os, re, sys
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TAG = re.compile(r'<html lang="en"( data-race-week="[^"]*")?((?: data-festive[-a-z]*="[^"]*")*)>')


def pages():
    fs = glob.glob(os.path.join(ROOT, "*.html")) + glob.glob(os.path.join(ROOT, "drivers", "*", "index.html")) + glob.glob(os.path.join(ROOT, "tools", "*.html"))
    return sorted(f for f in fs if TAG.search(open(f, encoding="utf-8").read()))


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    if sys.argv[1] == "--show":
        c = Counter((TAG.search(open(f, encoding="utf-8").read()).group(1) or " (none)").split("=")[-1].strip('"') for f in pages())
        for k, v in c.most_common():
            print(f"{v:3d} pages  {k}")
        return
    slug = sys.argv[1]
    css = open(os.path.join(ROOT, "race-week.css"), encoding="utf-8").read()
    if f'[data-race-week="{slug}"]' not in css:
        sys.exit(f"no [data-race-week=\"{slug}\"] block in race-week.css")
    n = 0
    for f in pages():
        s = open(f, encoding="utf-8").read()
        new = TAG.sub(lambda m: f'<html lang="en" data-race-week="{slug}"{m.group(2)}>', s, count=1)
        if new != s:
            open(f, "w", encoding="utf-8").write(new); n += 1
    print(f"{slug}: {n} pages switched")


if __name__ == "__main__":
    main()
