# JP Pit Wall browser checks

Drive the real command centre in Chromium and compare what it shows with the replay engine's snapshot
for the same moment, computed independently in Node from the same package. They need the private,
git-ignored packages in `data/pack/` and moments in `data/reference/moments.json`, so they are not part
of the `node --test` suite.

```
node tools/pitwall/serve.mjs &                                           # 127.0.0.1:8770
node --max-old-space-size=8000 tools/pitwall/test/browser/run.mjs [outdir]
node tools/pitwall/test/browser/run.mjs --list                           # modules and sections
node tools/pitwall/test/browser/run.mjs --only s17,22                    # some modules only
PITWALL_URL=http://127.0.0.1:8771 node ... run.mjs                       # against the release build
```

`test/app.check.mjs` still works and runs the same thing.

## Layout

- `lib.mjs`: shared helpers (open a page, jump, compare the map, tower and side column with the engine,
  device emulation). Moved unchanged from the original single script.
- `checks/NN-sX-*.mjs`: one module per check section, in the original order. `sX` is the original
  section number (`s10` is the 1D tower section and `sp1`..`sp4` the Phase 1 closure requirements,
  as in the original numbering). Each exports `section`, `title` and `run({ browser, check, shot })`.
- `run.mjs`: runs the modules in order on one Chromium. A module that throws is reported as a failed
  check of its own (`<module>: did not complete`) and the run continues; the original script stopped
  at the first exception.

## Reports

With an `outdir`: `results.json` (the flat list of checks, as before), `report.json` (per module:
checks, time, any error) and the screenshots. Without one, `report.json` goes to
`data/browser-checks/` (git-ignored).

## Split verification (Phase 2.0)

The split was done by a script that moved every line of every section unchanged and then compared
the moved lines with the original body: identical. The 53 checks keep their names; the full run on
the dev server and on the release build is in PHASE2-0-REPORT.md.
