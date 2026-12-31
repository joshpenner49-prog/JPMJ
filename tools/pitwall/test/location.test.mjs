/* Phase 1B: pit-lane geometry and car locations.
   Part 1: an invented circuit (public-safe). Part 2: the converted real sessions in
   tools/pitwall/data (git-ignored; skipped when absent), checked against provider evidence:
   pit records, pit-out laps, red flags, and f1db's pit-stop counts. */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TrackIndex, buildPitLane, PitLaneIndex, LocationTracker, deriveLocations, checkAgainstPitOutLaps, zoneOf, RULES } from "../src/geometry.mjs";
import { SessionStore } from "../src/store.mjs";
import { validateEvent } from "../src/jpsf.mjs";
import { buildPackage } from "../src/pack.mjs";
import { ReplaySource } from "../src/replay.mjs";
import { manifest, ev, T0, S } from "./helpers.mjs";

/* ---------- an invented circuit: a stadium oval with a pit lane 25 m inside the bottom straight ---------- */
const OVAL = (() => {
  const p = [];
  for (let x = 0; x <= 10000; x += 200) p.push([x, 0]);
  for (let a = -90; a <= 90; a += 6) p.push([10000 + 2000 * Math.cos((a * Math.PI) / 180), 2000 + 2000 * Math.sin((a * Math.PI) / 180)]);
  for (let x = 10000; x >= 0; x -= 200) p.push([x, 4000]);
  for (let a = 90; a <= 270; a += 6) p.push([2000 * Math.cos((a * Math.PI) / 180), 2000 + 2000 * Math.sin((a * Math.PI) / 180)]);
  return p.map(([x, y]) => [Math.round(x), Math.round(y)]);
})();
// path of a car: a list of [x, y] waypoints in dm and a speed in km/h, sampled every 270 ms
function drive(t0, waypoints, kph, stopAt = null, stopS = 0) {
  const out = [];
  let t = t0;
  const step = ((kph / 3.6) * 0.27) * 10; // dm per sample
  for (let i = 0; i + 1 < waypoints.length; i++) {
    const [a, b] = [waypoints[i], waypoints[i + 1]];
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 0; k < n; k++) {
      const x = Math.round(a[0] + ((b[0] - a[0]) * k) / n), y = Math.round(a[1] + ((b[1] - a[1]) * k) / n);
      out.push([t, x, y]); t += 270;
      if (stopAt && Math.abs(x - stopAt[0]) < step / 2 && Math.abs(y - stopAt[1]) < step) {
        for (let s = 0; s < stopS / 0.27; s++) { out.push([t, x, y]); t += 270; }
        stopAt = null;
      }
    }
  }
  return out;
}
const PIT_PATH = [[200, 0], [1000, 0], [2000, 250], [5000, 250], [8000, 250], [9000, 0], [9800, 0]];
const BOX = [5000, 250];

describe("geometry (invented circuit)", () => {
  const track = new TrackIndex(OVAL);
  test("distance from the racing line", () => {
    assert.ok(track.nearest(5000, 0).m < 0.5);
    assert.ok(Math.abs(track.nearest(5000, 250).m - 25) < 0.5);
    assert.equal(track.nearest(5000, 2000).m, Infinity); // far inside the oval: beyond 30 m
  });
  const cars = [];
  for (let d = 1; d <= 6; d++) cars.push({ driver: String(d), samples: drive(T0 + d * 60000, PIT_PATH, 70, BOX, 2.5) });
  // one car runs wide off the top straight, once: a single car is not a pit lane
  cars.push({ driver: "7", samples: drive(T0, [[3000, 4000], [4000, 4150], [6000, 4150], [7000, 4000]], 90) });
  const geo = buildPitLane(track, cars);
  const pit = new PitLaneIndex(geo);
  test("learns the pit lane where many cars drive slowly off the line, not a single excursion", () => {
    assert.ok(pit.has(5000, 250) && pit.has(3000, 250) && pit.has(7500, 250));
    assert.ok(!pit.has(5000, 4150), "a one-car excursion is not pit lane");
    assert.ok(!pit.has(5000, 0), "the racing line itself is never pit lane");
    assert.equal(zoneOf(track, pit, 5000, 4150), "off_track");
    assert.equal(zoneOf(track, pit, 5000, 30), "track");
  });
  test("a drawable centreline runs along the lane", () => {
    assert.ok(geo.centreline[0].length > 20);
    for (const [x, y] of geo.centreline[0].filter(([x]) => x > 2500 && x < 7500)) assert.ok(Math.abs(y - 250) < 40, `${x},${y}`);
  });

  test("tracker: track, pit lane, a stop, back on track, each change stamped when it was evident", () => {
    const tr = new LocationTracker(track, pit);
    const out = [];
    for (const [t, x, y] of drive(T0, PIT_PATH, 70, BOX, 3)) out.push(...tr.push(t, x, y));
    const seq = out.map((s) => s.zone + (s.stationary ? "+still" : ""));
    assert.deepEqual(seq, ["track", "pit_lane", "pit_lane+still", "pit_lane", "track"]);
    for (const s of out) assert.ok(s.zone_since <= s.t && (s.stationary_since ?? s.t) <= s.t, "since is never after the time it was known");
    const stop = out.find((s) => s.stationary);
    assert.ok(stop.t - stop.stationary_since >= RULES.still_s * 1000 - 1, "a stop is claimed only after 2 s of evidence");
  });
  test("tracker: a stop is not re-detected from the samples of the previous one", () => {
    const tr = new LocationTracker(track, pit);
    const out = [];
    let t = T0;
    const s = (x, y) => { out.push(...tr.push(t, x, y)); t += 270; };
    s(4900, 250); s(4950, 250);
    for (let k = 0; k < 20; k++) s(5000, 250); // 5 s still
    s(5030, 250); s(5060, 250); s(5100, 250); s(5200, 250); // drives off
    const stills = out.filter((e) => e.stationary);
    assert.equal(stills.length, 1);
  });
  test("tracker: one stray sample does not change the zone", () => {
    const tr = new LocationTracker(track, pit);
    const out = [];
    let t = T0;
    for (let x = 3000; x < 7000; x += 50) { out.push(...tr.push(t, x, x === 5000 ? 250 : 0)); t += 270; }
    assert.deepEqual(out.map((s) => s.zone), ["track"]);
  });
  test("causal: deriving from the first part of a session gives exactly the same early events", () => {
    const pos = cars.flatMap((c, i) => c.samples.map(([t, x, y]) => ev("position", t, i + 1, { x, y, z: null })));
    const all = deriveLocations(track, geo, pos);
    const cut = T0 + 200000;
    const part = deriveLocations(track, geo, pos.filter((e) => e.t <= cut));
    assert.deepEqual(part, all.filter((e) => e.t <= cut));
  });
});

describe("locations in the store", () => {
  const m = manifest({ streams: { positions: { available: true } } });
  const loc = (t, d, zone, stationary, since = t - 3000) => ({
    id: `location/${d}/${t}`, kind: "location", t, rx: null, driver: d,
    data: { zone, zone_since: t - 5000, stationary, stationary_since: stationary ? since : null },
    derived: { fields: ["zone"], method: "test" },
  });
  const pos = (t, d) => ev("position", t, d, { x: 100, y: 100, z: null });
  test("a location must say it is derived", () => {
    const e = loc(T0, 1, "track", false);
    assert.equal(validateEvent(e), null);
    delete e.derived;
    assert.match(validateEvent(e), /derived/);
  });
  test("shown only while the position is current; never from a lost position", () => {
    const s = new SessionStore(m);
    s.ingest([ev("session_status", T0, null, { status: "started" }), pos(T0 + 1000, 1), loc(T0 + 1000, 1, "pit_lane", false)]);
    const a = s.snapshot(T0 + 2000).tower.find((r) => r.driver === 1).position_xy;
    assert.equal(a.location.state, "pit_lane");
    assert.equal(a.location.derived, true);
    const b = s.snapshot(T0 + 60000).tower.find((r) => r.driver === 1).position_xy;
    assert.equal(b.state, "lost");
    assert.equal(b.location, null);
  });
  test("stopped in the pit lane is a pit stop only when a provider pit record agrees", () => {
    const s = new SessionStore(m);
    s.ingest([ev("session_status", T0, null, { status: "started" }), pos(T0 + 30000, 1), loc(T0 + 30000, 1, "pit_lane", true),
      pos(T0 + 30000, 2), loc(T0 + 30000, 2, "pit_lane", true),
      ev("pit", T0 + 50000, 1, { lap: 3, entry_t: T0 + 20000, exit_t: T0 + 50000, lane_s: 30, stop_s: 2.5 })]);
    const rows = s.snapshot(T0 + 31000).tower;
    assert.equal(rows.find((r) => r.driver === 1).position_xy.location.state, "pit_stop");
    assert.equal(rows.find((r) => r.driver === 2).position_xy.location.state, "stopped_in_pit_lane");
  });
  test("a red flag is flagged on the location; a stopped car on track says so", () => {
    const s = new SessionStore(m);
    s.ingest([ev("session_status", T0, null, { status: "started" }), ev("session_status", T0 + 10000, null, { status: "suspended" }),
      pos(T0 + 20000, 1), loc(T0 + 20000, 1, "track", true), pos(T0 + 20000, 2), loc(T0 + 20000, 2, "pit_lane", true)]);
    const rows = s.snapshot(T0 + 20500).tower;
    assert.equal(rows.find((r) => r.driver === 1).position_xy.location.state, "stopped_on_track");
    for (const r of rows.filter((r) => r.driver <= 2)) assert.equal(r.position_xy.location.suspended, true);
  });
  test("replay: while positions load, no location is claimed", async () => {
    const E = [ev("session_status", T0, null, { status: "started" })];
    for (let t = T0 + 1000; t < T0 + 120000; t += 300) E.push(pos(t, 1));
    E.push(loc(T0 + 1000, 1, "track", false));
    const pkg = buildPackage(m, E, { coreMs: 60000, posMs: 10000 });
    const src = new ReplaySource(pkg.index, async (r) => JSON.parse(JSON.stringify(pkg.files.get(r))));
    await src.seek(T0 + 30000);
    assert.equal(src.snapshot(T0 + 30000).snapshot.tower.find((r) => r.driver === 1).position_xy.location.state, "on_track");
    const later = src.snapshot(T0 + 45000); // same core chunk, position chunk not loaded
    assert.equal(later.status.positions, "loading");
    assert.equal(later.snapshot.tower.find((r) => r.driver === 1).position_xy.location, null);
  });
});

/* ---------- real sessions ---------- */
const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const have = (id) => fs.existsSync(path.join(DATA, "jpsf", id, "events.jsonl"));
function loadSession(id) {
  const dir = path.join(DATA, "jpsf", id);
  const ev = fs.readFileSync(path.join(dir, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const loc = fs.existsSync(path.join(dir, "derived.jsonl")) ? fs.readFileSync(path.join(dir, "derived.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
  const man = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  const ref = fs.existsSync(path.join(DATA, "reference", id + ".json")) ? JSON.parse(fs.readFileSync(path.join(DATA, "reference", id + ".json"), "utf8")) : null;
  return { ev, loc, man, ref };
}
function intervals(loc) {
  const by = new Map();
  for (const e of loc) {
    if (!by.has(e.driver)) by.set(e.driver, { pit: [], still: [], _p: null, _s: null });
    const o = by.get(e.driver);
    if (e.data.zone === "pit_lane" && !o._p) o._p = { from: e.data.zone_since };
    if (e.data.zone !== "pit_lane" && o._p) { o.pit.push({ ...o._p, to: e.data.zone_since }); o._p = null; }
    if (e.data.stationary && !o._s) o._s = { from: e.data.stationary_since, zone: e.data.zone };
    if (!e.data.stationary && o._s) { o.still.push({ ...o._s, to: e.t }); o._s = null; }
  }
  for (const o of by.values()) { if (o._p) o.pit.push({ ...o._p, to: Infinity }); if (o._s) o.still.push({ ...o._s, to: Infinity }); }
  return by;
}
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

// per session: how far the detected pit-lane visit may start before the official entry line and end
// after the official exit line (seconds), as measured; a change beyond these is a regression. The
// windows are measured on OpenF1 data, so they are kept with it in the private, git-ignored
// data/reference/expect.json ("pit_window" per session).
const EXPECT_FILE = path.join(DATA, "reference", "expect.json");
const EXPECT = fs.existsSync(EXPECT_FILE) ? JSON.parse(fs.readFileSync(EXPECT_FILE, "utf8")) : {};

for (const id of ["11326", "9636", "11321"].filter((id) => have(id) && EXPECT[id]?.pit_window)) {
  describe(`locations vs provider pit records: ${id}`, () => {
    const { ev, loc } = loadSession(id);
    const I = intervals(loc);
    const pits = ev.filter((e) => e.kind === "pit");
    test("every provider pit stop is detected as a pit-lane visit, inside the measured window", () => {
      for (const p of pits) {
        const iv = (I.get(p.driver)?.pit || []).find((x) => x.from <= p.data.exit_t && x.to >= p.data.entry_t);
        assert.ok(iv, `car ${p.driver} pit at ${new Date(p.t).toISOString()}`);
        const din = (iv.from - p.data.entry_t) / 1000, dout = (iv.to - p.data.exit_t) / 1000;
        const w = EXPECT[id].pit_window;
        assert.ok(din >= w.entry[0] && din <= w.entry[1], `entry ${din}`);
        assert.ok(dout >= w.exit[0] && dout <= w.exit[1], `exit ${dout}`);
      }
    });
    test("stationary time in the pit lane is the provider's stop time plus a small constant", () => {
      const diffs = [];
      for (const p of pits) {
        if (p.data.stop_s === null || p.data.stop_s >= 60) continue;
        const st = (I.get(p.driver)?.still || []).filter((x) => x.zone === "pit_lane" && x.from < p.data.exit_t && x.to > p.data.entry_t);
        diffs.push(st.reduce((s, x) => s + (Math.min(x.to, p.data.exit_t) - Math.max(x.from, p.data.entry_t)) / 1000, 0) - p.data.stop_s);
      }
      if (!diffs.length) return;
      assert.ok(diffs.every((d) => d > -0.5 && d < 2.5), diffs.join(", "));
      console.log(`# ${id}: stationary minus provider stop time: median ${median(diffs).toFixed(1)} s over ${diffs.length} stops`);
    });
  });
}

const SESSIONS = ["11326", "9636", "7787", "11295", "11311", "11321", "11317", "11316"].filter(have);
for (const id of SESSIONS) {
  describe(`locations: ${id}`, () => {
    const { ev, loc, man, ref } = loadSession(id);
    const pos = ev.filter((e) => e.kind === "position");
    test("passed its own quality gate and is labelled derived", () => {
      assert.equal(man.streams.locations.available, true);
      assert.ok(loc.length > 100);
      for (const e of loc) assert.equal(validateEvent(e), null);
    });
    test("every pit-out lap begins in the detected pit lane", () => {
      const c = checkAgainstPitOutLaps(loc, pos, ev.filter((e) => e.kind === "lap"));
      assert.equal(c.agree, c.checked, c.failures.join("; "));
      assert.ok(c.checked >= 2);
    });
    const ss = ev.filter((e) => e.kind === "session_status");
    const susp = [];
    let o = null;
    for (const e of ss) { if (e.data.status === "suspended") o = e.t; if ((e.data.status === "started" || e.data.status === "finished") && o) { susp.push([o, e.t]); o = null; } }
    // Mid-stoppage only: before a restart cars legitimately drive on track under the red flag (to the
    // grid; in 2023 lapped cars were released to unlap themselves).
    if (susp.length) test("in the middle of every red flag, no car is shown moving on track and most are held in the pit lane", () => {
      const store = new SessionStore(man);
      store.ingest(ev); store.ingest(loc);
      for (const [a, b] of susp) for (const f of [0.4, 0.6]) {
        const snap = store.snapshot(Math.round(a + (b - a) * f));
        const moving = snap.tower.filter((r) => r.position_xy.location && r.position_xy.location.state === "on_track");
        assert.equal(moving.length, 0, moving.map((r) => r.driver).join(","));
        const held = snap.tower.filter((r) => r.position_xy.location && r.position_xy.location.zone === "pit_lane");
        assert.ok(held.length >= 10, `only ${held.length} in the pit lane at ${new Date(snap.t).toISOString()}`);
        for (const r of snap.tower) if (r.position_xy.location) assert.equal(r.position_xy.location.suspended, true);
      }
    });
    if (id === "7787") test("no provider pit data: detected pit-lane visits equal f1db's pit stops for every car", () => {
      const I = intervals(loc);
      const start = ss.find((e) => e.data.status === "started").t, fin = [...ss].reverse().find((e) => e.data.status === "finished").t;
      for (const [d, n] of Object.entries(ref.pit_stops)) assert.equal((I.get(+d)?.pit || []).filter((x) => x.from > start && x.from < fin).length, n, `car ${d}`);
    });
    test("causal on real data: deriving from the first 60% gives the same early events", () => {
      const geo = JSON.parse(fs.readFileSync(path.join(DATA, "geometry", man.session.circuit_id + ".json"), "utf8"));
      const track = new TrackIndex(JSON.parse(fs.readFileSync(path.join(DATA, "..", "..", "..", "data", "trackmap", man.session.circuit_id + ".json"), "utf8")).pts);
      const s0 = man.session.scheduled_start, cut = s0 + 0.6 * (man.session.scheduled_end - s0);
      const opts = { basis: loc[0].derived.basis };
      const part = deriveLocations(track, geo, pos.filter((e) => e.t <= cut), opts);
      assert.deepEqual(part, loc.filter((e) => e.t <= cut));
    });
  });
}

if (have("11342")) test("Hungary 2026: locations withheld (provider position faults around the pit lane), and the manifest says why", () => {
  const { man, loc } = loadSession("11342");
  assert.equal(loc.length, 0);
  assert.equal(man.streams.locations.available, false);
  assert.match(man.streams.locations.note, /failed/);
});
