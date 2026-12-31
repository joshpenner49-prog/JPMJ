/* Session types and suspensions: unit tests on invented data (labelled simulated).
   Qualifying segments and their clocks, practice clocks, red flags in races and qualifying,
   eliminations, laps begun before the flag, deletions after a segment, classification order.
   Run: node --test tools/pitwall/test/*.test.mjs */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { validateEvent, validateManifest } from "../src/jpsf.mjs";
import { SessionStore } from "../src/store.mjs";
import { T0, S, manifest, ev, lap } from "./helpers.mjs";

const ctx = { drivers: new Set([1, 2, 3]), window: [T0 - 3600 * S, T0 + 20000 * S] };
const row = (snap, d) => snap.tower.find((r) => r.driver === d);
const status = (t, st, segment) => ev("session_status", t, null, segment ? { status: st, segment } : { status: st });

const QSEG = [
  { name: "Q1", duration_s: 600, clock_stops_when_suspended: true, advance: 2 },
  { name: "Q2", duration_s: 300, clock_stops_when_suspended: true, advance: null },
];
const QUALI = { jpsf: "1.1", session: { type: "Q", format: "timed", laps_scheduled: null, laps_scheduled_source: null, segments: QSEG, segments_source: "test fixture" } };

/* Q1: 14:00:00 start, red flag at +200 s, resumes +300 s, ends +700 s (600 s of running).
   Q2: +1000 s to +1300 s. Car 3 is eliminated in Q1 at first; car 2's fastest lap is deleted
   after Q1 has ended, which puts car 2 out instead. */
function quali() {
  return [
    status(T0, "started", "Q1"), status(T0 + 200 * S, "suspended", "Q1"), status(T0 + 300 * S, "started", "Q1"),
    status(T0 + 700 * S, "finished", "Q1"), status(T0 + 1000 * S, "started", "Q2"), status(T0 + 1300 * S, "finished", "Q2"),
    ev("track_status", T0 + 200 * S, null, { status: "red" }), ev("track_status", T0 + 700 * S, null, { status: "chequered" }),
    // car 1: out lap, 80.0, then a lap the red flag interrupts (120 s)
    lap(1, 1, T0 + 10 * S, null, null, { pit_out: true }), lap(1, 2, T0 + 100 * S, 80.0, null), lap(1, 3, T0 + 180 * S, 120.0, null),
    // car 2: 81.0, then 79.5 on a lap begun 50 s before the flag (ends 29.5 s after it)
    lap(2, 1, T0 + 20 * S, null, null, { pit_out: true }), lap(2, 2, T0 + 110 * S, 81.0, null), lap(2, 3, T0 + 650 * S, 79.5, null),
    // car 3: 79.9, then 78.0 on a lap begun 5 s AFTER the flag: it must not count
    lap(3, 1, T0 + 30 * S, null, null, { pit_out: true }), lap(3, 2, T0 + 100 * S, 79.9, null), lap(3, 3, T0 + 705 * S, 78.0, null),
    ev("lap_deleted", T0 + 760 * S, 2, { lap: 3, reason: "track limits" }),
    // Q2
    lap(1, 4, T0 + 1010 * S, null, null, { pit_out: true }), lap(1, 5, T0 + 1100 * S, 78.0, null),
    lap(3, 4, T0 + 1020 * S, null, null, { pit_out: true }), lap(3, 5, T0 + 1110 * S, 78.5, null),
  ];
}
const qstore = (events = quali(), over = {}) => {
  const s = new SessionStore(manifest({ ...QUALI, ...over, session: { ...QUALI.session, ...(over.session || {}) } }));
  s.ingest(events);
  return s;
};

describe("validator: session types", () => {
  test("a lap that includes a red flag or garage time is accepted, not dropped for being slow", () => {
    assert.equal(validateEvent(lap(1, 31, T0, 1500.5, [null, 75.5, 45.5]), ctx), null);
    assert.equal(validateEvent(ev("pit", T0 + 1400 * S, 1, { lap: 30, entry_t: T0, exit_t: T0 + 1400 * S, lane_s: 1400.5, stop_s: null }), ctx), null);
    assert.match(validateEvent(lap(1, 1, T0, 12.3, null), ctx), /out of range/); // still impossible
  });
  test("segments: names checked, qualifying results carry one time per segment", () => {
    assert.equal(validateEvent(status(T0, "started", "Q2"), ctx), null);
    assert.match(validateEvent(status(T0, "started", "Q4"), ctx), /segment/);
    assert.equal(validateEvent(ev("result", T0, 1, { position: 1, status: "classified", laps: 28, gap: null, time_s: null, segments_s: [75.5, 75.25, 75.0] }), ctx), null);
    assert.match(validateEvent(ev("result", T0, 1, { position: 1, status: "classified", segments_s: [76.5, 76.0, 75.5, 75.0] }), ctx), /segments/);
  });
  test("a manifest's segment list must say where its durations come from", () => {
    assert.deepEqual(validateManifest(manifest(QUALI)), []);
    const m = manifest(QUALI);
    delete m.session.segments_source;
    assert.ok(validateManifest(m).some((p) => /segments_source/.test(p)));
    const m2 = manifest(QUALI);
    m2.session.segments = [{ name: "Q1", duration_s: 600 }];
    assert.ok(validateManifest(m2).some((p) => /clock_stops_when_suspended/.test(p)));
  });
});

describe("qualifying", () => {
  test("segments are distinct phases, each with its own start, end and suspensions", () => {
    const snap = qstore().snapshot(T0 + 2000 * S);
    assert.deepEqual(snap.session.segments.map((g) => [g.name, g.start_t - T0, g.finished_t - T0, g.suspensions.length]), [["Q1", 0, 700 * S, 1], ["Q2", 1000 * S, 1300 * S, 0]]);
    assert.equal(snap.session.complete, true);
    assert.equal(qstore().snapshot(T0 + 800 * S).session.complete, false); // Q1 over, Q2 to come
  });

  test("the countdown stops under a red flag and reaches zero at the segment's end", () => {
    const s = qstore();
    const rem = (t) => s.snapshot(T0 + t * S).session.clock.remaining_s;
    assert.equal(rem(100), 500);
    assert.equal(rem(200), 400);
    assert.equal(rem(250), 400); // red flag: frozen
    assert.equal(s.snapshot(T0 + 250 * S).session.clock.state, "suspended");
    assert.equal(rem(299), 400);
    assert.equal(rem(400), 300);
    assert.equal(rem(699), 1);
    assert.equal(s.snapshot(T0 + 800 * S).session.clock.state, "finished");
    assert.equal(rem(800), null); // a finished segment has no countdown
    assert.equal(rem(1050), 250); // Q2: its own duration
    assert.equal(s.snapshot(T0 + 1050 * S).session.clock.derived, true);
  });

  test("no race assumptions: no lap counter, no 'finished' at the first chequered flag", () => {
    const snap = qstore().snapshot(T0 + 750 * S);
    assert.equal(snap.session.lap.current, null);
    assert.equal(snap.session.lap.total, null);
    assert.ok(snap.tower.every((r) => r.status !== "finished"), JSON.stringify(snap.tower.map((r) => r.status)));
  });

  test("a lap begun before the flag counts; a lap begun after it does not", () => {
    const at = qstore().snapshot(T0 + 740 * S); // after car 2's last lap ends, before the deletion
    assert.equal(row(at, 2).classification.best_s.Q1, 79.5);
    assert.equal(row(at, 3).classification.best_s.Q1, 79.9); // its 78.0 began after the flag
  });

  test("a red-flagged lap is labelled interrupted and never counts", () => {
    const snap = qstore().snapshot(T0 + 400 * S);
    const L = snap.tower.find((r) => r.driver === 1);
    assert.equal(L.last_lap.lap, 3);
    assert.equal(L.last_lap.interrupted, true);
    assert.equal(L.best_lap.time_s, 80.0);
  });

  test("eliminations follow the segment's times, and a later deletion changes them", () => {
    const before = qstore().snapshot(T0 + 740 * S);
    assert.equal(row(before, 1).classification.eliminated_in, "Q1"); // 80.0 is third
    assert.equal(row(before, 1).status, "eliminated");
    assert.equal(row(before, 1).classification.provisional, true);
    const after = qstore().snapshot(T0 + 770 * S); // car 2's 79.5 deleted at +760 s
    assert.equal(row(after, 2).classification.eliminated_in, "Q1");
    assert.equal(row(after, 1).classification.eliminated_in, null);
    assert.equal(row(after, 2).classification.best_s.Q1, 81.0);
    assert.equal(row(after, 2).classification.position, 3);
  });

  test("between segments, cars going through are waiting, ranked on the segment just run", () => {
    const snap = qstore().snapshot(T0 + 900 * S);
    assert.equal(row(snap, 1).status, "waiting");
    assert.deepEqual([1, 2, 3].map((d) => row(snap, d).classification.position), [2, 3, 1]);
  });

  test("final classification: the last segment first, then each earlier segment's eliminations", () => {
    const snap = qstore().snapshot(T0 + 2000 * S);
    assert.deepEqual([1, 2, 3].map((d) => row(snap, d).classification.position), [1, 3, 2]);
    assert.deepEqual(row(snap, 1).classification.best_s, { Q1: 80.0, Q2: 78.0 });
    assert.equal(row(snap, 3).classification.gap_to_first_s, 0.5);
    assert.equal(row(snap, 1).position_source, "derived_best_lap"); // no provider order in this fixture
  });

  test("once the official result is published it decides positions, and nothing is provisional", () => {
    const E = quali().concat([1, 3, 2].map((d, i) => ev("result", T0 + 1400 * S, d, { position: i + 1, status: "classified", laps: 5, gap: null, time_s: null, segments_s: null })));
    const s = qstore(E);
    assert.equal(row(s.snapshot(T0 + 1399 * S), 1).position_source, "derived_best_lap");
    const snap = s.snapshot(T0 + 1400 * S);
    assert.equal(row(snap, 3).position_source, "result");
    assert.equal(row(snap, 2).classification.provisional, false);
  });

  test("a segment declared finished during a red flag ends there; its unused time is not run down", () => {
    const E = [status(T0, "started", "Q1"), status(T0 + 557 * S, "suspended", "Q1"), status(T0 + 706 * S, "finished", "Q1")];
    const s = qstore(E);
    assert.equal(s.snapshot(T0 + 600 * S).session.clock.remaining_s, 43);
    const snap = s.snapshot(T0 + 710 * S);
    assert.equal(snap.session.segments[0].state, "finished");
    assert.equal(snap.session.clock.remaining_s, null);
    assert.equal(snap.session.suspended, false);
  });
});

describe("practice", () => {
  const FP = { jpsf: "1.1", session: { type: "FP1", format: "timed", laps_scheduled: null, segments: [{ name: "FP1", duration_s: 3600, clock_stops_when_suspended: false, advance: null }], segments_source: "test fixture" } };
  test("the practice clock keeps running under a red flag", () => {
    const s = new SessionStore(manifest(FP));
    s.ingest([status(T0, "started"), status(T0 + 100 * S, "suspended"), status(T0 + 200 * S, "started")]);
    assert.equal(s.snapshot(T0 + 150 * S).session.clock.remaining_s, 3450);
    assert.equal(s.snapshot(T0 + 300 * S).session.clock.remaining_s, 3300);
  });
  test("a session still running past its known length shows an overrun, not a clock stuck at zero", () => {
    const s = new SessionStore(manifest(FP));
    s.ingest([status(T0, "started"), status(T0 + 4740 * S, "finished")]); // extended to 79 minutes
    assert.equal(s.snapshot(T0 + 3600 * S).session.clock.remaining_s, 0);
    const c = s.snapshot(T0 + 4000 * S).session.clock;
    assert.equal(c.remaining_s, null);
    assert.equal(c.overrun_s, 400);
  });
  test("classification by best lap, labelled derived; a provider order wins when present", () => {
    const s = new SessionStore(manifest(FP));
    s.ingest([status(T0, "started"), lap(1, 1, T0 + 10 * S, 92, null), lap(2, 1, T0 + 12 * S, 91, null), lap(3, 1, T0 + 14 * S, 93, null)]);
    const snap = s.snapshot(T0 + 200 * S);
    assert.deepEqual(snap.tower.map((r) => r.driver), [2, 1, 3]);
    assert.ok(snap.tower.every((r) => r.position_source === "derived_best_lap" && r.classification.derived));
    s.ingest([ev("order", T0 + 150 * S, 3, { position: 1 })]);
    assert.equal(row(s.snapshot(T0 + 200 * S), 3).position_source, "order");
  });
  test("without segment facts the clock falls back to the scheduled end, and says so", () => {
    const s = new SessionStore(manifest({ session: { type: "FP1", format: "timed", laps_scheduled: null } }));
    s.ingest([status(T0, "started")]);
    const c = s.snapshot(T0 + 600 * S).session.clock;
    assert.equal(c.remaining_basis, "scheduled_end");
    assert.equal(c.remaining_s, 6600);
  });
});

describe("red flag in a race", () => {
  // started; red at +120 s (car 1 on lap 2, car 3 never started); resumed +1400 s
  const race = () => [
    status(T0, "started"), status(T0 + 120 * S, "suspended"), status(T0 + 1400 * S, "started"),
    ev("track_status", T0 + 120 * S, null, { status: "red" }), ev("track_status", T0 + 1400 * S, null, { status: "green" }),
    lap(1, 1, T0, 90, null), lap(1, 2, T0 + 90 * S, 1500, null), lap(1, 3, T0 + 1590 * S, 89, null),
    lap(2, 1, T0, 91, null), lap(2, 2, T0 + 91 * S, 1501, null), lap(2, 3, T0 + 1592 * S, 88, null),
    ev("gap", T0 + 118 * S, 2, { to_leader: { s: 1.1, laps: 0 }, interval: { s: 1.1, laps: 0 } }),
  ];
  const rstore = () => { const s = new SessionStore(manifest()); s.ingest(race()); return s; };

  test("running cars are suspended for the whole stoppage; a car that never started is not", () => {
    const s = rstore();
    for (const t of [130, 600, 1300]) {
      const snap = s.snapshot(T0 + t * S);
      assert.equal(snap.session.status, "suspended");
      assert.equal(row(snap, 1).status, "suspended", `at +${t} s`); // never decays to no_timing
      assert.notEqual(row(snap, 3).status, "suspended");
    }
    assert.equal(row(s.snapshot(T0 + 1500 * S), 1).status, "running");
  });

  test("the suspended lap is labelled interrupted and excluded from bests; the lap count carries on", () => {
    const snap = rstore().snapshot(T0 + 1700 * S);
    const r = row(snap, 1);
    assert.equal(r.lap.completed, 3);
    assert.equal(r.best_lap.time_s, 89);
    assert.equal(snap.bests.lap_s, 88);
    const mid = rstore().snapshot(T0 + 1595 * S);
    assert.equal(row(mid, 1).last_lap.lap, 2);
    assert.equal(row(mid, 1).last_lap.interrupted, true);
  });

  test("gaps from before the red flag are flagged stale; a stoppage is not reported as a data gap", () => {
    const snap = rstore().snapshot(T0 + 600 * S);
    assert.equal(row(snap, 2).gap_stale, true);
    assert.equal(snap.freshness.timing.gap, false);
    assert.equal(snap.session.clock.suspended_s, 480);
  });
});

describe("classification order without positions", () => {
  test("retirements by laps, then non-starters, then disqualifications", () => {
    const s = new SessionStore(manifest({ drivers: [1, 2, 3, 4, 5].map((n) => ({ number: n, code: "C" + n })) }));
    s.ingest([
      ev("result", T0, 5, { position: 1, status: "classified", laps: 50, gap: null, time_s: 5000, points: 25 }),
      ev("result", T0, 1, { position: null, status: "dsq", laps: 50, gap: null, time_s: null, points: 0 }),
      ev("result", T0, 2, { position: null, status: "dns", laps: 0, gap: null, time_s: null, points: 0 }),
      ev("result", T0, 3, { position: null, status: "dnf", laps: 12, gap: null, time_s: null, points: 0 }),
      ev("result", T0, 4, { position: null, status: "dnf", laps: 30, gap: null, time_s: null, points: 0 }),
    ]);
    assert.deepEqual(s.snapshot(T0 + S).tower.map((r) => r.driver), [5, 4, 3, 2, 1]);
  });
});
