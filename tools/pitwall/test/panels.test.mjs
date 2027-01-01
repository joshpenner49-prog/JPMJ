// 1E panel models: the driver panel, race-control feed and session information are pure
// presentation of the snapshot. These tests pin what is shown, what is marked as derived, and what
// the panels say when data is missing.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { driverModel } from "../app/view/driver-model.mjs";
import { rcModel, RC_FILTERS } from "../app/view/rc-model.mjs";
import { sessionModel } from "../app/view/session-model.mjs";
import { towerCells } from "../app/view/tower-cells.mjs";
import { ReplaySource } from "../src/replay.mjs";

const T = 1783264200000;
const SESSION = { format: "laps", type: "RACE", lap: { current: 35, total: 52 }, status: "started", segments: [], clock: { started_t: T - 3600000, elapsed_s: 3600 } };
const row = (o = {}) => ({
  driver: 7, code: "AAA", name: "Alex Example", team: "Example Racing", colour: "#3366CC", position: 2, position_source: "order", status: "running",
  gap_to_leader: { s: 10.5, laps: 0 }, interval: { s: 3.1, laps: 0 }, gap_age_s: 2, gap_stale: false,
  lap: { current: 35, completed: 34 },
  last_lap: { lap: 34, time_s: 90.5, deleted: false, pit_out: false, pit_in: false, interrupted: false, personal_best: false, session_best: false },
  best_lap: { lap: 27, time_s: 90.25, derived: true },
  sectors: [{ time_s: 30.1, state: "complete", lap: 35, personal_best: true, session_best: false }, { time_s: null, state: "pending", lap: 35 }, { time_s: null, state: "pending", lap: 35 }],
  tyre: { stint: 2, compound: "hard", age_laps: 9, laps_on_set: 9, derived: true },
  stints: [{ stint: 1, compound: "medium", lap_start: 1, lap_end: 26, age_at_start: 0 }, { stint: 2, compound: "hard", lap_start: 27, lap_end: null, age_at_start: 0 }],
  pits: { completed: 1, in_pit: false, history: [{ lap: 26, entry_t: T - 600000, exit_t: T - 571000, lane_s: 29.0, stop_s: 2.4 }] },
  position_xy: { x: 1, y: 2, t: T - 200, age_s: 0.2, state: "fresh", location: { zone: "track", state: "on_track", stationary: false, derived: true } },
  result: null, classification: null, ...o,
});
const snap = (rows, extra = {}) => ({ session: SESSION, tower: rows, bests: { complete: true, lap_s: 90.5 }, race_control: [], freshness: {}, weather: null, ...extra });

test("driver panel: timing values are the tower's own text, labelled in full", () => {
  const r = row();
  const m = driverModel(r, snap([r]), T);
  const c = towerCells(r, SESSION);
  const t = Object.fromEntries(m.timing.map((x) => [x.k, x.t]));
  assert.equal(t["Gap to leader"], c.b.t);
  assert.equal(t["Interval"], c.a.t);
  assert.equal(t["Last lap"], c.last.t);
  assert.equal(t["Lap"], "35 of 52");
  assert.equal(t["Best lap"], "1:30.250");
  assert.equal(m.sector_lap, 35);
  assert.deepEqual(m.sectors.map((s) => [s.t, s.cls]), [["30.100", "pb"], ["…", "pending"], ["…", "pending"]]);
});

test("driver panel: a stale gap stays marked stale; an unknown value is a dash", () => {
  const r = row({ gap_stale: true, gap_age_s: 45, best_lap: null, last_lap: null });
  const m = driverModel(r, snap([r]), T);
  const g = m.timing.find((x) => x.k === "Gap to leader");
  assert.equal(g.cls, "stale");
  assert.match(g.title, /not current/);
  assert.equal(m.timing.find((x) => x.k === "Best lap").t, "–");
  assert.equal(m.timing.find((x) => x.k === "Last lap").cls, "none");
});

test("driver panel: tyres and pit stops; missing streams are said, not hidden", () => {
  const r = row();
  const m = driverModel(r, snap([r]), T, { tyres: { available: true } });
  assert.equal(m.tyre.word, "Hard");
  assert.equal(m.tyre.derived, true);
  assert.deepEqual(m.stints.map((s) => [s.laps, s.current]), [["Lap 1–26", false], ["Lap 27 –", true]]);
  assert.deepEqual(m.pits.map((p) => [p.lap, p.lane, p.stop]), [["26", "29.0 s", "2.4 s"]]);
  const none = driverModel(r, snap([r]), T, { tyres: { available: false } });
  assert.match(none.tyre.none, /not available/);
  assert.match(none.pits_note, /not available/);
  const early = driverModel(row({ tyre: null, stints: [], pits: { completed: 0, in_pit: false, history: [] } }), snap([]), T);
  assert.equal(early.tyre.none, "No tyre information yet");
  assert.equal(early.pits_note, "No pit stops yet");
  assert.equal(driverModel(row({ status: "pit", pits: { completed: 1, in_pit: true, history: r.pits.history } }), snap([]), T).pits_note, "In the pit lane now");
});

test("driver panel: race control about the car, newest first, with the source of the link", () => {
  const r = row();
  const rc = [
    { id: "a", t: T - 9000, lap: 30, message: "CAR 7 (AAA) TIME 1:30.000 DELETED", cars: [{ driver: 7, source: "message" }] },
    { id: "b", t: T - 5000, lap: 33, message: "WAVED BLUE FLAG FOR CAR 9 (CCC)", cars: [{ driver: 9, source: "provider" }] },
    { id: "c", t: T - 1000, lap: 35, message: "BLACK AND WHITE FLAG FOR CAR 7 (AAA)", cars: [{ driver: 7, source: "provider" }] },
  ];
  const m = driverModel(r, snap([r], { race_control: rc }), T);
  assert.deepEqual(m.rc.map((x) => [x.id, x.source]), [["c", "provider"], ["a", "message"]]);
});

test("driver panel: official result and qualifying segments", () => {
  const fin = driverModel(row({ status: "finished", result: { position: 2, status: "classified", gap: { s: 0.5, laps: 0 }, laps: 52, points: 18 } }), snap([]), T);
  assert.deepEqual(fin.result, { pos: "P2", status: "Classified", gap: "+0.500", laps: "52", points: "18" });
  const dnf = driverModel(row({ status: "retired", position: null, result: { position: null, status: "dnf", gap: null, laps: 47 } }), snap([]), T);
  assert.equal(dnf.result.status, "Did not finish");
  assert.equal(dnf.pos, "–");
  const Q = { ...SESSION, format: "timed", type: "Q" };
  const q = driverModel(row({ classification: { position: 17, segment: "Q2", best_s: { Q1: 75.5, Q2: 75.75 }, eliminated_in: "Q2", gap_to_first_s: null } }), { ...snap([]), session: Q }, T);
  assert.deepEqual(q.segments, [{ seg: "Q1", t: "1:15.500", out: false }, { seg: "Q2", t: "1:15.750", out: true }]);
  assert.equal(q.timing[0].k, "Q2 best");
  assert.ok(q.timing.some((x) => x.k === "Best lap, all segments"), "qualifying names which best is which");
});

const DRIVERS = [{ number: 7, code: "AAA", colour: "#f00" }, { number: 8, code: "BBB", colour: "#f00" }, { number: 9, code: "CCC", colour: "#00f" }];
const RC = [
  { id: "1", t: 1, lap: 1, category: "flag", flag: "green", scope: "track", message: "GREEN LIGHT - PIT EXIT OPEN", provider_category: "Flag", cars: [] },
  { id: "2", t: 2, lap: 3, category: "flag", flag: "blue", scope: "driver", message: "WAVED BLUE FLAG FOR CAR 9 (CCC)", provider_category: "Flag", cars: [{ driver: 9, source: "provider" }] },
  { id: "3", t: 3, lap: 4, category: "investigation", flag: null, message: "INCIDENT INVOLVING CAR 7 (AAA) NOTED", provider_category: "Other", cars: [{ driver: 7, source: "message" }] },
  { id: "4", t: 4, lap: 5, category: "safety_car", flag: null, message: "SAFETY CAR DEPLOYED", provider_category: "SafetyCar", cars: [] },
  { id: "5", t: 5, lap: 6, category: "track_limits", flag: null, message: "CAR 8 (BBB) TIME 1:30.000 DELETED", provider_category: "Other", cars: [{ driver: 8, source: "message" }] },
  { id: "6", t: 6, lap: 7, category: "flag", flag: "red", scope: "track", message: "RED FLAG", provider_category: "Flag", cars: [] },
  { id: "7", t: 7, lap: 7, category: "other", flag: null, message: "RACE WILL RESUME AT 10:30", provider_category: "Other", cars: [] },
];

test("race control: newest first, message text untouched, flags official, other labels marked derived", () => {
  const m = rcModel(RC, DRIVERS);
  assert.deepEqual(m.items.map((i) => i.id), ["7", "6", "5", "4", "3", "2", "1"]);
  const red = m.items.find((i) => i.id === "6");
  assert.deepEqual([red.type, red.type_source, red.kind, red.message], ["Red flag", "provider", "red", "RED FLAG"]);
  const inv = m.items.find((i) => i.id === "3");
  assert.deepEqual([inv.type, inv.type_source], ["Stewards", "derived"]);
  assert.match(inv.type_title, /Grouped by JP Pit Wall/);
  assert.deepEqual(inv.cars, [{ driver: 7, source: "message", code: "AAA", colour: "#f00" }]);
});

test("race control: filters, counts and the selected car", () => {
  const m = rcModel(RC, DRIVERS, "all", 7);
  assert.deepEqual(m.counts, { all: 7, track: 3, stewards: 1, limits: 1, blue: 1, other: 1, car: 1 });
  for (const [k, , f] of RC_FILTERS) assert.deepEqual(rcModel(RC, DRIVERS, k).items.map((i) => i.id), RC.filter(f).map((x) => x.id).reverse(), k);
  assert.deepEqual(rcModel(RC, DRIVERS, "car", 7).items.map((i) => i.id), ["3"]);
  assert.equal(m.items.find((i) => i.id === "3").about, true);
  assert.deepEqual(rcModel([], DRIVERS), { items: [], counts: { all: 0, track: 0, stewards: 0, limits: 0, blue: 0, other: 0, car: 0 }, total: 0 });
});

const MAN = {
  session: { event: "Formula 1 Test Grand Prix 2026", circuit_name: "Test", country: "Nowhere", type: "RACE", format: "laps", scheduled_start: T - 7200000, scheduled_end: T, laps_scheduled: 52, laps_scheduled_source: "f1db", segments: null },
  provenance: { provider: "openf1", mode: "historical", retrieved: "2026-12-31T00:00:00Z", source_ref: { session_key: 1 }, terms: "OpenF1: personal use." },
  streams: { telemetry: { available: false, note: "Not ingested yet (Phase 3)." }, locations: { available: false, note: "Car locations withheld: the pit-lane geometry failed this session's check." } },
  notes: ["Pit stop_s may only have been filled in after the session."],
};

test("session: unavailable streams, gaps in the recording and withheld locations are all shown", () => {
  const fr = { timing: { label: "HISTORICAL", last_t: T - 95000, age_s: 95, gap: true }, positions: { label: "HISTORICAL", last_t: T - 200, age_s: 0.2, gap: false }, telemetry: { label: "UNAVAILABLE", note: "Not ingested yet (Phase 3)." } };
  const m = sessionModel(snap([row()], { freshness: fr }), MAN, T, { positions: "ready" });
  const s = Object.fromEntries(m.streams.map((r) => [r.k, r]));
  assert.deepEqual([s["Timing"].v, s["Timing"].cls], ["Gap in recording", "warn"]);
  assert.match(s["Timing"].note, /No timing for 1m 35s while the session is running/);
  assert.deepEqual([s["Car telemetry"].v, s["Car telemetry"].note], ["Not available", "Not ingested yet (Phase 3)."]);
  assert.deepEqual([s["Car locations"].v, s["Car locations"].cls], ["Withheld", "warn"]);
  assert.equal(m.limits[0], MAN.streams.locations.note);
  assert.ok(m.limits.includes(MAN.notes[0]));
  assert.ok(m.standing.length >= 4);
});

test("session: positions loading or failed are reported; delayed and missing cars counted", () => {
  const rows = [row(), row({ driver: 8, code: "BBB", position_xy: { x: 1, y: 2, age_s: 4, state: "delayed", location: null } }), row({ driver: 9, code: "CCC", position_xy: { x: null, y: null, age_s: 40, state: "lost" } })];
  const m = sessionModel(snap(rows), MAN, T, { positions: "error" });
  assert.deepEqual([m.positions.current, m.positions.delayed, m.positions.none], [1, 1, 1]);
  assert.match(m.positions.off[0].why, /No current position · last fix 40 s ago/);
  assert.equal(m.streams.find((r) => r.k === "Car positions").v, "Failed to load");
  assert.equal(sessionModel(snap(rows), MAN, T, { positions: "loading" }).streams.find((r) => r.k === "Car positions").v, "Loading");
});

test("session: best-lap marks withheld are listed as a limitation", () => {
  const m = sessionModel(snap([row()], { bests: { complete: false, withheld_because: ["car 7 missing lap 3"] } }), MAN, T);
  assert.match(m.limits.find((x) => /withheld at this moment/.test(x)), /car 7 missing lap 3/);
});

/* real sessions: every panel built from every row at many moments, with nothing missing or invented */
const PACK = path.join(path.dirname(new URL(import.meta.url).pathname), "../data/pack");
for (const id of ["11326", "9636", "11295", "11342"].filter((x) => fs.existsSync(path.join(PACK, x)))) {
  test(`real session ${id}: panels for every car at 12 moments are complete and only use what is known by then`, async () => {
    const src = await ReplaySource.open(async (r) => JSON.parse(fs.readFileSync(path.join(PACK, id, r))));
    const { from, to } = src.span;
    for (let i = 0; i < 12; i++) {
      const t = Math.round(from + ((i + 0.5) / 12) * (to - from));
      await src.seek(t);
      const { snapshot } = src.snapshot(t);
      assert.ok(snapshot.race_control.every((m) => m.t <= t), "race control from after T");
      for (const r of snapshot.tower) {
        const m = driverModel(r, snapshot, t, src.manifest.streams);
        const text = JSON.stringify(m);
        assert.ok(!/undefined|NaN|null"/.test(text.replace(/"(lap|out_lap|points)":null/g, "")), `${id} ${r.code} ${new Date(t).toISOString()}: ${text.slice(0, 300)}`);
        assert.equal(m.pits.length, r.pits.history.length);
        for (const x of r.pits.history) assert.ok(x.exit_t <= t, "pit stop listed before the car left the pit lane");
      }
      for (const m of snapshot.race_control) for (const c of m.cars) {
        if (c.source === "message") { const d = src.manifest.drivers.find((x) => x.number === c.driver); assert.ok(m.message.includes(`${d.number} (${d.code})`)); }
      }
      const sm = sessionModel(snapshot, src.manifest, t, src.status(t));
      assert.ok(!/undefined|NaN/.test(JSON.stringify(sm)));
    }
  });
}
