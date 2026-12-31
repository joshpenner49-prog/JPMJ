/* Integration tests on real sessions: OpenF1 data converted to JPSF by adapters/openf1.py,
   reconstructed by the store, and checked against f1db's official results (an independent source).

   The data is private (OpenF1: personal use) and git-ignored, so these tests SKIP when it is not
   on disk. To run them:
     python3 tools/pitwall/test/make_reference.py <f1db> 2026 09-great-britain 11326
     python3 tools/pitwall/test/make_reference.py <f1db> 2026 11-hungary 11342
     python3 tools/pitwall/adapters/openf1.py 11326 gb-1948 --facts tools/pitwall/data/reference/11326.json
     python3 tools/pitwall/adapters/openf1.py 11342 hu-1986 --facts tools/pitwall/data/reference/11342.json
     node --max-old-space-size=6000 --test tools/pitwall/test/*.test.mjs

   Silverstone 2026 is the clean baseline. Hungary 2026 is the fault case: drifting position
   clock (laps ~9-19), then coarse positions frozen at fixed points. */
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
    chequer: first((e) => e.kind === "track_status" && e.data.status === "chequered").t,
    end: manifest.session.scheduled_end + 3600e3,
  };
}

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
    // a car can be retired and still classified (enough distance covered): compare positions
    assert.deepEqual(snap.tower.map((r) => [r.position, r.driver]), X.ref.classification.map((c) => [c.position, c.driver]));
    for (const r of snap.tower) if (r.position === null) assert.equal(r.status, "retired", `car ${r.driver}`);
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
      if (r.lap.completed === byCar[r.driver]) continue;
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
        if (r.result) assert.ok(T >= X.chequer);
        for (const st of r.stints) if (st.lap_end !== null) assert.ok(r.stints.some((x) => x.lap_start === st.lap_end + 1));
        if (r.position_xy.t !== null) assert.ok(r.position_xy.t <= T);
      }
      for (const m of snap.race_control) assert.ok(m.t <= T);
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
