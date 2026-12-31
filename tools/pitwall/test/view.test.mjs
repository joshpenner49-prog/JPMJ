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
