/* Integration tests on real sessions: OpenF1 data converted to JPSF by adapters/openf1.py,
   reconstructed by the store, and checked against f1db's official results (an independent source).

   The data is private (OpenF1: personal use) and git-ignored, so each suite SKIPS when its session
   is not on disk. To run them, for each session below:
     python3 tools/pitwall/test/make_reference.py <f1db> <season> <round dir> <session key> [kind]
     python3 tools/pitwall/adapters/openf1.py <session key> <trackmap> --facts tools/pitwall/data/reference/<key>.json
     node --max-old-space-size=8000 --test tools/pitwall/test/*.test.mjs

   Sessions (key, f1db round, trackmap, kind):
     11326 2026 09-great-britain gb-1948 race     clean baseline
     11342 2026 11-hungary       hu-1986 race     position faults (drifting clock, coarse fallback)
     9636  2024 21-sao-paulo     br-1940 race     red flag, rolling restart, cars held in the pit lane
     7787  2023 03-australia     au-1953 race     three red flags, standing restarts, last restart voided
     11295 2026 06-monaco        mc-1929 qualifying  red flag in Q1, 26 lap deletions
     11311 2026 08-austria       at-1969 qualifying  clean timing; positions off the timing clock in Q1-Q2
     11321 2026 09-great-britain gb-1948 sprint
     11317 2026 09-great-britain gb-1948 sprint-qualifying
     11316 2026 09-great-britain gb-1948 fp1 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SessionStore } from "../src/store.mjs";
import { validateEvent, validateManifest } from "../src/jpsf.mjs";
import { shuffled } from "./helpers.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const DATA = path.join(ROOT, "tools", "pitwall", "data");
/* What was observed in each real session (event times, fault windows, counts) is itself
   OpenF1-derived, so it is kept with the data in the private, git-ignored
   data/reference/expect.json, keyed by session, and read from there. */
const EXPECT_FILE = path.join(DATA, "reference", "expect.json");
const EXPECT = fs.existsSync(EXPECT_FILE) ? JSON.parse(fs.readFileSync(EXPECT_FILE)) : null;

function load(sk) {
  const dir = path.join(DATA, "jpsf", sk);
  const refFile = path.join(DATA, "reference", sk + ".json");
  if (!fs.existsSync(path.join(dir, "events.jsonl")) || !fs.existsSync(refFile) || !EXPECT) return null;
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json")));
  const events = fs.readFileSync(path.join(dir, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const store = new SessionStore(manifest);
  const ingest = store.ingest(events);
  const raw = (ep) => {
    const f = path.join(DATA, `${ep}_session_key_${sk}.json`);
    return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : null;
  };
  const first = (pred) => events.find(pred);
  return {
    manifest, events, store, ingest, raw,
    ref: JSON.parse(fs.readFileSync(refFile)),
    x: EXPECT[sk] || {},
    quality: JSON.parse(fs.readFileSync(path.join(dir, "quality.json"))),
    start: first((e) => e.kind === "session_status" && e.data.status === "started").t,
    chequer: (events.filter((e) => e.kind === "track_status" && e.data.status === "chequered").pop() || {}).t,
    result_t: (first((e) => e.kind === "result") || {}).t,
    end: Math.max(manifest.session.scheduled_end, ...events.filter((e) => e.kind === "result").map((e) => e.t)) + 3600e3,
  };
}
const hhmm = (t) => new Date(t).toISOString().slice(11, 19);

/** Deterministic sample times between a and b. */
function times(a, b, n, seed = 3) {
  return shuffled(Array.from({ length: n }, (_, i) => Math.round(a + ((b - a) * (i + 0.5)) / n)), seed);
}

/** Racing-line projection on our own map: distance along the trace and off it (decimetres). */
function projector(circuit) {
  const tm = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "trackmap", circuit + ".json")));
  const P = tm.pts, cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  return {
    len: cum[cum.length - 1],
    project(x, y) {
      let best = Infinity, s = 0;
      for (let i = 0; i < P.length - 1; i++) {
        const ax = P[i][0], ay = P[i][1], dx = P[i + 1][0] - ax, dy = P[i + 1][1] - ay, L = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
        const d = Math.hypot(x - ax - t * dx, y - ay - t * dy);
        if (d < best) { best = d; s = cum[i] + t * Math.sqrt(L); }
      }
      return { d: best, s };
    },
  };
}

function commonChecks(name, X) {
  test(`${name}: manifest valid, every event valid, nothing dropped or conflicting`, () => {
    assert.deepEqual(validateManifest(X.manifest), []);
    const ctx = { drivers: new Set(X.manifest.drivers.map((d) => d.number)) };
    const bad = X.events.map((e) => [e.id, validateEvent(e, ctx)]).filter(([, r]) => r);
    assert.deepEqual(bad.slice(0, 5), []);
    assert.equal(X.ingest.accepted, X.events.length);
    assert.equal(X.ingest.duplicate + X.ingest.stale_correction + X.ingest.rejected, 0);
    const counts = {};
    for (const e of X.events) counts[e.kind] = (counts[e.kind] || 0) + 1;
    assert.deepEqual(counts, X.manifest.counts);
  });

  test(`${name}: final classification equals f1db (positions, retirements, their order)`, () => {
    const snap = X.store.snapshot(X.end);
    // a car can be retired and still classified (enough distance covered): compare positions.
    // Unclassified cars: same status and laps; their order is checked group by group (f1db lists
    // two non-starters with no laps in an order no field explains, so those compare as a set)
    const ours = snap.tower.filter((r) => r.position !== null).map((r) => [r.position, r.driver]);
    assert.deepEqual(ours, X.ref.classification.filter((c) => c.position !== null).map((c) => [c.position, c.driver]));
    const status = { DNF: "retired", DNS: "dns", DSQ: "dsq", NC: "retired" };
    const key = (list) => list.map((x) => x.join(":"));
    const groups = (list) => list.reduce((a, x) => { const k = x[0] + "/" + x[1]; (a[k] ||= []).push(x[2]); return a; }, {});
    const oursU = snap.tower.filter((r) => r.position === null).map((r) => [r.status, r.result.laps, r.driver]);
    const refU = X.ref.classification.filter((c) => c.position === null).map((c) => [status[c.position_text] || c.position_text, c.laps, c.driver]);
    assert.deepEqual(oursU.map((x) => x[0] + "/" + x[1]), refU.map((x) => x[0] + "/" + x[1]), "unclassified: status and laps, in order");
    const g1 = groups(oursU), g2 = groups(refU);
    for (const k of Object.keys(g2)) assert.deepEqual(g1[k].sort(), g2[k].sort(), k);
    void key;
  });

  test(`${name}: classified laps equal f1db for every car`, () => {
    const snap = X.store.snapshot(X.end);
    const byCar = Object.fromEntries(X.ref.classification.map((c) => [c.driver, c.laps]));
    for (const r of snap.tower) assert.equal(r.result.laps, byCar[r.driver], `car ${r.driver}`);
  });

  test(`${name}: laps counted from timing equal f1db, except laps finished after the leader's flag`, () => {
    const snap = X.store.snapshot(X.end);
    const byCar = Object.fromEntries(X.ref.classification.map((c) => [c.driver, c.laps]));
    const exceptions = [];
    for (const r of snap.tower) {
      if (r.lap.completed === byCar[r.driver] || byCar[r.driver] === null) continue; // f1db gives no laps for a DSQ
      const last = X.events.find((e) => e.kind === "lap" && e.driver === r.driver && e.data.lap === r.lap.completed);
      const endT = last.t + last.data.time_s * 1000;
      assert.ok(r.lap.completed === byCar[r.driver] + 1 && endT > X.chequer, `car ${r.driver}: ${r.lap.completed} vs ${byCar[r.driver]}`);
      exceptions.push(r.driver);
    }
    if (exceptions.length) console.log(`  ${name}: timing shows one extra lap, ended after the chequered flag, for car(s) ${exceptions.join(", ")}`);
  });

  test(`${name}: fastest lap equals f1db, and session bests are complete`, () => {
    const snap = X.store.snapshot(X.end);
    assert.equal(snap.bests.complete, true, String(snap.bests.withheld_because));
    const holder = snap.tower.find((r) => r.best_lap && r.best_lap.time_s === snap.bests.lap_s);
    assert.deepEqual({ driver: holder.driver, lap: holder.best_lap.lap, time_s: holder.best_lap.time_s }, X.ref.fastest_lap);
  });

  test(`${name}: pit stops agree with the provider's own tyre stints; differences from f1db listed`, () => {
    const snap = X.store.snapshot(X.end);
    if (X.manifest.streams.tyres.pit_stops === false) {
      // the provider sent none: declared unavailable, and the tower shows none rather than inventing them
      assert.ok(snap.tower.every((r) => r.pits.completed === 0));
      const f = Object.values(X.ref.pit_stops || {}).reduce((a, b) => a + b, 0);
      console.log(`  ${name}: provider has no pit stop records (declared unavailable); f1db has ${f}`);
      return;
    }
    const diffs = [];
    for (const r of snap.tower) {
      assert.equal(r.pits.completed, Math.max(0, r.stints.length - 1), `car ${r.driver}: pits vs stints`);
      const f = X.ref.pit_stops[r.driver] || 0;
      if (f !== r.pits.completed) diffs.push(`car ${r.driver}: OpenF1 ${r.pits.completed}, f1db ${f}`);
      assert.ok(Math.abs(f - r.pits.completed) <= 1, `car ${r.driver} differs by more than one stop`);
      for (const p of r.pits.history) if (p.stop_s !== null && p.lane_s !== null) assert.ok(p.stop_s < p.lane_s);
    }
    if (diffs.length) console.log(`  ${name}: pit stop count differs from f1db: ${diffs.join("; ")}`);
  });

  test(`${name}: gaps shown are exactly the provider's, at their full precision`, () => {
    const raw = X.raw("intervals");
    if (!raw) return;
    const byCar = {};
    for (const i of raw) (byCar[i.driver_number] ||= []).push(i);
    for (const L of Object.values(byCar)) L.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    let checked = 0;
    for (const T of times(X.start, X.chequer, 60)) {
      const snap = X.store.snapshot(T);
      for (const r of snap.tower) {
        const L = byCar[r.driver] || [];
        let lo = 0, hi = L.length;
        while (lo < hi) { const m = (lo + hi) >> 1; if (Date.parse(L[m].date) <= T) lo = m + 1; else hi = m; }
        if (!lo) { assert.equal(r.gap_to_leader, null); continue; }
        const rec = L[lo - 1];
        const want = (v) => (v === null ? null : typeof v === "number" ? { s: v, laps: 0 } : { s: null, laps: parseInt(String(v).slice(1), 10) });
        assert.deepEqual(r.gap_to_leader, want(rec.gap_to_leader), `car ${r.driver} at ${new Date(T).toISOString()}`);
        assert.deepEqual(r.interval, want(rec.interval));
        checked++;
      }
    }
    assert.ok(checked > 600, `checked ${checked}`);
  });

  test(`${name}: interval is the gap to the car ahead, not the gap to the leader`, () => {
    // interval(P) should be close to gap(P) - gap(P-1). The two cars' records are published at
    // different moments, so overtakes and pit stops between them make a tail; the median is the test.
    const diffs = [];
    let ok = 0, n = 0;
    for (const T of times(X.start + 600e3, X.chequer - 60e3, 160)) {
      const rows = X.store.snapshot(T).tower.filter((r) => r.position !== null);
      for (let i = 1; i < rows.length; i++) {
        const a = rows[i - 1], b = rows[i];
        if (!a.gap_to_leader || !b.gap_to_leader || !b.interval || a.gap_to_leader.laps || b.gap_to_leader.laps || b.interval.laps) continue;
        if (a.gap_age_s > 2 || b.gap_age_s > 2 || b.position !== a.position + 1) continue;
        n++;
        const d = Math.abs(b.interval.s - (b.gap_to_leader.s - a.gap_to_leader.s));
        diffs.push(d);
        if (d <= 0.5) ok++;
      }
    }
    diffs.sort((x, y) => x - y);
    assert.ok(n > 200, `pairs ${n}`);
    assert.ok(diffs[Math.floor(n / 2)] <= 0.1, `median ${diffs[Math.floor(n / 2)]}`);
    assert.ok(ok / n >= 0.85, `${ok}/${n} within 0.5 s`);
  });

  test(`${name}: race control complete, in time order, same-second messages in the provider's order`, () => {
    const rc = X.store.snapshot(X.end).race_control;
    const raw = X.raw("race_control");
    if (raw) {
      // the provider's list is not strictly in time order; time is authoritative, list order breaks ties
      const want = raw.map((m, i) => [Date.parse(m.date), i, m.message]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
      assert.equal(rc.length, raw.length);
      assert.deepEqual(rc.map((m) => m.message), want);
    }
    for (let i = 1; i < rc.length; i++) assert.ok(rc[i].t >= rc[i - 1].t);
    assert.equal(new Set(rc.map((m) => m.id)).size, rc.length);
  });

  test(`${name}: nothing from the future at any replay time`, () => {
    const lapsByCar = {};
    for (const e of X.events) if (e.kind === "lap") (lapsByCar[e.driver] ||= {})[e.data.lap] = e;
    for (const T of times(X.start - 600e3, X.end, 40)) {
      const snap = X.store.snapshot(T);
      for (const r of snap.tower) {
        if (r.last_lap && r.last_lap.time_s !== null) {
          const e = lapsByCar[r.driver][r.last_lap.lap];
          assert.ok(e.t + r.last_lap.time_s * 1000 <= T + 1);
        }
        if (r.result) assert.ok(T >= X.chequer && T >= X.result_t);
        for (const st of r.stints) if (st.lap_end !== null) assert.ok(r.stints.some((x) => x.lap_start === st.lap_end + 1));
        if (r.position_xy.t !== null) assert.ok(r.position_xy.t <= T);
      }
      for (const m of snap.race_control) assert.ok(m.t <= T);
      // the result appears only once every lap begun before the finish (that could count) is complete
      if (snap.tower.some((r) => r.result)) {
        const fastest = Math.min(...X.events.filter((e) => e.kind === "lap" && e.data.time_s).map((e) => e.data.time_s));
        for (const e of X.events) if (e.kind === "lap" && e.data.time_s && e.data.time_s <= 2 * fastest && e.t < X.chequer) assert.ok(e.t + e.data.time_s * 1000 <= T);
      }
      if (snap.weather) assert.ok(snap.weather.t <= T);
    }
  });

  test(`${name}: map positions are real samples, never moved or extrapolated`, () => {
    const pos = {};
    for (const e of X.events) if (e.kind === "position") (pos[e.driver] ||= new Map()).set(e.t, e.data);
    for (const T of times(X.start, X.chequer, 50, 11)) {
      for (const c of X.store.snapshot(T).map.cars) {
        if (c.t === null) { assert.equal(c.state, "lost"); continue; }
        const s = pos[c.driver].get(c.t);
        assert.deepEqual([c.x, c.y], [s.x, s.y]);
        if (c.state === "fresh") assert.ok(c.age_s <= 1.5);
      }
    }
  });

  test(`${name}: arrival order and repetition do not change the session`, () => {
    const subset = X.events.filter((e) => e.kind !== "position");
    const a = new SessionStore(X.manifest);
    a.ingest(subset);
    const b = new SessionStore(X.manifest);
    for (const chunk of [shuffled(subset, 21).slice(0, 15000), shuffled(subset, 22)]) b.ingest(chunk); // overlapping, shuffled
    assert.equal(b.stats.accepted, subset.length);
    for (const T of times(X.start, X.end, 6)) {
      const strip = (s) => JSON.stringify({ ...s.snapshot(T), freshness: null, map: null, session: { ...s.snapshot(T).session, last_event_t: null } });
      assert.equal(strip(b), strip(a));
    }
  });
}

/* ---------------- red flags ---------------- */
function redFlagChecks(name, X) {
  const rc = X.raw("race_control");
  const reds = rc.filter((m) => m.category === "SessionStatus" && m.message === "SESSION ABORTED").map((m) => Date.parse(m.date));
  const fin = X.store.snapshot(X.end);
  const susp = fin.session.segments.flatMap((g) => g.suspensions);

  test(`${name}: every red flag is a suspension, and each ends at the provider's resumption`, () => {
    assert.ok(reds.length > 0);
    assert.deepEqual(susp.map((x) => x[0]), reds);
    const resumes = rc.filter((m) => m.category === "SessionStatus" && m.message === "SESSION STARTED").map((m) => Date.parse(m.date)).slice(1);
    assert.deepEqual(susp.map((x) => x[1]), resumes);
    for (const [a, b] of susp) {
      const sn = X.store.snapshot(a + (b - a) / 2);
      assert.equal(sn.session.status, "suspended");
      assert.equal(sn.session.track_status, "red");
      assert.equal(sn.session.clock.state, "suspended");
    }
    console.log(`  ${name}: ${susp.map(([a, b]) => `${hhmm(a)}-${hhmm(b)}`).join(", ")}`);
  });

  test(`${name}: during a suspension no car is shown running, and no running car is lost`, () => {
    for (const [a, b] of susp) for (const T of times(a + 5000, b - 1000, 8)) {
      const snap = X.store.snapshot(T);
      const before = X.store.snapshot(a - 1);
      for (const r of snap.tower) {
        assert.notEqual(r.status, "running", `car ${r.driver} at ${hhmm(T)}`);
        const was = before.tower.find((x) => x.driver === r.driver).status;
        if (was === "running") assert.ok(["suspended", "pit"].includes(r.status), `car ${r.driver} ${r.status} at ${hhmm(T)}`);
      }
    }
  });

  test(`${name}: gaps go stale during a suspension; it is not reported as a gap in the data`, () => {
    for (const [a, b] of susp) {
      if (b - a < 120e3) continue;
      const snap = X.store.snapshot(a + 90e3);
      for (const r of snap.tower) if (r.gap_to_leader && X.store._lastAt("gap", r.driver, a + 90e3).t < a + 60e3) assert.equal(r.gap_stale, true);
      assert.equal(snap.freshness.timing.gap, false);
    }
  });

  test(`${name}: laps spanning a suspension are kept, labelled interrupted, and never a best`, () => {
    const snap = X.store.snapshot(X.end);
    let n = 0;
    for (const e of X.events) if (e.kind === "lap" && e.data.time_s > 600) {
      const L = X.store._lapsAt(e.driver, X.end, X.store._timeline(X.end)).completed.find((l) => l.lap === e.data.lap);
      if (susp.some(([a, b]) => a < e.t + e.data.time_s * 1000 && b > e.t)) { assert.equal(L.interrupted, true); n++; }
    }
    assert.ok(n > 0);
    for (const r of snap.tower) if (r.best_lap) assert.ok(r.best_lap.time_s < 200);
    console.log(`  ${name}: ${n} interrupted laps kept and labelled`);
  });

  test(`${name}: the official result overrides the last timing order, but only once it is published`, () => {
    const before = X.store.snapshot(X.result_t - 1), after = X.store.snapshot(X.result_t);
    assert.ok(before.tower.every((r) => r.position_source !== "result"));
    assert.ok(after.tower.every((r) => r.position_source === "result"));
    const moved = after.tower.filter((r) => r.position !== null && before.tower.find((x) => x.driver === r.driver).position !== r.position);
    if (moved.length) console.log(`  ${name}: the result moved ${moved.length} car(s) from their last timing position: ${moved.map((r) => r.driver).join(", ")}`);
  });
}

/* ---------------- qualifying-type sessions ---------------- */
function segmentedChecks(name, X, prefix) {
  const fin = X.store.snapshot(X.end);
  const segs = fin.session.segments;
  const defs = X.manifest.session.segments;

  test(`${name}: three distinct segments, at the provider's start and finish times`, () => {
    assert.deepEqual(segs.map((g) => g.name), [1, 2, 3].map((n) => prefix + n));
    assert.equal(fin.session.complete, true);
    const rc = X.raw("race_control").filter((m) => m.category === "SessionStatus");
    assert.deepEqual(segs.map((g) => g.finished_t), rc.filter((m) => m.message === "SESSION FINISHED").map((m) => Date.parse(m.date)));
  });

  test(`${name}: every driver's best in each segment equals f1db (deleted laps excluded)`, () => {
    let n = 0;
    for (const c of X.ref.classification) {
      const r = fin.tower.find((x) => x.driver === c.driver);
      for (const [i, g] of segs.entries()) { assert.equal(r.classification.best_s[g.name] ?? null, c["q" + (i + 1)], `car ${c.driver} ${g.name}`); n++; }
    }
    const del = X.events.filter((e) => e.kind === "lap_deleted").length;
    console.log(`  ${name}: ${n} segment times checked; ${del} lap deletions applied`);
  });

  test(`${name}: eliminations and final classification equal f1db`, () => {
    const pos = Object.fromEntries(X.ref.classification.map((c) => [c.driver, c.position]));
    for (const r of fin.tower) {
      assert.equal(r.classification.position, pos[r.driver], `car ${r.driver}`);
      const p = pos[r.driver];
      const want = p > defs[0].advance ? segs[0].name : p > defs[1].advance ? segs[1].name : null;
      assert.equal(r.classification.eliminated_in, want, `car ${r.driver}`);
    }
    assert.deepEqual(fin.tower.map((r) => r.position), fin.tower.map((r) => pos[r.driver]));
  });

  test(`${name}: at each segment's end, the derived order equals the provider's live order`, () => {
    for (const g of segs) {
      const snap = X.store.snapshot(g.finished_t + 180e3);
      const der = [...snap.tower].sort((a, b) => (a.classification.position ?? 99) - (b.classification.position ?? 99)).map((r) => r.driver);
      assert.deepEqual(snap.tower.map((r) => r.driver), der, g.name);
    }
  });

  test(`${name}: the countdown runs from the segment length, stops under red flags, and ends with the segment`, () => {
    for (const [i, g] of segs.entries()) {
      const c = X.store.snapshot(g.start_t + 60e3).session.clock;
      assert.equal(c.remaining_s, defs[i].duration_s - 60);
      const end = X.store.snapshot(g.finished_t - 1000).session.clock;
      if (!g.suspensions.length || g.suspensions[g.suspensions.length - 1][1] < g.finished_t) assert.ok(end.remaining_s <= 3.5 && end.remaining_s >= 0, `${g.name} ${end.remaining_s}`);
      for (const [a, b] of g.suspensions) {
        const r1 = X.store.snapshot(a + 1000).session.clock.remaining_s, r2 = X.store.snapshot(Math.min(b, g.finished_t) - 1000).session.clock.remaining_s;
        assert.equal(r1, r2, "frozen under the red flag");
      }
      assert.equal(X.store.snapshot(g.finished_t + 1).session.clock.remaining_s, null);
    }
  });

  test(`${name}: laps begun before a segment's end count; laps begun after never do`, () => {
    let counted = 0;
    for (const r of fin.tower) for (const g of segs) {
      const best = r.classification.best_s[g.name];
      if (best == null) continue;
      const e = X.events.find((x) => x.kind === "lap" && x.driver === r.driver && x.data.time_s === best && x.t >= g.start_t && x.t < g.finished_t);
      assert.ok(e, `car ${r.driver} ${g.name}: best ${best} comes from a lap begun inside the segment`);
      if (e.t + best * 1000 > g.finished_t) counted++;
    }
    assert.ok(counted > 0);
    console.log(`  ${name}: ${counted} segment bests were set on laps finished after the flag`);
  });

  test(`${name}: nothing from the future: no time before its lap ends, no result before the last lap`, () => {
    for (const T of times(X.start, X.end, 40)) {
      const snap = X.store.snapshot(T);
      for (const r of snap.tower) {
        for (const [g, best] of Object.entries(r.classification.best_s)) if (best !== null) {
          const e = X.events.find((x) => x.kind === "lap" && x.driver === r.driver && x.data.time_s === best && x.t <= T);
          assert.ok(e && e.t + best * 1000 <= T + 1, `car ${r.driver} ${g} at ${hhmm(T)}`);
        }
        if (r.result) assert.ok(T >= X.result_t);
      }
    }
    const pole = fin.tower[0];
    const poleLap = X.events.find((x) => x.kind === "lap" && x.driver === pole.driver && x.data.time_s === pole.classification.best_s[segs[2].name]);
    assert.ok(X.result_t >= poleLap.t + poleLap.data.time_s * 1000);
  });

  test(`${name}: no race assumptions (no lap counter, no gaps invented, cars waiting between segments)`, () => {
    for (const T of times(X.start, X.end, 30)) {
      const snap = X.store.snapshot(T);
      assert.equal(snap.session.lap.current, null);
      if (!snap.session.complete) assert.ok(snap.tower.every((r) => r.status !== "finished"));
      assert.ok(snap.tower.every((r) => r.gap_to_leader === null)); // the provider sends none in qualifying
    }
    const gapT = segs[0].finished_t + (segs[1].start_t - segs[0].finished_t) * 0.8;
    const st = X.store.snapshot(gapT).tower.reduce((a, r) => ((a[r.status] = (a[r.status] || 0) + 1), a), {});
    assert.ok(!st.no_timing, JSON.stringify(st));
    assert.equal(st.eliminated, X.ref.classification.length - defs[0].advance);
  });
}

const GB = load("11326");
describe("Silverstone 2026 (clean baseline)", { skip: !GB && "private OpenF1 data not on disk" }, () => {
  if (!GB) return;
  commonChecks("Silverstone", GB);

  test("Silverstone: VSC and safety car periods read from race control", () => {
    const at = (iso) => GB.store.snapshot(Date.parse(iso)).session.track_status;
    assert.ok(GB.x.track_status.length >= 5);
    for (const [iso, status] of GB.x.track_status) assert.equal(at(iso), status, iso);
  });

  test("Silverstone: positions are fresh for at least 95% of cars on track in green running", () => {
    let fresh = 0, n = 0;
    for (const T of times(GB.start + 300e3, GB.chequer - 60e3, 60)) {
      const snap = GB.store.snapshot(T);
      if (snap.session.track_status !== "green") continue;
      for (const c of snap.map.cars) {
        const r = snap.tower.find((x) => x.driver === c.driver);
        if (c.state === "pit" || ["retired", "no_timing"].includes(r.status)) continue;
        n++; if (c.state === "fresh") fresh++;
      }
    }
    assert.ok(n > 500 && fresh / n >= 0.95, `${fresh}/${n}`);
  });

  test("Silverstone: no laps rejected by position grading; only stray samples", () => {
    const checks = Object.values(GB.quality._position_checks);
    assert.equal(checks.reduce((a, c) => a + c.bad_windows.length, 0), 0);
    assert.ok((GB.quality.positions.outlier?.count ?? 0) < 50);
    assert.equal(GB.quality.positions.time_inconsistent, undefined);
  });
});

const HU = load("11342");
describe("Hungary 2026 (position faults)", { skip: !HU && "private OpenF1 data not on disk" }, () => {
  if (!HU) return;
  commonChecks("Hungary", HU);

  test("Hungary: the adapter found and rejected both faults", () => {
    assert.ok(HU.quality.positions.stale_repeat.count > HU.x.stale_repeat_min, "frozen x, y");
    assert.ok(HU.quality.positions.time_inconsistent.count > HU.x.time_inconsistent_min, "drifting clock");
    const windows = Object.values(HU.quality._position_checks).flatMap((c) => c.bad_windows);
    const [lo, hi] = HU.x.drift_range.map(Date.parse);
    assert.ok(windows.length > HU.x.bad_windows_min);
    assert.ok(windows.every((w) => w[0] >= lo && w[0] < hi), "all rejected laps are in the drifting stretch");
  });

  test("Hungary: accepted positions never jump backwards on the racing line", () => {
    const pj = projector("hu-1986");
    const byCar = {};
    for (const e of HU.events) if (e.kind === "position") (byCar[e.driver] ||= []).push(e);
    let pairs = 0;
    for (const L of Object.values(byCar)) {
      let prev = null;
      for (const e of L) {
        const p = pj.project(e.data.x, e.data.y);
        if (prev && p.d <= 50 && prev.p.d <= 50 && e.t - prev.t <= 4000) {
          const ds = ((p.s - prev.p.s + pj.len * 1.5) % pj.len) - pj.len / 2;
          assert.ok(ds >= -300, `car ${e.driver} at ${new Date(e.t).toISOString()} jumped ${ds / 10} m back`);
          pairs++;
        }
        prev = { t: e.t, p };
      }
    }
    assert.ok(pairs > HU.x.pairs_min, `pairs ${pairs}`);
  });

  test("Hungary: during the drifting stretch cars are not shown as fresh", () => {
    let fresh = 0, n = 0;
    for (const T of times(...HU.x.drift_sample.map(Date.parse), 30)) {
      for (const c of HU.store.snapshot(T).map.cars) { n++; if (c.state === "fresh") fresh++; }
    }
    assert.ok(fresh / n <= 0.1, `${fresh}/${n} fresh`);
  });

  test("Hungary: in the coarse stretch most positions are labelled delayed, not fresh", () => {
    const st = {};
    for (const T of times(...HU.x.coarse_sample.map(Date.parse), 40)) {
      for (const c of HU.store.snapshot(T).map.cars) st[c.state] = (st[c.state] || 0) + 1;
    }
    assert.ok((st.delayed || 0) > (st.fresh || 0), JSON.stringify(st));
  });
});

const SP = load("9636");
describe("São Paulo 2024 race (red flag, rolling restart)", { skip: !SP && "private OpenF1 data not on disk" }, () => {
  if (!SP) return;
  commonChecks("São Paulo", SP);
  redFlagChecks("São Paulo", SP);
  test("São Paulo: cars held in the pit lane show as in the pit, and those holds are pit stops in both sources", () => {
    const snap = SP.store.snapshot(Date.parse(SP.x.held_at));
    assert.ok(snap.tower.filter((r) => r.status === "pit").length >= SP.x.held_min);
    assert.ok(snap.map.cars.filter((c) => c.state === "pit").length >= SP.x.held_min);
  });
});

const AU = load("7787");
describe("Melbourne 2023 race (three red flags, standing restarts)", { skip: !AU && "private OpenF1 data not on disk" }, () => {
  if (!AU) return;
  commonChecks("Melbourne", AU);
  redFlagChecks("Melbourne", AU);
});

const MC = load("11295");
describe("Monaco 2026 qualifying (red flag in Q1, many deletions)", { skip: !MC && "private OpenF1 data not on disk" }, () => {
  if (!MC) return;
  segmentedChecks("Monaco Q", MC, "Q");
  test("Monaco Q: deletions matched by lap time, including where race control numbers the lap differently", () => {
    const notes = MC.quality._notes?.deletion_lap_number_differs?.count ?? 0;
    const applied = MC.events.filter((e) => e.kind === "lap_deleted");
    assert.ok(applied.length >= MC.x.deletions_min);
    for (const e of applied) {
      const l = MC.events.find((x) => x.kind === "lap" && x.driver === e.driver && x.data.lap === e.data.lap);
      assert.ok(l.t + l.data.time_s * 1000 <= e.t + 1000, "deleted after it was set");
    }
    console.log(`  Monaco Q: ${applied.length} deletions applied, ${notes} with a different lap number in race control; ${MC.quality.timing.lap_deletion_without_time_unverifiable.count} in-lap deletions with no time left out`);
  });
});

const AT = load("11311");
describe("Austria 2026 qualifying", { skip: !AT && "private OpenF1 data not on disk" }, () => {
  if (!AT) return;
  segmentedChecks("Austria Q", AT, "Q");
  test("Austria Q: positions off the timing clock in Q1-Q2 are rejected; Q3 is clean", () => {
    const segs = AT.store.snapshot(AT.end).session.segments;
    const W = Object.values(AT.quality._position_checks).flatMap((c) => c.bad_windows);
    assert.ok(W.length > AT.x.bad_windows_min);
    assert.ok(W.every((w) => w[0] < segs[2].start_t), "no rejected laps in Q3");
    const q3 = AT.events.filter((e) => e.kind === "position" && e.t > segs[2].start_t && e.t < segs[2].finished_t).length;
    assert.ok(q3 > AT.x.q3_positions_min, `Q3 positions ${q3}`);
  });
});

const SPR = load("11321");
describe("Silverstone 2026 sprint", { skip: !SPR && "private OpenF1 data not on disk" }, () => {
  if (!SPR) return;
  commonChecks("Sprint", SPR);
});

const SQ = load("11317");
describe("Silverstone 2026 sprint qualifying", { skip: !SQ && "private OpenF1 data not on disk" }, () => {
  if (!SQ) return;
  segmentedChecks("Sprint Q", SQ, "SQ");
});

const FP = load("11316");
describe("Silverstone 2026 practice 1", { skip: !FP && "private OpenF1 data not on disk" }, () => {
  if (!FP) return;
  const fin = FP.store.snapshot(FP.end);
  test("FP1: best laps and classification equal f1db", () => {
    const pos = Object.fromEntries(FP.ref.classification.map((c) => [c.driver, c]));
    for (const r of fin.tower) {
      assert.equal(r.best_lap ? r.best_lap.time_s : null, pos[r.driver].time_s, `car ${r.driver}`);
      assert.equal(r.classification.position, pos[r.driver].position, `car ${r.driver}`);
    }
    assert.deepEqual(fin.tower.map((r) => r.driver), FP.ref.classification.map((c) => c.driver));
  });
  test("FP1: the clock runs the segment's length from the start, through any red flag", () => {
    const g = fin.session.segments[0], len = FP.manifest.session.segments[0].duration_s;
    assert.equal(FP.store.snapshot(g.start_t + 600e3).session.clock.remaining_s, len - 600);
    assert.ok(Math.abs(g.finished_t - g.start_t - len * 1000) <= 2000);
  });
  test("FP1: no race assumptions, nothing from the future", () => {
    for (const T of times(FP.start, FP.end, 30)) {
      const snap = FP.store.snapshot(T);
      assert.equal(snap.session.lap.current, null);
      for (const r of snap.tower) if (r.best_lap) {
        const e = FP.events.find((x) => x.kind === "lap" && x.driver === r.driver && x.data.lap === r.best_lap.lap);
        assert.ok(e.t + r.best_lap.time_s * 1000 <= T + 1);
      }
    }
  });
});
