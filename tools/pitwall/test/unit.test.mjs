/* JPSF validator and session store: unit tests on synthetic data.
   Run: node --test tools/pitwall/test/*.test.mjs */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateEvent, validateManifest, KINDS, STREAMS } from "../src/jpsf.mjs";
import { SessionStore } from "../src/store.mjs";
import { T0, S, manifest, ev, lap, smallRace, shuffled } from "./helpers.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ctx = { drivers: new Set([1, 2, 3]), window: [T0 - 3600 * S, T0 + 10000 * S] };
const store = (events, over, opts) => { const s = new SessionStore(manifest(over), opts); if (events) s.ingest(events); return s; };
const row = (snap, d) => snap.tower.find((r) => r.driver === d);
const strip = (snap) => JSON.parse(JSON.stringify(snap));

describe("validator", () => {
  test("every kind of the small race is valid", () => {
    for (const e of smallRace()) assert.equal(validateEvent(e, ctx), null, e.id);
  });

  test("spec and validator list the same kinds", () => {
    const md = fs.readFileSync(path.join(HERE, "..", "JPSF.md"), "utf8");
    const documented = [...md.matchAll(/^### `([a-z_]+)`/gm)].map((m) => m[1]).sort();
    assert.deepEqual(documented, Object.keys(KINDS).sort());
    for (const st of STREAMS) assert.ok(md.includes("`" + st + "`"), "stream documented: " + st);
  });

  const bad = [
    ["no id", { ...ev("order", T0, 1, { position: 1 }), id: "" }, /id missing/],
    ["unknown driver", ev("order", T0, 99, { position: 1 }), /not in the entry list/],
    ["outside window", ev("order", T0 + 99999 * S, 1, { position: 1 }), /outside the session window/],
    ["t not ms", { ...ev("order", T0, 1, { position: 1 }), t: "2026-07-05" }, /t is not a time/],
    ["rx absent", (() => { const e = ev("order", T0, 1, { position: 1 }); delete e.rx; return e; })(), /rx missing/],
    ["lap time impossible", lap(1, 1, T0, 12.3, null), /time_s: out of range/],
    ["sectors disagree with lap", lap(1, 1, T0, 90, [30, 30, 40]), /add up to/],
    ["position 0", ev("order", T0, 1, { position: 0 }), /out of range/],
    ["gap with no value", ev("gap", T0, 1, { to_leader: { s: null, laps: 0 }, interval: null }), /laps behind/],
    ["negative gap", ev("gap", T0, 1, { to_leader: { s: -1, laps: 0 }, interval: null }), /gap seconds invalid/],
    ["stationary longer than lane", ev("pit", T0, 1, { lap: 3, entry_t: T0 - 20 * S, exit_t: T0, lane_s: 20, stop_s: 25 }), /stationary longer/],
    ["pit entry after exit", ev("pit", T0, 1, { lap: 3, entry_t: T0 + S, exit_t: T0, lane_s: 20, stop_s: 2 }), /entry after exit/],
    ["unknown compound", ev("stint", T0, 1, { stint: 1, compound: "ultrasoft", lap_start: 1, age_at_start: 0 }), /compound/],
    ["humidity 140", ev("weather", T0, null, { source: "circuit", humidity_pct: 140 }), /humidity_pct/],
    ["forecast unlabelled", ev("weather", T0, null, { air_c: 20 }), /source: required/],
    ["speed 600", ev("car", T0, 1, { speed_kph: 600 }), /speed_kph/],
    ["gear 9", ev("car", T0, 1, { gear: 9 }), /gear/],
    ["driver on a global kind", { ...ev("track_status", T0, null, { status: "sc" }), driver: 1 }, /must be null/],
    ["classified with no position", ev("result", T0, 1, { status: "classified", position: null }), /without a position/],
    ["empty race control text", ev("race_control", T0, null, { category: "other", message: "" }), /message/],
  ];
  for (const [name, e, re] of bad) test("rejects: " + name, () => assert.match(validateEvent(e, ctx) ?? "VALID", re));

  test("null is accepted wherever a value can be unknown", () => {
    assert.equal(validateEvent(lap(1, 1, T0, null, [null, null, null]), ctx), null);
    assert.equal(validateEvent(ev("position", T0, 1, { x: 10, y: 20, z: null }), ctx), null);
    assert.equal(validateEvent(ev("gap", T0, 1, { to_leader: null, interval: null }), ctx), null);
    assert.equal(validateEvent(ev("pit", T0, 1, { lap: 3, entry_t: null, exit_t: T0, lane_s: null, stop_s: null }), ctx), null);
  });

  test("unknown kinds are flagged for ignoring, not as errors", () => {
    assert.equal(validateEvent(ev("tyre_pressure", T0, 1, {}), ctx), "unknown_kind");
  });

  test("manifest checks", () => {
    assert.deepEqual(validateManifest(manifest()), []);
    assert.match(validateManifest(manifest({ jpsf: "2.0" })).join(), /version/);
    assert.match(validateManifest(manifest({ provenance: { mode: "maybe" } })).join(), /mode/);
    const m = manifest(); m.drivers.push({ number: 1, code: "DUP" });
    assert.match(validateManifest(m).join(), /repeated/);
    assert.throws(() => new SessionStore(manifest({ session: { type: "Grand Prix" } })), /Invalid JPSF manifest/);
  });
});

describe("ingest: duplicates, order, corrections", () => {
  test("the same events twice change nothing", () => {
    const s = store(smallRace());
    const before = strip(s.snapshot(T0 + 200 * S));
    const r = s.ingest(smallRace());
    assert.equal(r.accepted, 0);
    assert.equal(r.duplicate, smallRace().length);
    assert.deepEqual(strip(s.snapshot(T0 + 200 * S)), before);
  });

  test("a resend with a different receive time is still a duplicate", () => {
    const s = store();
    s.ingest([{ ...ev("order", T0, 1, { position: 1 }), rx: T0 + 10 }]);
    assert.equal(s.ingest([{ ...ev("order", T0, 1, { position: 1 }), rx: T0 + 999 }]).duplicate, 1);
  });

  test("any arrival order gives the same session", () => {
    const ordered = strip(store(smallRace()).snapshot(T0 + 150 * S));
    for (const seed of [1, 2, 3, 42, 99]) assert.deepEqual(strip(store(shuffled(smallRace(), seed)).snapshot(T0 + 150 * S)), ordered, "seed " + seed);
  });

  test("events arriving in separate batches out of order give the same session", () => {
    const all = shuffled(smallRace(), 5);
    const s = store();
    for (let i = 0; i < all.length; i += 3) s.ingest(all.slice(i, i + 3));
    assert.deepEqual(strip(s.snapshot(T0 + 150 * S)), strip(store(smallRace()).snapshot(T0 + 150 * S)));
  });

  test("an older sample arriving late never replaces a newer one", () => {
    const s = store();
    s.ingest([ev("order", T0 + 50 * S, 1, { position: 2 })]);
    s.ingest([ev("order", T0 + 10 * S, 1, { position: 5 })]); // older fact, delivered late
    assert.equal(row(s.snapshot(T0 + 60 * S), 1).position, 2);
    assert.equal(row(s.snapshot(T0 + 20 * S), 1).position, 5); // but it is right for its own time
  });

  test("a correction with a higher revision replaces the fact", () => {
    const s = store();
    s.ingest([lap(1, 1, T0, 91.2, [30, 30.6, 30.6])]);
    const r = s.ingest([{ ...lap(1, 1, T0, 90.2, [30, 30.1, 30.1]), rev: 1 }]);
    assert.equal(r.corrected, 1);
    assert.equal(row(s.snapshot(T0 + 100 * S), 1).last_lap.time_s, 90.2);
  });

  test("an out-of-order delivery of the original cannot undo a correction", () => {
    const s = store();
    s.ingest([{ ...lap(1, 1, T0, 90.2, [30, 30.1, 30.1]), rev: 1 }]);
    const r = s.ingest([lap(1, 1, T0, 91.2, [30, 30.6, 30.6])]);
    assert.equal(r.stale_correction, 1);
    assert.equal(row(s.snapshot(T0 + 100 * S), 1).last_lap.time_s, 90.2);
  });

  test("same revision: the later-received version wins, an earlier one is ignored", () => {
    const s = store();
    s.ingest([{ ...lap(1, 1, T0, 91.2, [30, 30.6, 30.6]), rx: T0 + 92 * S }]);
    assert.equal(s.ingest([{ ...lap(1, 1, T0, 90.2, [30, 30.1, 30.1]), rx: T0 + 95 * S }]).corrected, 1);
    assert.equal(s.ingest([{ ...lap(1, 1, T0, 99.9, [33, 33.4, 33.5]), rx: T0 + 93 * S }]).stale_correction, 1);
    assert.equal(row(s.snapshot(T0 + 100 * S), 1).last_lap.time_s, 90.2);
  });

  test("a 'correction' that moves a fact to another driver is rejected", () => {
    const s = store([ev("order", T0, 1, { position: 1 })]);
    const r = s.ingest([{ ...ev("order", T0, 2, { position: 1 }), id: `order/1/${T0}`, rev: 1 }]);
    assert.equal(r.rejected, 1);
  });

  test("rejected events never reach the session, and are reported", () => {
    const s = store([lap(1, 1, T0, 12, null), ev("order", T0, 99, { position: 1 }), ev("order", T0, 1, { position: 1 })]);
    const q = s.quality();
    assert.equal(q.stats.rejected, 2);
    assert.equal(q.stats.accepted, 1);
    assert.ok(Object.keys(q.rejected_by_reason).length >= 2);
    assert.equal(row(s.snapshot(T0 + 200 * S), 1).last_lap, null);
  });

  test("unknown kinds are ignored and counted", () => {
    const s = store([ev("tyre_pressure", T0, 1, { psi: 22 })]);
    assert.equal(s.quality().stats.ignored_unknown_kind, 1);
    assert.equal(s.quality().stats.rejected, 0);
  });
});

describe("missing values stay missing", () => {
  test("a lap with no time is shown as no time, never 0", () => {
    const s = store([lap(1, 1, T0, 90, [30, 30, 30]), lap(1, 2, T0 + 90 * S, null, [30, null, null]), lap(1, 3, T0 + 185 * S, 89, [29, 30, 30])]);
    const r = row(s.snapshot(T0 + 186 * S), 1);
    assert.equal(r.last_lap.lap, 2);
    assert.equal(r.last_lap.time_s, null);
    assert.equal(r.best_lap.time_s, 90);
  });

  test("gaps: unknown stays null, lapped stays laps", () => {
    const snap = store(smallRace()).snapshot(T0 + 100 * S);
    assert.deepEqual(row(snap, 3).gap_to_leader, { s: null, laps: 1 });
    assert.deepEqual(row(snap, 3).interval, { s: 40.2, laps: 0 });
    const s2 = store([ev("gap", T0, 1, { to_leader: null, interval: null })]);
    assert.equal(row(s2.snapshot(T0 + S), 1).gap_to_leader, null);
    assert.equal(row(s2.snapshot(T0 + S), 2).gap_to_leader, null); // no data at all
  });

  test("an old gap is flagged stale, never passed off as current", () => {
    const s = store([ev("gap", T0, 2, { to_leader: { s: 3.2, laps: 0 }, interval: { s: 3.2, laps: 0 } })]);
    assert.equal(row(s.snapshot(T0 + 5 * S), 2).gap_stale, false);
    assert.equal(row(s.snapshot(T0 + 31 * S), 2).gap_stale, true);
    assert.equal(row(s.snapshot(T0 + 31 * S), 2).gap_age_s, 31);
    assert.equal(row(s.snapshot(T0 + 31 * S), 1).gap_stale, null); // no gap at all
  });

  test("gap to leader and interval are kept apart", () => {
    const snap = store(smallRace()).snapshot(T0 + 100 * S);
    assert.deepEqual(row(snap, 2).gap_to_leader, { s: 1.5, laps: 0 });
    assert.notDeepEqual(row(snap, 3).gap_to_leader, row(snap, 3).interval);
  });

  test("unknown tyre age stays unknown", () => {
    const r = row(store(smallRace()).snapshot(T0 + 100 * S), 3);
    assert.equal(r.tyre.compound, "soft");
    assert.equal(r.tyre.age_laps, null);
  });

  test("weather nulls stay null", () => {
    const s = store([ev("weather", T0, null, { source: "circuit", air_c: 20.1, track_c: null, humidity_pct: null, pressure_hpa: null, rain: null, wind_ms: null, wind_dir_deg: null })]);
    const w = s.snapshot(T0 + 30 * S).weather;
    assert.equal(w.air_c, 20.1);
    for (const k of ["track_c", "humidity_pct", "rain", "wind_ms"]) assert.equal(w[k], null, k);
    assert.equal(w.age_s, 30);
  });

  test("pit lane time and stationary time are separate; an unknown stop time stays unknown", () => {
    const s = store([ev("pit", T0 + 60 * S, 1, { lap: 1, entry_t: T0 + 30 * S, exit_t: T0 + 60 * S, lane_s: 30, stop_s: null })]);
    const h = row(s.snapshot(T0 + 61 * S), 1).pits.history[0];
    assert.equal(h.lane_s, 30);
    assert.equal(h.stop_s, null);
  });
});

describe("nothing from the future", () => {
  test("sectors appear as they are completed; the lap time at the line", () => {
    const s = store([lap(1, 1, T0, 90, [30, 30, 30])]);
    const at = (sec) => row(s.snapshot(T0 + sec * S), 1);
    assert.deepEqual(at(10).sectors.map((x) => x.state), ["pending", "pending", "pending"]);
    assert.deepEqual(at(31).sectors.map((x) => x.time_s), [30, null, null]);
    assert.deepEqual(at(61).sectors.map((x) => x.time_s), [30, 30, null]);
    assert.equal(at(61).last_lap, null);
    assert.equal(at(89.9).last_lap, null);
    assert.equal(at(90).last_lap.time_s, 90);
  });

  test("a stint's length is not known until the next stint starts", () => {
    const E = [ev("stint", T0, 1, { stint: 1, compound: "medium", lap_start: 1, age_at_start: 0 }),
      ev("stint", T0 + 300 * S, 1, { stint: 2, compound: "hard", lap_start: 4, age_at_start: 0 })];
    const s = store(E);
    assert.equal(row(s.snapshot(T0 + 100 * S), 1).stints[0].lap_end, null);
    assert.equal(row(s.snapshot(T0 + 100 * S), 1).stints.length, 1);
    assert.equal(row(s.snapshot(T0 + 301 * S), 1).stints[0].lap_end, 3);
  });

  test("the result is invisible before it is known; then it sets the order", () => {
    const E = [...smallRace(), ev("result", T0 + 280 * S, 1, { position: 2, status: "classified", laps: 3, gap: { s: 5, laps: 0 }, time_s: 273, points: 18 }),
      ev("result", T0 + 280 * S, 2, { position: 1, status: "classified", laps: 3, gap: null, time_s: 268, points: 25 }),
      ev("result", T0 + 280 * S, 3, { position: null, status: "dnf", laps: 2, gap: null, time_s: null, points: 0 })];
    const s = store(E);
    assert.equal(row(s.snapshot(T0 + 279 * S), 1).position, 1);
    assert.equal(row(s.snapshot(T0 + 279 * S), 1).position_source, "order");
    const after = s.snapshot(T0 + 281 * S);
    assert.equal(row(after, 1).position, 2);
    assert.equal(row(after, 1).position_source, "result");
    assert.equal(row(after, 3).status, "retired");
    assert.equal(after.tower[0].driver, 2);
  });

  test("a deleted lap counts until race control deletes it, then never", () => {
    const E = [lap(1, 1, T0, 90, [30, 30, 30]), lap(1, 2, T0 + 90 * S, 85, [28, 28, 29]), lap(1, 3, T0 + 175 * S, 89, [29, 30, 30]),
      ev("lap_deleted", T0 + 200 * S, 1, { lap: 2, reason: "track limits at turn 4" })];
    const s = store(E, { drivers: [{ number: 1, code: "AAA" }] });
    assert.equal(row(s.snapshot(T0 + 180 * S), 1).best_lap.time_s, 85);
    const r = row(s.snapshot(T0 + 265 * S), 1);
    assert.equal(r.best_lap.time_s, 89);
    assert.equal(s.snapshot(T0 + 265 * S).bests.lap_s, 89);
  });
});

describe("personal and session bests", () => {
  test("marks the right laps", () => {
    const snap = store(smallRace()).snapshot(T0 + 200 * S);
    assert.equal(snap.bests.complete, true);
    assert.equal(snap.bests.lap_s, 88.5);
    assert.equal(row(snap, 1).best_lap.lap, 2);
    assert.equal(row(snap, 1).last_lap.session_best, true);
    assert.equal(row(snap, 2).last_lap.session_best, false);
    assert.equal(row(snap, 2).last_lap.personal_best, true); // equal-best counts as personal best
  });

  test("session bests are withheld when any driver's laps are missing", () => {
    const E = smallRace().filter((e) => !(e.kind === "lap" && e.driver === 3 && e.data.lap === 2));
    const snap = store(E).snapshot(T0 + 290 * S);
    assert.equal(snap.bests.complete, false);
    assert.match(snap.bests.withheld_because.join(), /car 3 missing lap 2/);
    assert.ok(snap.tower.every((r) => !r.last_lap || r.last_lap.session_best === false));
    assert.ok(snap.tower.every((r) => r.sectors.every((x) => x.session_best === false)));
  });
});

describe("session state", () => {
  test("status, track status and sector flags follow their events", () => {
    const E = [ev("session_status", T0, null, { status: "started" }), ev("track_status", T0, null, { status: "green" }),
      ev("sector_flag", T0 + 10 * S, null, { sector: 7, flag: "yellow" }), ev("sector_flag", T0 + 20 * S, null, { sector: 7, flag: "clear" }),
      ev("track_status", T0 + 30 * S, null, { status: "red" }), ev("session_status", T0 + 31 * S, null, { status: "suspended" }),
      ev("session_status", T0 + 900 * S, null, { status: "started" }), ev("track_status", T0 + 900 * S, null, { status: "green" }),
      ev("track_status", T0 + 5000 * S, null, { status: "chequered" }), ev("session_status", T0 + 5000 * S, null, { status: "finished" })];
    const s = store(E);
    const at = (sec) => s.snapshot(T0 + sec * S).session;
    assert.equal(s.snapshot(T0 - S).session.status, "scheduled");
    assert.deepEqual(at(15).sector_flags, { 7: "yellow" });
    assert.deepEqual(at(25).sector_flags, {});
    assert.equal(at(100).status, "suspended");
    assert.equal(at(100).track_status, "red");
    assert.equal(at(1000).status, "started");
    assert.equal(at(5001).status, "finished");
    assert.equal(at(5001).track_status, "chequered");
    assert.equal(at(100).clock.elapsed_s, 100);
  });

  test("current lap is the leader's, capped at the scheduled distance", () => {
    const s = store(smallRace(), { session: { laps_scheduled: 2 } });
    assert.equal(s.snapshot(T0 + 100 * S).session.lap.current, 2);
    assert.equal(s.snapshot(T0 + 200 * S).session.lap.current, 2); // capped
    assert.equal(s.snapshot(T0 + 100 * S).session.lap.total, 2);
    const unknown = store(smallRace(), { session: { laps_scheduled: null } });
    assert.equal(unknown.snapshot(T0 + 100 * S).session.lap.total, null);
  });

  test("timed sessions count down to the scheduled end", () => {
    const s = store([ev("session_status", T0, null, { status: "started" })], { session: { type: "FP1", format: "timed", scheduled_end: T0 + 3600 * S } });
    assert.equal(s.snapshot(T0 + 600 * S).session.clock.remaining_s, 3000);
    assert.equal(s.snapshot(T0 + 600 * S).session.clock.remaining_basis, "scheduled_end");
  });

  test("driver status: pit, out lap, no timing (never assumed retired), finished", () => {
    const E = [ev("session_status", T0, null, { status: "started" }),
      lap(1, 1, T0, 90, [30, 30, 30]), lap(1, 2, T0 + 90 * S, 110, [30, 30, 50]),
      ev("pit", T0 + 225 * S, 1, { lap: 2, entry_t: T0 + 195 * S, exit_t: T0 + 225 * S, lane_s: 30, stop_s: 2.5 }),
      lap(1, 3, T0 + 200 * S, 100, [40, 30, 30], { pit_out: true }), lap(1, 4, T0 + 300 * S, 90, [30, 30, 30]),
      lap(2, 1, T0, 91, [30, 30, 31]), // car 2 stops reporting after lap 1
      ev("track_status", T0 + 380 * S, null, { status: "chequered" })];
    const s = store(E);
    const st = (d, sec) => row(s.snapshot(T0 + sec * S), d).status;
    assert.equal(st(1, 100), "running");
    assert.equal(st(1, 210), "pit");
    assert.equal(row(s.snapshot(T0 + 210 * S), 1).pits.in_pit, true);
    assert.equal(row(s.snapshot(T0 + 210 * S), 1).pits.completed, 0);
    assert.equal(st(1, 230), "out_lap");
    assert.equal(row(s.snapshot(T0 + 230 * S), 1).pits.completed, 1);
    assert.equal(row(s.snapshot(T0 + 301 * S), 1).last_lap.pit_out, true);
    assert.equal(row(s.snapshot(T0 + 201 * S), 1).last_lap.pit_in, true);
    assert.equal(st(1, 391), "finished");
    assert.equal(st(2, 120), "running");
    assert.equal(st(2, 400), "no_timing");
    assert.equal(st(3, 100), "no_timing");
  });

  test("tyre age counts laps completed on the set", () => {
    const s = store(smallRace());
    assert.equal(row(s.snapshot(T0 + 10 * S), 2).tyre.age_laps, 3);
    assert.equal(row(s.snapshot(T0 + 100 * S), 2).tyre.age_laps, 4);
    assert.equal(row(s.snapshot(T0 + 100 * S), 2).tyre.derived, true);
  });

  test("race control in time order; weather is the latest reading", () => {
    const E = [ev("race_control", T0 + 50 * S, null, { category: "other", message: "B" }), ev("race_control", T0 + 10 * S, null, { category: "other", message: "AA" }),
      ev("weather", T0, null, { source: "circuit", air_c: 20 }), ev("weather", T0 + 60 * S, null, { source: "circuit", air_c: 21 })];
    const snap = store(E).snapshot(T0 + 70 * S);
    assert.deepEqual(snap.race_control.map((m) => m.message), ["AA", "B"]);
    assert.equal(snap.weather.air_c, 21);
    assert.equal(store(E).snapshot(T0 + 30 * S).race_control.length, 1);
  });
});

describe("positions", () => {
  test("fresh, delayed, lost by age, and never moved forward", () => {
    const s = store([ev("position", T0, 1, { x: 100, y: 200, z: 5 })]);
    const p = (sec) => row(s.snapshot(T0 + sec * S), 1).position_xy;
    assert.equal(p(1).state, "fresh");
    assert.equal(p(5).state, "delayed");
    assert.deepEqual([p(5).x, p(5).y], [100, 200]); // same coordinates: no extrapolation
    assert.equal(p(11).state, "lost");
    assert.equal(row(s.snapshot(T0 + S), 2).position_xy.state, "lost");
    assert.equal(row(s.snapshot(T0 + S), 2).position_xy.x, null);
  });

  test("inside a pit transit the car is shown as in the pit", () => {
    const s = store([ev("position", T0 + 40 * S, 1, { x: 1, y: 2, z: null }), ev("pit", T0 + 60 * S, 1, { lap: 1, entry_t: T0 + 30 * S, exit_t: T0 + 60 * S, lane_s: 30, stop_s: 2 })]);
    assert.equal(row(s.snapshot(T0 + 41 * S), 1).position_xy.state, "pit");
    assert.equal(row(s.snapshot(T0 + 41 * S), 1).position_xy.z, null);
  });
});

describe("freshness", () => {
  test("historical: labelled HISTORICAL with age, gaps in the record flagged, missing streams UNAVAILABLE", () => {
    const E = [ev("session_status", T0, null, { status: "started" }), ev("position", T0 + 10 * S, 1, { x: 1, y: 1, z: 1 }), ev("order", T0 + 10 * S, 1, { position: 1 })];
    const s = store(E, { provenance: { mode: "historical" }, streams: { telemetry: { available: false, note: "not ingested" } } });
    const f = s.snapshot(T0 + 11 * S).freshness;
    assert.equal(f.positions.label, "HISTORICAL");
    assert.equal(f.positions.age_s, 1);
    assert.equal(f.positions.gap, false);
    assert.equal(f.telemetry.label, "UNAVAILABLE");
    assert.equal(f.weather.label, "UNAVAILABLE");
    assert.equal(s.snapshot(T0 + 30 * S).freshness.positions.gap, true);
    assert.equal(s.snapshot(T0 + 30 * S).freshness.timing.gap, false); // within its 30 s threshold
  });

  test("simulated sessions say so", () => {
    assert.equal(store(smallRace()).snapshot(T0 + 10 * S).freshness.timing.label, "SIMULATED");
    assert.equal(store(smallRace()).snapshot(T0 + 10 * S).mode, "simulated");
  });

  test("live: each stream ages on its own, then DISCONNECTED, then recovers", () => {
    let now = T0;
    const s = store(null, { provenance: { mode: "live" } }, { now: () => now });
    s.ingest([{ ...ev("position", T0, 1, { x: 1, y: 1, z: 1 }), rx: T0 }, { ...ev("order", T0, 1, { position: 1 }), rx: T0 },
      { ...ev("race_control", T0, null, { category: "other", message: "X" }), rx: T0 }]);
    s.heartbeat(T0);
    const f = () => s.snapshot(now).freshness;
    assert.equal(f().positions.label, "LIVE");
    now = T0 + 5 * S;
    assert.equal(f().positions.label, "DELAYED"); // 2 s threshold
    assert.equal(f().timing.label, "LIVE");       // 10 s threshold: timing is fine
    now = T0 + 20 * S;
    assert.equal(f().positions.label, "STALE");
    assert.equal(f().timing.label, "DELAYED");
    s.heartbeat(now);
    assert.equal(f().race_control.label, "LIVE"); // quiet but connected
    s.setConnection("disconnected");
    assert.ok(Object.values(f()).filter((x) => x.label !== "UNAVAILABLE").every((x) => x.label === "DISCONNECTED"));
    // reconnect: the server resends recent history; nothing doubles
    s.setConnection("connected");
    const r = s.ingest([{ ...ev("order", T0, 1, { position: 1 }), rx: now }, { ...ev("order", now, 1, { position: 1 }), rx: now }]);
    assert.equal(r.duplicate, 1);
    assert.equal(r.accepted, 1);
    assert.equal(f().timing.label, "LIVE");
  });

  test("live: nothing received yet is not LIVE", () => {
    const s = store(null, { provenance: { mode: "live" }, streams: { timing: { available: true } } }, { now: () => T0 });
    assert.equal(s.snapshot(T0).freshness.timing.label, "STALE");
  });
});

describe("subscriptions", () => {
  test("a panel hears only about changes to its own section", () => {
    const s = store(smallRace());
    const calls = { weather: 0, race_control: 0 };
    s.subscribe("weather", () => calls.weather++);
    const off = s.subscribe("race_control", () => calls.race_control++);
    s.setTime(T0 + 10 * S);
    s.setTime(T0 + 10 * S);
    assert.equal(calls.race_control, 1);
    s.setTime(T0 + 101 * S); // VSC message appears
    assert.equal(calls.race_control, 2);
    off();
    s.ingest([ev("race_control", T0 + 50 * S, null, { category: "other", message: "LATE" })]);
    assert.equal(calls.race_control, 2);
    assert.ok(calls.weather >= 1); // weather age changes with time
    assert.throws(() => s.subscribe("nonsense", () => {}), /Unknown section/);
  });
});
