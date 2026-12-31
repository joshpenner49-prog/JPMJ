// JP Pit Wall 1C: the view layer presents the store's states and never makes its own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { carView, fmtClock, fmtDur } from "../app/view/states.mjs";

const T = 1_000_000;
const row = (pos, extra = {}) => ({ driver: 1, code: "AAA", status: "running", position_xy: pos, ...extra });
const loc = (state, extra = {}) => ({ zone: state.includes("pit") ? "pit_lane" : state.includes("off") ? "off_track" : "track", zone_since: T - 5000, stationary: state.startsWith("stopped") || state === "pit_stop", stationary_since: T - 3000, state, provider_pit: state === "pit_stop", suspended: false, derived: true, method: "pitwall-geometry-1", ...extra });

test("fresh position: drawn at exactly the recorded point, with the derived state", () => {
  const v = carView(row({ x: 123, y: -456, state: "fresh", age_s: 0.2, location: loc("on_track") }), T);
  assert.equal(v.draw, true);
  assert.equal(v.x, 123);
  assert.equal(v.y, -456);
  assert.equal(v.kind, "on_track");
  assert.equal(v.delayed, false);
});

test("delayed position: drawn, marked delayed, with its age; never as current", () => {
  const v = carView(row({ x: 1, y: 2, state: "delayed", age_s: 4.25, location: loc("on_track") }), T);
  assert.equal(v.draw, true);
  assert.equal(v.delayed, true);
  assert.ok(v.detail.some((d) => d === "Position 4.3 s old"), v.detail.join("|"));
});

test("lost, loading, unavailable, error, outside: not drawn, each with its reason", () => {
  const want = { lost: "No current position", loading: "Loading positions", unavailable: "No positions for this session", error: "Positions failed to load", outside: "Outside the recording" };
  for (const [state, words] of Object.entries(want)) {
    // even if a stale x/y is present, it is not drawn
    const v = carView(row({ x: 9, y: 9, state, age_s: 42, location: null }), T);
    assert.equal(v.draw, false, state);
    assert.equal(v.x, null, state);
    assert.equal(v.label, words, state);
  }
  assert.ok(carView(row({ x: 9, y: 9, state: "lost", age_s: 125, location: null }), T).detail.includes("last fix 2m 05s ago"));
});

test("retired car without a position: says retired", () => {
  const v = carView(row({ x: null, y: null, state: "lost", age_s: null, location: null }, { status: "retired" }), T);
  assert.equal(v.draw, false);
  assert.equal(v.label, "Retired");
  assert.equal(v.short, "RET");
});

test("pit states map one to one; the stop time comes from the store's stationary_since", () => {
  for (const s of ["pit_lane", "pit_stop", "stopped_in_pit_lane", "stopped_on_track", "off_track", "stopped_off_track"]) {
    const v = carView(row({ x: 1, y: 1, state: s === "pit_stop" ? "pit" : "fresh", age_s: 0.1, location: loc(s) }), T);
    assert.equal(v.kind, s);
    assert.equal(v.draw, true);
  }
  const stop = carView(row({ x: 1, y: 1, state: "pit", age_s: 0.1, location: loc("pit_stop") }), T);
  assert.equal(stop.label, "Pit stop");
  assert.ok(stop.detail.includes("Stationary for 3 s"));
  assert.ok(stop.detail.includes("Timing: in the pit lane"));
});

test("red flag: a car held in the pit lane is worded as held, the state is the store's", () => {
  const v = carView(row({ x: 1, y: 1, state: "pit", age_s: 0.1, location: loc("pit_stop", { suspended: true }) }, { status: "suspended" }), T);
  assert.equal(v.kind, "pit_stop");
  assert.equal(v.label, "Held in the pit lane (red flag)");
  assert.ok(v.detail.includes("Session suspended"));
});

test("no derived location (withheld session): drawn as a position only, kind unknown", () => {
  const v = carView(row({ x: 1, y: 1, state: "fresh", age_s: 0.1, location: null }), T);
  assert.equal(v.draw, true);
  assert.equal(v.kind, "unknown");
  assert.ok(v.detail.includes("Location not derived for this session"));
});

test("the view module computes nothing from time except durations the store dated", () => {
  // same row, different T: only the "for N s" wording changes, never position, kind or draw
  const r = row({ x: 5, y: 6, state: "fresh", age_s: 0.3, location: loc("pit_stop") });
  const a = carView(r, T), b = carView(r, T + 60000);
  assert.deepEqual([a.draw, a.x, a.y, a.kind, a.delayed], [b.draw, b.x, b.y, b.kind, b.delayed]);
});

test("formatting", () => {
  assert.equal(fmtClock(3725), "1:02:05");
  assert.equal(fmtClock(65), "1:05");
  assert.equal(fmtClock(null), "–");
  assert.equal(fmtDur(59.9), "59 s");
  assert.equal(fmtDur(3900), "1h 05m");
});

/* ---------- timing tower cells (1D) ---------- */
import { towerCells, fmtLap, fmtGap } from "../app/view/tower-cells.mjs";

const RACE = { format: "laps", type: "RACE" };
const trow = (o = {}) => ({
  driver: 16, code: "LEC", name: "Charles Leclerc", team: "Ferrari", colour: "#ED1131", position: 2, status: "running",
  gap_to_leader: { s: 10.5, laps: 0 }, interval: { s: 3.1, laps: 0 }, gap_age_s: 2, gap_stale: false,
  lap: { current: 35, completed: 34 },
  last_lap: { lap: 34, time_s: 90.5, deleted: false, pit_out: false, pit_in: false, interrupted: false, personal_best: false, session_best: false },
  best_lap: { lap: 27, time_s: 90.25, derived: true },
  sectors: [{ time_s: 30.1, state: "complete", personal_best: true, session_best: false }, { time_s: 30.2, state: "complete", personal_best: false, session_best: true }, { time_s: null, state: "pending" }],
  tyre: { stint: 2, compound: "hard", age_laps: 9, laps_on_set: 9, derived: true },
  pits: { completed: 1, in_pit: false, history: [] }, result: null, classification: null, ...o,
});

test("tower: gap and interval are the two published values, kept separate", () => {
  const c = towerCells(trow(), RACE);
  assert.equal(c.a.t, "+3.100");
  assert.equal(c.b.t, "+10.500");
  assert.equal(c.a.stale, false);
});

test("tower: lapped cars show laps; the leader shows LEADER and no interval", () => {
  assert.equal(towerCells(trow({ gap_to_leader: { s: null, laps: 2 } }), RACE).b.t, "+2 LAPS");
  assert.equal(towerCells(trow({ gap_to_leader: { s: null, laps: 1 } }), RACE).b.t, "+1 LAP");
  const l = towerCells(trow({ position: 1, gap_to_leader: { s: 0, laps: 0 }, interval: { s: 0, laps: 0 } }), RACE);
  assert.equal(l.b.t, "LEADER");
  assert.equal(l.a.t, null);
});

test("tower: a stale gap is marked stale, never shown as current", () => {
  const c = towerCells(trow({ gap_stale: true, gap_age_s: 48 }), RACE);
  assert.equal(c.a.stale, true);
  assert.equal(c.b.stale, true);
  assert.match(c.b.title, /48 s ago: not current/);
});

test("tower: no gap known: a dash, not a number", () => {
  const c = towerCells(trow({ gap_to_leader: null, interval: null }), RACE);
  assert.equal(c.a.t, null);
  assert.equal(c.b.t, null);
});

test("tower: sectors as revealed; pending stays empty; best marks from the store", () => {
  const c = towerCells(trow(), RACE);
  assert.deepEqual(c.sectors.map((s) => [s.t, s.cls]), [["30.100", "pb"], ["30.200", "sb"], [null, "pending"]]);
});

test("tower: last lap with flags", () => {
  assert.equal(towerCells(trow(), RACE).last.t, "1:30.500");
  assert.equal(towerCells(trow({ last_lap: { ...trow().last_lap, deleted: true } }), RACE).last.cls, "del");
  assert.equal(towerCells(trow({ last_lap: { ...trow().last_lap, session_best: true, personal_best: true } }), RACE).last.cls, "sb");
  assert.match(towerCells(trow({ last_lap: { ...trow().last_lap, pit_in: true } }), RACE).last.title, /pit in/);
  assert.equal(towerCells(trow({ last_lap: null }), RACE).last.t, null);
});

test("tower: tyre compound and age; missing tyre is shown as unknown", () => {
  const c = towerCells(trow(), RACE);
  assert.equal(c.tyre.t, "H");
  assert.equal(c.tyre.age, 9);
  assert.match(c.tyre.title, /age derived/);
  assert.equal(towerCells(trow({ tyre: null }), RACE).tyre, null);
});

test("tower: pit indicators and statuses", () => {
  assert.equal(towerCells(trow({ status: "pit", pits: { completed: 1, in_pit: true } }), RACE).status.t, "PIT");
  assert.equal(towerCells(trow({ status: "pit", pits: { completed: 1, in_pit: true } }), RACE).pits.inPit, true);
  assert.equal(towerCells(trow({ status: "out_lap" }), RACE).status.t, "OUT");
  const ret = towerCells(trow({ status: "retired" }), RACE);
  assert.equal(ret.status.t, "RET");
  assert.equal(ret.dim, true);
  assert.equal(towerCells(trow({ status: "no_timing" }), RACE).status.t, "N/T");
  assert.equal(towerCells(trow({ status: "eliminated" }), { format: "timed", type: "Q" }).status.t, "ELIM");
  assert.equal(towerCells(trow({ status: "running" }), RACE).status, null);
});

test("tower: after the result, the official gap; DNF for retirements; no interval", () => {
  const fin = towerCells(trow({ status: "finished", result: { position: 2, status: "classified", gap: { s: 0.5, laps: 0 } } }), RACE);
  assert.equal(fin.b.t, "+0.500");
  assert.equal(fin.a.t, null);
  assert.equal(towerCells(trow({ status: "finished", position: 1, result: { position: 1, status: "classified", gap: { s: 0, laps: 0 } } }), RACE).b.t, "WINNER");
  assert.equal(towerCells(trow({ status: "retired", result: { position: null, status: "dnf", gap: null } }), RACE).b.t, "DNF");
});

test("tower: qualifying shows best time and gap to first from the classification", () => {
  const Q = { format: "timed", type: "Q" };
  const c = towerCells(trow({ gap_to_leader: null, interval: null, classification: { position: 2, segment: "Q2", best_s: { Q1: 75.5, Q2: 75.25 }, eliminated_in: null, provisional: true, gap_to_first_s: 0.125 } }), Q);
  assert.equal(c.a.t, "1:15.250");
  assert.equal(c.b.t, "+0.125");
  const e = towerCells(trow({ status: "eliminated", classification: { position: 21, segment: "Q1", best_s: { Q1: 76.0 }, eliminated_in: "Q1", gap_to_first_s: null } }), Q);
  assert.equal(e.b.t, "OUT Q1");
  assert.equal(e.dim, true);
});

test("tower formatting", () => {
  assert.equal(fmtLap(92.5), "1:32.500");
  assert.equal(fmtLap(59.5), "59.500");
  assert.equal(fmtLap(null), null);
  assert.equal(fmtGap({ s: 1.5, laps: 0 }), "+1.500");
  assert.equal(fmtGap(null), null);
});
