#!/usr/bin/env python3
"""Put a festive layer over the current theme, or take it off.

  python3 tools/set_festive.py christmas 2027-01-02   # on, until that date
  python3 tools/set_festive.py off
  python3 tools/set_festive.py --show

Sets data-festive (and data-festive-until) on <html> in every page, next to
data-race-week, so the theme underneath is untouched. script.js drops the
layer in the browser from the "until" date on, so it comes off by itself even
before the site is redeployed; run "off" and redeploy after that to tidy up.
"""
import os, re, sys, datetime
from collections import Counter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from set_theme import TAG, pages, ROOT  # noqa: E402


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    arg = sys.argv[1]
    if arg == "--show":
        c = Counter((TAG.search(open(f, encoding="utf-8").read()).group(2) or " (none)").strip() for f in pages())
        for k, v in c.most_common():
            print(f"{v:3d} pages  {k}")
        return
    if arg == "off":
        extra = ""
    else:
        css = open(os.path.join(ROOT, "race-week.css"), encoding="utf-8").read()
        if f'[data-festive="{arg}"]' not in css:
            sys.exit(f'no [data-festive="{arg}"] block in race-week.css')
        if len(sys.argv) < 3:
            sys.exit("give the date it comes off, e.g. 2027-01-02")
        until = datetime.date.fromisoformat(sys.argv[2]).isoformat()
        extra = f' data-festive="{arg}" data-festive-until="{until}"'
    n = 0
    for f in pages():
        s = open(f, encoding="utf-8").read()
        new = TAG.sub(lambda m: f'<html lang="en"{m.group(1) or ""}{extra}>', s, count=1)
        if new != s:
            open(f, "w", encoding="utf-8").write(new); n += 1
    print(f"{arg}: {n} pages updated")


if __name__ == "__main__":
    main()
