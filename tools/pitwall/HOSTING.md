# JP Pit Wall: hosting architecture (Phase 1F)

Status: **evaluated and prototyped locally. Nothing is deployed anywhere.** No OpenF1-derived file
has left this machine for any host, and none may until the licensing position is settled (below).

## 1. What the product needs from hosting

| Need | What it means here (measured on the packages we hold) |
|---|---|
| Static application | 55 files, 579 KiB raw, 262 KiB Brotli: HTML, CSS, ES modules, fonts, circuit traces. No server logic. |
| Replay packages | 165 to 529 small JSON files per session; 0.36 to 2.7 MiB Brotli per session (2.6 MiB for the Silverstone race). Files are fetched one chunk at a time as the cursor moves (30 s position chunks, core chunks with keyframes). |
| Many small requests | A seek fetches 3 to 4 files; 32× playback fetches about 1 file per second. Per-request latency matters more than bandwidth. |
| Caching | Chunks never change once built; an index says which chunks are current. Repeat visits and rewinds should cost nothing. |
| Privacy | Packages, geometry and derived locations are OpenF1-derived and private. App code is not. The two must be servable under different access rules. |
| Future live data | An authorised live provider would need a long-lived connection (WebSocket or server-sent events) fanning one feed out to viewers, plus the same static app. |
| Cost | A one-person project: near-zero at rest, no egress bill that grows with viewers. |

## 2. The release layout (built and tested)

`node tools/pitwall/build_release.mjs` writes `tools/pitwall/data/release/` (git-ignored):

```
/index.html                         shell; Cache-Control: no-cache (revalidated every visit, 304 when unchanged)
/app/<12-hex hash>/...              app, styles, fonts, circuit traces; public, max-age=1 year, immutable
/pack/<id>/index.json               package index; private, no-cache (revalidated; names the current chunks)
/pack/<id>/<dir>/<n>.<hash>.json    chunks, keyframes, positions, geometry; private, max-age=1 year, immutable
*.br / *.gz                         precompressed beside every text file (Brotli 11 / gzip 9)
_headers                            the same cache and security rules, in Cloudflare Pages / Netlify format
```

- **Invalidation is by name, never by purge.** A changed app gets a new hash directory; `index.html`
  names it. A rebuilt package gets new chunk names; its `index.json` names them. Old names stay valid
  until deleted, so a viewer mid-session is never broken by a deploy.
- **Brotli 11 is 22 to 23% smaller than gzip 9** on every package (Silverstone race: 2.59 vs 3.36 MiB).
  Edge servers compress on the fly at lower levels, so packages are compressed once, at build time.
- **Every module is preloaded** from the shell (`<link rel="modulepreload">`), so the browser fetches
  the module graph at once instead of discovering it import by import.
- `node tools/pitwall/serve.mjs 8771 --release` serves this tree exactly as a static host would:
  precompressed files by `Accept-Encoding`, the cache rules above, ETags and 304s, the security headers,
  127.0.0.1 only. **All 48 browser checks pass against it** (the same checks as the dev server).

Measured on a throttled phone (Pixel 7, CPU /4, slow 4G: 150 ms, 1.6 Mbit/s), Silverstone race at lap 23:

| | Dev server | Release build |
|---|---|---|
| First visit: ready | 2.8 s, 232 KiB | 2.4 s, 201 KiB |
| Repeat visit: ready | 1.8 s, 127 KiB | **0.6 s, 1 KiB** (27 of 29 from cache, 2 revalidations) |
| Seek to a new hour | 0.85 s, 117 KiB | 0.71 s, 64 KiB |

## 3. Options evaluated

**A. Netlify, the site's current host.** Same vendor and workflow as the journal. But Netlify deploys
this site from the *public* GitHub repository, so packages would have to be committed to a public repo:
ruled out for private data on that ground alone. Netlify's visitor password protection (one shared
password, not per person) needs a paid plan ([docs](https://docs.netlify.com/manage/security/secure-access-to-sites/site-protection/),
[knowledge base](https://www.netlify.com/knowledge-base/how-to-password-protect-a-netlify-site-or-deploy-previews/));
sources disagree on whether the `_headers` basic-auth route works on the free tier. No long-lived
connections for a live feed. Suitable later for the *public app shell only*, not for data.

**B. Cloudflare: static app + R2 object storage for packages + Access in front.** App on Workers static
assets or Pages; packages in a private R2 bucket, served by a small Worker that returns the stored
`.br` bytes with the stored `Content-Encoding`; the whole hostname behind Cloudflare Access (login by
email one-time code, allowlist of named people; free for under 50 users, per
[Cloudflare's plans](https://www.cloudflare.com/plans/sase-zero-trust.md)). R2 has no egress charge;
reads are $0.36 per million beyond 10 million a month free ([R2 pricing](https://developers.cloudflare.com/r2/pricing/)).
A live feed later fits the same platform (Workers WebSockets with a Durable Object fanning one upstream
connection out to viewers). Costs: a new vendor and about a hundred lines of Worker code to own;
serving precompressed files straight from static assets is not documented, and one community report
describes it going wrong ([thread](https://www.answeroverflow.com/m/1424150724312567881)), which is why
packages would go through the Worker and not the static-assets path. Not verified end to end: this
environment cannot reach Cloudflare.

**C. AWS: S3 + CloudFront + an auth layer** (Cognito, or signed cookies from a Lambda@Edge). Mature,
supports stored `Content-Encoding` on objects, fine-grained control. Costs: egress is billed per GB,
so cost grows with viewers; the most moving parts to configure and keep secure for one person.

**D. A small server (VPS) running the release server behind a TLS proxy and login.** Full control;
long-lived connections are natural. Costs: patching, uptime, backups and DDoS exposure become JP's
job; a single machine is a single point of failure; slower for distant viewers without a CDN.

**E. Stay local (today).** Zero exposure and zero cost; usable only on the machine that holds the data.

## 4. Recommendation

**B, Cloudflare, when (and only when) deployment is authorised.** It is the only option that gives, at
the same time: an identity gate on the whole hostname without building login code; private object
storage kept apart from the public app; no egress cost as viewers grow; edge caching for many small
requests; and a path to live data on the same platform. The release layout above is host-neutral:
the same tree and `_headers` file would also serve from Netlify or S3, so this choice is not locked in.

Until then the recommendation is **E (local only)**, which is what the licensing position requires.
Serving packages even to JP alone through a third-party host means uploading OpenF1-derived data
to that host; whether that counts as personal use is part of the open question and is JP's decision,
not an engineering one.

## 5. What can and cannot be deployed under the current permissions

| Material | Deployable now? | Why |
|---|---|---|
| Replay packages, raw JPSF events, OpenF1 caches (`data/pack`, `data/jpsf`, `data/*`) | **No** | OpenF1-derived; personal use only. Git-ignored; never committed. |
| Pit-lane geometry and derived car locations (`data/geometry`, `derived.jsonl`) | **No** | Derived from OpenF1 positions. Git-ignored. |
| The release tree (`data/release`) | **No** | Contains the packages. Git-ignored. |
| App code, styles, tests (synthetic fixtures since 1F) | Yes, technically | Contains no session data, but is useless without packages; there is no reason to deploy it alone. |
| Fonts | Yes | SIL Open Font License, already on the site. |
| Circuit traces (`data/trackmap`) | Already public on the site | From F1 live-timing circuit data via the MultiViewer API (stated in each file), not OpenF1. Its own licensing has not been reviewed in Pit Wall work. |
| `formats.json` segment timings | Public copy: **invented placeholders only** | Since the Phase 1 closure the public file holds invented segment lengths, marked `_placeholder`. The measured copy is private (`data/formats.json`); the adapter warns if it ever falls back to the placeholders. |
| Validation figures in the docs (PITLANE.md, PHASE0 reports, JPSF.md examples) | Public copy: **figures removed** | Replaced with qualitative statements or clearly invented examples; the measured figures are kept privately in `data/private-docs/`. Sizes and speeds of our own files and code are engineering measurements and stay. |
| Real-session expectations in tests (event times, fault windows, counts) and replay moments | Public copy: **moved to private files** | `data/reference/expect.json` and `data/reference/moments.json`, git-ignored; the real-session tests skip without them. |
| Earlier commits of the working branch | **Rewritten** (Phase 1 closure, JP's authorisation) | Every version of every Pit Wall file in the working branch's history was rewritten with the same replacements and rescanned against the real data. A rewrite cannot remove copies already made: existing clones, forks, GitHub's cached views, or the pre-rewrite commits GitHub may keep reachable by their hashes for a time. |

A paid OpenF1 subscription is **not** assumed to grant redistribution rights. No endpoint anywhere
exposes restricted data: the only server is `serve.mjs`, which binds 127.0.0.1 and refuses other Host
headers.

## 6. Blockers before any public deployment

1. **Licence.** Written permission to publish or redistribute the data (from OpenF1 and, as needed, the
   upstream rights holder), or an authorised provider whose terms allow it. Nothing below matters first.
2. **The public repo stays free of OpenF1-derived content**: formats.json, doc figures, test expectations
   and git history were cleaned at the Phase 1 closure; every later change is scanned the same way.
3. **Access control** (Cloudflare Access or equivalent) configured and tested with a non-allowlisted account.
4. **Worker for packages** written and tested against R2 with stored encodings; the 48 browser checks run
   against the deployed host.
5. **Circuit-trace licensing** reviewed (shared with the public site).
6. **A takedown path**: a deploy that removes packages within minutes, tested.
