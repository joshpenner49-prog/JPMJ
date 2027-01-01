#!/usr/bin/env python3
"""Check that nothing OpenF1-derived is in the public repository.

Compares text in the repo against the private JPSF data on this machine (tools/pitwall/data/jpsf,
git-ignored) and reports:
  rc    a real race-control message, or a piece of one, that names a car or a time
        (wording with no digits, such as "SAFETY CAR DEPLOYED", is fixed vocabulary and allowed)
  lap   a real lap, sector or gap time written m:ss.mmm
  num   a real value written with three decimals (ss.mmm)
  time  a real race-control or track-status timestamp (ISO, to the second)

Usage:
  python3 tools/pitwall/check_public.py                  tracked and untracked, non-ignored files
  python3 tools/pitwall/check_public.py A..B             every version of every file in commits A..B
Exit status 1 if anything is found. Only the file, kind and matched text are printed, so the
report itself can be shared.

Three-decimal values invented for the tests can collide by chance with one of the tens of
thousands of real values; those invented values are listed in ALLOWED below after checking.
"""
import collections, glob, json, os, re, subprocess, sys
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
SCOPE = ["tools/pitwall"]
# Invented test values that happen to equal a real value (checked by hand: round numbers).
ALLOWED = {"1:15.500", "1:30.000", "1:33.000", "1.500", "3.100", "10.500", "30.100", "30.200", "59.500"}

RC_RE = re.compile(r"[A-Z][A-Z0-9 ().,:'/&-]{11,}[A-Z0-9)]")
LAP_RE = re.compile(r"(?<![\d.:])\d{1,2}:[0-5]\d\.\d{3}(?![\d.])")
DEC_RE = re.compile(r"(?<![\d.:])\d{1,4}\.\d{3}(?![\d.])")
ISO_RE = re.compile(r"20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d")


def git(*a):
    return subprocess.run(["git", "-C", REPO, *a], capture_output=True, check=True).stdout


def real_data():
    msgs, nums, stamps = set(), set(), set()

    def walk(o):
        if isinstance(o, dict):
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
        elif isinstance(o, float):
            nums.add(round(o, 3))

    files = glob.glob(os.path.join(HERE, "data", "jpsf", "*", "events.jsonl"))
    if not files:
        sys.exit("no private data in tools/pitwall/data/jpsf: nothing to compare against")
    for f in files:
        for line in open(f, encoding="utf-8"):
            if not line.strip():
                continue
            e = json.loads(line)
            if e["kind"] == "race_control" and e["data"].get("message"):
                msgs.add(e["data"]["message"])
            if e["kind"] in ("race_control", "track_status", "session_status"):
                stamps.add(datetime.fromtimestamp(e["t"] / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S"))
            walk(e.get("data"))
            walk(e.get("derived"))
    lap = lambda s: f"{int(s // 60)}:{s % 60:06.3f}"
    txt = {f"{n:.3f}" for n in nums if n >= 1} | {lap(n) for n in nums if 60 <= n < 600}
    return msgs, txt, stamps, len(files)


def blobs(rng):
    """(label, text) for every file to check."""
    if rng is None:
        for p in git("ls-files", "-co", "--exclude-standard", "--", *SCOPE).decode().splitlines():
            full = os.path.join(REPO, p)
            if os.path.isfile(full):
                yield p, open(full, "rb").read()
        return
    seen = set()
    for c in git("rev-list", "--reverse", rng).decode().split():
        for line in git("ls-tree", "-r", c, "--", *SCOPE).decode().splitlines():
            meta, p = line.split("\t", 1)
            sha = meta.split()[2]
            if sha not in seen:
                seen.add(sha)
                yield f"{p} @{c[:7]}", git("cat-file", "blob", sha)


def main():
    rng = sys.argv[1] if len(sys.argv) > 1 else None
    msgs, txt, stamps, n = real_data()
    long_msgs = [m for m in msgs if len(m) >= 14]
    hits = collections.defaultdict(set)
    count = 0
    for label, raw in blobs(rng):
        count += 1
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            continue
        for m in RC_RE.finditer(text):
            t = m.group(0).strip()
            if not re.search(r"\d", t) or not re.search(r"[A-Z]{3,}.*[A-Z]{3,}", t):
                continue
            if any(t in rm for rm in msgs) or any(rm in t for rm in long_msgs):
                hits[("rc", t)].add(label)
        for m in LAP_RE.finditer(text):
            if m.group(0) in txt and m.group(0) not in ALLOWED:
                hits[("lap", m.group(0))].add(label)
        for m in DEC_RE.finditer(text):
            if m.group(0) in txt and m.group(0) not in ALLOWED:
                hits[("num", m.group(0))].add(label)
        for m in ISO_RE.finditer(text):
            if m.group(0) in stamps:
                hits[("time", m.group(0))].add(label)
    print(f"compared {count} files against {n} private sessions "
          f"({len(msgs)} race-control messages, {len(txt)} timing values, {len(stamps)} event times)")
    for (kind, t), where in sorted(hits.items()):
        print(f"  {kind:4} {t!r}: {', '.join(sorted(where))}")
    print("clean" if not hits else f"{len(hits)} findings")
    sys.exit(1 if hits else 0)


if __name__ == "__main__":
    main()
