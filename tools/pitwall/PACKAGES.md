# Session packages (Phase 1A)

How a JPSF session reaches the browser without downloading the whole session. Code:
`src/pack.mjs` (format, encoder, decoder), `src/replay.mjs` (the browser loader),
`build_pack.mjs` (builder CLI), tests in `test/replay.test.mjs`.

Packages built from OpenF1 data live in `tools/pitwall/data/pack/` and are git-ignored with the
rest of the provider data. They are not published anywhere.

## Layout

```
data/pack/<session>/
  index.json       package version, the manifest, span, chunk tables with sizes
  core/0000.json   non-position events available in a 5-minute chunk (plain JPSF events)
  kf/0000.json     keyframe at the start of core chunk 0000
  pos/00000.json   positions in a 30-second chunk, in columns, plus each car's last earlier sample
  geometry.json    the circuit's learnt pit lane for drawing (derived; PITLANE.md), when available
```

Derived car locations (`derived.jsonl`, from `derive_locations.mjs`) are packed with the session's
events, as core events.

- **Available time.** An event goes in the chunk of the moment it can first affect a snapshot:
  its `t`, except a pit stop, which is shown "in the pit lane" from `entry_t`.
- **Keyframe** at time K = everything a store needs from before K: the whole cumulative history
  (laps, deletions, stints, pits, race control, flags, session status, results) plus the newest
  event of each latest-only series (gap, order, weather, car data). Positions are not in
  keyframes; each position chunk carries the last sample of every car before it instead.
- **Positions** per car: time, x and y as differences from the previous sample, z as is. The builder
  decodes every chunk and refuses to write one that does not give back the original events exactly.
- **Streams.** A stream the manifest does not declare is declared available in the package if the
  recording contains it (the store would otherwise judge that from events not loaded yet).

## The guarantee

For any T inside the package, a store holding `kf[i]` + `core[i..j]` (j covering T) + the position
chunk containing T gives exactly the snapshot of a store holding the whole session. The same rule
lets the loader compact the store behind the cursor (`SessionStore.compact`) without changing
anything shown from the cut onwards.

Tested on all nine sessions: every event in exactly one chunk; 30 cold seeks per session and a
900-step playback with rewinds and jumps per session, compared field by field with the whole session.

## Loader behaviour (`ReplaySource`)

| Situation | What it does | What the interface gets |
|---|---|---|
| Open | Fetches `index.json` only (12 kB compressed for the largest race) | Span, manifest, chunk table |
| Seek anywhere | Keyframe + core chunk + position chunk, in parallel | `status.core: "loading"` and no snapshot until ready |
| Play forwards | Next chunks ingested into the same store; prefetch 90 s ahead (scaled by speed) | Uninterrupted |
| Behind the cursor | Compacted every 2 minutes, keeping a 2-minute rewind buffer | Memory flat |
| Rewind within 2 min | Instant | |
| Rewind further, or jump far ahead | Rebuild from the nearest keyframe | Short "loading" |
| Rapid scrubbing | Only the last requested time is completed | |
| Positions not loaded yet | Snapshot shown; every car's map position withheld | car `state: "loading"`, x/y null |
| A file fails (404, network) | Error recorded per file; retried on the next seek | `status.*: "error"` with the file and reason |
| Session without positions | Never fetched | `"unavailable"` |
| Outside the recording | Nothing fetched | `"outside"` |

## Measured

Sizes of our own package files (engineering measurements; the event counts behind them are in the
private record):

| Session | Original | Whole package, gzip | Cold seek (worst of 30), gzip | Events held in playback |
|---|---|---|---|---|
| Silverstone 2026 race | 95.6 MB | 3.6 MB | 97 kB | about 3% of the session |
| Melbourne 2023 race | 116.6 MB | 3.4 MB | 75 kB | about 2–3% |
| Monaco 2026 qualifying | 46.9 MB | 1.2 MB | 35 kB | about 6% |

In Chromium, emulating a Pixel 7 on slow 4G (1.6 Mbit/s, 150 ms latency) with the CPU slowed 4×,
served with gzip as a normal web host does: open 0.2 s; seek to 60% of the race 0.5–0.8 s;
rewind 30 minutes 0.45–0.7 s; each replay frame (seek + snapshot) 1.3–2.6 ms.

## Limits

- Historical files only: a package needs the whole recording. Live sessions will feed the store
  directly (no packages).
- Corrections (two versions of one event id) are refused by the builder; historical OpenF1 files
  have none.
- Keyframes repeat the cumulative history, so storage is about 2–3× the core data (8.8 MB raw,
  0.8 MB gzip for Silverstone). Downloads are not affected: a seek fetches one keyframe.
- The responses must be served compressed (any normal web host does). Uncompressed, a cold seek
  on slow 4G took 3–5 s.
- Where the packages will be hosted is a Phase 1C decision. Under the current OpenF1 position they
  can only be used locally.
