/* Phase 1A: session packages and the replay source.
   The one rule: a replay built from chunks must show exactly what the whole session shows, at
   every time it says it is ready, and must say so when it is not ready.
   Part 1 uses invented data. Part 2 uses the packaged real sessions in tools/pitwall/data/pack/
   (git-ignored; skipped when absent): build them with build_pack.mjs. */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SessionStore } from "../src/store.mjs";
import { buildPackage, decodePositions, availableAt } from "../src/pack.mjs";
import { ReplaySource } from "../src/replay.mjs";
import { manifest, ev, smallRace, T0, S } from "./helpers.mjs";

const PACKS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "pack");
const JPSF = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "jpsf");

function rng(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const plain = (snap) => { const s = JSON.parse(JSON.stringify(snap)); delete s.map.positions; return s; };
function memLoader(files, { delay = 0, fail = new Set(), log = [] } = {}) {
  return async (rel) => {
    log.push(rel);
    if (delay) await new Promise((r) => setTimeout(r, delay));
    if (fail.has(rel)) throw new Error("404 Not Found for " + rel);
    if (rel === "index.json") return JSON.parse(JSON.stringify(files.index));
    if (!files.files.has(rel)) throw new Error("404 Not Found for " + rel);
    return JSON.parse(JSON.stringify(files.files.get(rel)));
  };
}

/* ---------- invented data ---------- */

function simWithPositions() {
  const E = smallRace();
  for (const d of [1, 2, 3]) for (let t = T0 + 1000; t < T0 + 300 * S; t += 270) {
    if (d === 3 && t > T0 + 120 * S && t < T0 + 200 * S) continue; // car 3: an 80 s hole in its positions
    E.push(ev("position", t, d, { x: Math.round(1000 * Math.cos(t / 9000)) + d, y: Math.round(800 * Math.sin(t / 9000)), z: d === 2 ? null : 5 }));
  }
  E.push(ev("pit", T0 + 150 * S, 2, { lap: 2, entry_t: T0 + 128 * S, exit_t: T0 + 150 * S, lane_s: 22, stop_s: null }));
  for (let t = T0 + 4000; t < T0 + 280 * S; t += 4000) for (const d of [1, 2, 3]) E.push(ev("gap", t, d, { to_leader: { s: d - 1, laps: 0 }, interval: { s: d === 1 ? 0 : 1, laps: 0 } }));
  return E;
}
const SIM = () => manifest({ streams: { positions: { available: true }, timing: { available: true } } });

describe("store.compact", () => {
  test("snapshots from the cut onwards are unchanged; older latest-only history is dropped", () => {
    const E = simWithPositions();
    const full = new SessionStore(SIM()); full.ingest(E);
    const cut = new SessionStore(SIM()); cut.ingest(E);
    const removed = cut.compact(T0 + 150 * S);
    assert.ok(removed > 1000, `removed ${removed}`);
    for (const T of [150, 151, 170, 200, 260, 299, 400].map((x) => T0 + x * S)) assert.deepEqual(cut.snapshot(T), full.snapshot(T), `at +${(T - T0) / S}s`);
    // car 3 had no sample for 30 s before the cut: its last one (and its age) survive
    assert.equal(cut.snapshot(T0 + 150 * S).map.cars.find((c) => c.driver === 3).t, full.snapshot(T0 + 150 * S).map.cars.find((c) => c.driver === 3).t);
  });
  test("laps, stints, race control and session status are never compacted", () => {
    const s = new SessionStore(SIM()); s.ingest(smallRace());
    s.compact(T0 + 10000 * S);
    for (const k of ["lap", "stint", "race_control", "session_status", "pit", "result"]) {
      const n = smallRace().filter((e) => e.kind === k).length;
      const held = [...s.byId.values()].filter((e) => e.kind === k).length;
      assert.equal(held, n, k);
    }
  });
});

describe("package format", () => {
  const E = simWithPositions();
  const pkg = buildPackage(SIM(), E, { coreMs: 60000, posMs: 10000 });
  test("lossless: chunks decode to exactly the original events", () => {
    const back = [];
    for (const c of pkg.index.core.chunks) back.push(...pkg.files.get(c.file));
    for (const c of pkg.index.positions.chunks) {
      const body = pkg.files.get(c.file);
      back.push(...decodePositions(body).slice(body.carry.length));
    }
    const key = (e) => JSON.stringify(e);
    assert.deepEqual(back.map(key).sort(), E.map(key).sort());
  });
  test("each chunk holds exactly the events available in it; pits by pit-lane entry", () => {
    for (const c of pkg.index.core.chunks) for (const e of pkg.files.get(c.file)) assert.ok(availableAt(e) >= c.from && availableAt(e) < c.to);
    const pit = E.find((e) => e.kind === "pit");
    assert.equal(availableAt(pit), pit.data.entry_t);
  });
  test("a keyframe has no position events and one event per latest-only series", () => {
    const kf = pkg.files.get(pkg.index.keyframes[3].file);
    assert.equal(kf.events.filter((e) => e.kind === "position").length, 0);
    assert.equal(kf.events.filter((e) => e.kind === "gap").length, 3);
  });
  test("duplicate ids are refused rather than packed", () => {
    assert.throws(() => buildPackage(SIM(), [...E, E[0]]), /duplicate/);
  });
});

describe("replay source (invented data)", () => {
  const E = simWithPositions();
  const pkg = buildPackage(SIM(), E, { coreMs: 60000, posMs: 10000 });
  const full = new SessionStore(SIM()); full.ingest(E);

  test("a cold seek anywhere equals the whole session", async () => {
    const r = rng(3);
    for (let n = 0; n < 40; n++) {
      const T = Math.round(pkg.index.span.from + r() * (pkg.index.span.to - pkg.index.span.from - 1));
      const src = await ReplaySource.open(memLoader(pkg));
      const st = await src.seek(T);
      assert.equal(st.core, "ready");
      assert.deepEqual(plain(src.snapshot(T).snapshot), plain(full.snapshot(T)), `T=${T - T0}`);
    }
  });
  test("before data arrives: no snapshot; positions late: cars withheld, labelled loading", async () => {
    const log = [];
    const src = await ReplaySource.open(memLoader(pkg, { delay: 20, log }));
    const T = T0 + 100 * S;
    const p = src.seek(T);
    assert.equal(src.status(T).core, "loading");
    assert.equal(src.snapshot(T).snapshot, null);
    await p;
    assert.equal(src.status(T).positions, "ready");
    // move to a time whose position chunk is not loaded yet; the core is (same core chunk)
    const T2 = T0 + 115 * S;
    const s2 = src.snapshot(T2);
    assert.equal(s2.status.core, "ready");
    assert.equal(s2.status.positions, "loading");
    for (const c of s2.snapshot.map.cars) { assert.equal(c.state, "loading"); assert.equal(c.x, null); }
    for (const row of s2.snapshot.tower) assert.equal(row.position_xy.state, "loading");
  });
  test("a missing file is an error state, not an empty map; it can be retried", async () => {
    const T = T0 + 100 * S;
    const posFile = pkg.index.positions.chunks.find((c) => T >= c.from && T < c.to).file;
    const fail = new Set([posFile]);
    const src = await ReplaySource.open(memLoader(pkg, { fail }));
    const st = await src.seek(T);
    assert.equal(st.core, "ready");
    assert.equal(st.positions, "error");
    assert.match(st.errors[0], /404/);
    assert.equal(src.snapshot(T).snapshot.map.cars[0].state, "error");
    fail.clear();
    const again = await src.seek(T + 1);
    assert.equal(again.positions, "ready");
  });
  test("a session without positions says unavailable, everywhere", async () => {
    const noPos = E.filter((e) => e.kind !== "position");
    const m = manifest({ streams: { positions: { available: false, note: "none" } } });
    const src = await ReplaySource.open(memLoader(buildPackage(m, noPos, { coreMs: 60000 })));
    const st = await src.seek(T0 + 60 * S);
    assert.equal(st.positions, "unavailable");
    assert.equal(src.snapshot(T0 + 60 * S).snapshot.map.cars[0].state, "unavailable");
  });
  test("outside the package: neither ready nor loading", async () => {
    const src = await ReplaySource.open(memLoader(pkg));
    assert.equal((await src.seek(pkg.index.span.to + 1)).core, "outside");
  });
  test("rapid scrubbing settles on the last time asked for", async () => {
    const src = await ReplaySource.open(memLoader(pkg, { delay: 5 }));
    const times = [30, 250, 90, 170, 60, 210].map((x) => T0 + x * S);
    const all = times.map((T) => src.seek(T));
    await Promise.all(all);
    const last = times[times.length - 1];
    assert.equal(src.status(last).core, "ready");
    assert.deepEqual(plain(src.snapshot(last).snapshot), plain(full.snapshot(last)));
  });
});

/* ---------- real sessions ---------- */

const real = fs.existsSync(PACKS) ? fs.readdirSync(PACKS).filter((d) => fs.existsSync(path.join(PACKS, d, "index.json")) && fs.existsSync(path.join(JPSF, d, "events.jsonl"))) : [];
const diskLoader = (id, log) => async (rel) => { if (log) log.push(rel); return JSON.parse(fs.readFileSync(path.join(PACKS, id, rel), "utf8")); };

for (const id of real) {
  describe(`package ${id} (real session)`, () => {
    const manifestFile = JSON.parse(fs.readFileSync(path.join(JPSF, id, "manifest.json"), "utf8"));
    const events = fs.readFileSync(path.join(JPSF, id, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const derivedFile = path.join(JPSF, id, "derived.jsonl");
    if (fs.existsSync(derivedFile)) events.push(...fs.readFileSync(derivedFile, "utf8").trim().split("\n").map((l) => JSON.parse(l)));
    const full = new SessionStore(manifestFile);
    full.ingest(events);
    const index = JSON.parse(fs.readFileSync(path.join(PACKS, id, "index.json"), "utf8"));
    const s0 = manifestFile.session.scheduled_start - 600 * S, s1 = Math.min(index.span.to - 1, manifestFile.session.scheduled_end + 3600 * S);

    test("lossless: every event of the session is in exactly one chunk, unchanged", () => {
      const n = index.core.chunks.reduce((a, c) => a + c.events, 0) + index.positions.chunks.reduce((a, c) => a + c.events, 0);
      assert.equal(n, events.length);
      const r = rng(11), byId = new Map(events.map((e) => [e.id, e]));
      for (let k = 0; k < 12; k++) {
        const c = index.positions.chunks[Math.floor(r() * index.positions.chunks.length)];
        const body = JSON.parse(fs.readFileSync(path.join(PACKS, id, c.file), "utf8"));
        for (const e of decodePositions(body)) assert.deepEqual(e, byId.get(e.id));
      }
    });

    test("cold seek: 30 random times equal the whole session, from at most 3 files", async () => {
      const r = rng(Number(id));
      let worst = 0;
      for (let n = 0; n < 30; n++) {
        const T = Math.round(s0 + r() * (s1 - s0));
        const log = [];
        const src = await ReplaySource.open(diskLoader(id, log));
        const st = await src.seek(T);
        assert.equal(st.core, "ready");
        assert.ok(st.positions === "ready" || st.positions === "unavailable");
        assert.deepEqual(plain(src.snapshot(T).snapshot), plain(full.snapshot(T)), `T=${new Date(T).toISOString()}`);
        assert.ok(log.length - 1 <= 3, log.join(" "));
        worst = Math.max(worst, src.stats.gzip_bytes);
      }
      console.log(`# ${id}: worst cold seek ${(worst / 1e3).toFixed(0)} kB compressed`);
      assert.ok(worst < 250e3, `cold seek needs ${worst} bytes`);
    });

    test("playback with rewinds and jumps: identical at every checked step, memory flat", async () => {
      const src = await ReplaySource.open(diskLoader(id));
      const r = rng(Number(id) + 1);
      let T = Math.round(s0 + r() * (s1 - s0) * 0.3);
      let maxHeld = 0, checks = 0;
      for (let step = 0; step < 900; step++) {
        // mostly 1 s ticks at 4x; now and then a rewind, a short jump, or a long jump either way
        const x = r();
        if (x < 0.01) T -= 30 * S; else if (x < 0.015) T -= 900 * S; else if (x < 0.02) T += 1800 * S; else T += 4 * S;
        T = Math.max(s0, Math.min(s1, T));
        src.prefetch(T, 4);
        const st = await src.seek(T);
        assert.equal(st.core, "ready");
        if (step % 15 === 0 || x < 0.02) {
          assert.deepEqual(plain(src.snapshot(T).snapshot), plain(full.snapshot(T)), `step ${step} T=${new Date(T).toISOString()}`);
          checks++;
        }
        maxHeld = Math.max(maxHeld, src.heldEvents());
      }
      console.log(`# ${id}: ${checks} checks, ${src.stats.rebuilds} rebuilds, at most ${maxHeld} events held (session ${events.length}), ${(src.stats.gzip_bytes / 1e6).toFixed(2)} MB compressed loaded`);
      assert.ok(maxHeld < 60000, `held ${maxHeld}`);
    });

    test("fast playback with prefetch every frame: each file is fetched once (no cache thrashing)", async () => {
      for (const rate of [8, 32]) {
        const log = [];
        const src = await ReplaySource.open(diskLoader(id, log));
        let T = Math.round(s0 + (s1 - s0) * 0.2);
        const end = Math.min(s1, T + 1200 * S);
        while (T < end) {
          src.prefetch(T, rate); // as the page does, every frame (60 a second)
          await src.seek(T);
          await new Promise((res) => setImmediate(res));
          T += Math.round((1000 / 60) * rate);
        }
        const dup = log.length - new Set(log).size;
        assert.equal(dup, 0, `${rate}x: ${log.length} loads, ${dup} repeated`);
      }
    });
  });
}
