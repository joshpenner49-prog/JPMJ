#!/usr/bin/env node
// JP Pit Wall snapshot harness: invented sessions.
//
// The held sessions only exercise what happened in them. Some engine rules only matter in rare
// situations (a deleted lap that equals the session best, a message edited after the fact...), so
// this builds small invented sessions that contain those situations on purpose and runs them through
// exactly the same comparison as the real sessions (compareEngines in run.mjs): whole-session stores
// and package replay of the frozen baseline against the candidate, at every boundary moment.
// Invented data only (labelled "simulated"), so this part can run anywhere, including the public
// unit suite (test/harness.synthetic.test.mjs).
//
//   node test/harness/synthetic.mjs [--candidate <dir>]
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ensureBaseline, BASELINE_DIR, CANDIDATE_ROOT } from "./baseline.mjs";
import { engines, compareEngines } from "./run.mjs";

const T0 = Date.UTC(2026, 6, 5, 14, 0, 0), S = 1000;
const DRIVER_KINDS = new Set(["lap", "lap_deleted", "order", "gap", "stint", "pit", "position", "location", "car", "result"]);
let uniq = 0;
const ev = (kind, t, driver, data) => ({ id: kind === "position" ? `position/${driver}/${t}` : `${kind}/${driver ?? ""}/${t}/${uniq++}`, kind, t, rx: null, driver: DRIVER_KINDS.has(kind) || kind === "race_control" ? driver : null, data });

const manifest = {
  jpsf: "1.2",
  session: { id: "sim-harness-race", season: 2026, event: "Harness Grand Prix (invented)", type: "RACE", format: "laps", circuit_id: "gb-1948", circuit_name: "Invented",
    scheduled_start: T0, scheduled_end: T0 + 3600 * S, laps_scheduled: 6, laps_scheduled_source: "invented fixture" },
  drivers: [
    { number: 1, code: "AAA", first_name: "Alpha", last_name: "One", team: "Team A", colour: "#ff0000" },
    { number: 2, code: "BBB", first_name: "Bravo", last_name: "Two", team: "Team B", colour: "#00ff00" },
    { number: 3, code: "CCC", first_name: "Charlie", last_name: "Three", team: "Team C", colour: "#0000ff" },
    { number: 4, code: "DDD", first_name: "Delta", last_name: "Four", team: "Team D", colour: "#ffff00" },
  ],
  frame: { name: "f1-timing", units: "dm", trackmap: "gb-1948" },
  provenance: { provider: "invented", mode: "simulated", terms: "invented test fixture" },
  streams: {},
};

/** One invented race, built to contain the rare situations listed in HARNESS.md. */
export function inventedRace() {
  uniq = 0;
  const E = [];
  E.push(ev("session_status", T0, null, { status: "started" }), ev("track_status", T0, null, { status: "green" }));
  // laps: sector times per car; lap 1 of every car starts at T0 + small offsets
  // car 1's lap 3 (88.4 s) is the fastest valid lap; car 2's lap 2 is ALSO 88.4 s but deleted (a deleted
  // lap equal to the session best); car 3's lap 4 is 86.9 s, the fastest of all, and deleted.
  // (Invented times have at most one decimal and the messages quote no times, so nothing here can
  // coincide with a real timing value: check_public.py.)
  const times = {
    1: [[30, 30, 30], [30, 30, 30], [29.4, 29.5, 29.5], [30, 30, 30], [30, 30, 30], [30, 30, 30]],
    2: [[30.5, 30.5, 30], [29.4, 29.5, 29.5], [30.5, 30.5, 30.5], [30.5, 30.5, 30.5], [30.5, 30.5, 30.5], [30.5, 30.5, 30.5]],
    3: [[31, 31, 31], [31, 31, 31], [31, 31, 31], [28.9, 29, 29], [31, 31, 31], [31, 31, 31]],
    4: [[32, 32, 32], [32, 32, 32], [32, 32, 32], [32, 32, 32], [32, 32, 32], [32, 32, 32]],
  };
  const lapStart = {};
  for (const d of [1, 2, 3, 4]) {
    let t = T0 + (d - 1) * 700;
    lapStart[d] = [];
    times[d].forEach((sec, i) => {
      const time = +(sec[0] + sec[1] + sec[2]).toFixed(3);
      lapStart[d].push(t);
      E.push(ev("lap", t, d, { lap: i + 1, time_s: time, sectors_s: sec, pit_out: d === 2 && i === 3 }));
      t += Math.round(time * 1000) + (d === 2 && i === 2 ? 22000 : 0); // car 2 loses 22 s in the pit lane on lap 3
    });
  }
  E.push(ev("lap_deleted", lapStart[2][1] + 95 * S, 2, { lap: 2, reason: "track limits (invented)" }));
  E.push(ev("lap_deleted", lapStart[3][3] + 91 * S, 3, { lap: 4, reason: "track limits (invented)" }));
  // order: nobody has a position for the first 5 s (the tower's tie-break by car number decides), then by lap
  for (let k = 0; k < 6; k++) {
    const t = T0 + 5 * S + k * 90 * S;
    const ord = k >= 3 ? [1, 3, 2, 4] : [1, 2, 3, 4];
    ord.forEach((d, i) => E.push(ev("order", t, d, { position: i + 1 })));
    ord.forEach((d, i) => E.push(ev("gap", t + 2 * S, d, { to_leader: { s: i * 1.7, laps: 0 }, interval: { s: i ? 1.7 : 0, laps: 0 } })));
  }
  // car 4's gaps stop after the first lap: they go stale (30 s rule) and stay stale
  // tyres and a pit stop for car 2 on lap 3
  for (const d of [1, 2, 3, 4]) E.push(ev("stint", T0, d, { stint: 1, compound: d === 3 ? "soft" : "medium", lap_start: 1, age_at_start: d === 4 ? null : 2 }));
  const pitEntry = lapStart[2][2] + 88 * S, pitExit = pitEntry + 24 * S;
  E.push(ev("pit", pitExit, 2, { lap: 3, entry_t: pitEntry, exit_t: pitExit, lane_s: 24, stop_s: 2.4 }));
  E.push(ev("stint", pitExit, 2, { stint: 2, compound: "hard", lap_start: 4, age_at_start: 0 }));
  // race control: eight messages of different kinds (the sixth is what M5 removes)
  const rc = [["flag", "GREEN LIGHT - PIT EXIT OPEN", null], ["track_limits", "CAR 2 (BBB) LAP 2 TIME DELETED - TRACK LIMITS AT INVENTED TURN 4", 2], ["other", "RISK OF RAIN FOR THE INVENTED RACE IS 15%", null],
    ["investigation", "TURN 3 INCIDENT INVOLVING CARS 1 (AAA) AND 3 (CCC) NOTED", null], ["flag", "YELLOW IN INVENTED SECTOR 2", null], ["flag", "CLEAR IN INVENTED SECTOR 2", null],
    ["penalty", "5 SECOND TIME PENALTY FOR CAR 3 (CCC) - CAUSING A COLLISION", 3], ["track_limits", "CAR 3 (CCC) LAP 4 TIME DELETED - TRACK LIMITS AT INVENTED TURN 4", 4]];
  rc.forEach(([category, message, lap], i) => E.push(ev("race_control", T0 + (20 + i * 50) * S, null, { category, provider_category: null, flag: null, scope: null, sector: null, lap, message })));
  // weather every minute (package keyframes must carry the latest reading)
  for (let t = T0; t < T0 + 600 * S; t += 60 * S) E.push(ev("weather", t, null, { source: "circuit", air_c: 20 + (t - T0) / 600000, track_c: 35, humidity_pct: 50, pressure_hpa: 1010, rain: false, wind_ms: 1, wind_dir_deg: 200 }));
  // positions at ~3.7 Hz; car 3 has an 80 s hole (delayed, then lost, then back); car 4 stops for good at 400 s
  for (const d of [1, 2, 3, 4]) for (let t = T0 + 1000; t < T0 + 560 * S; t += 270) {
    if (d === 3 && t > T0 + 120 * S && t < T0 + 200 * S) continue;
    if (d === 4 && t > T0 + 400 * S) continue;
    E.push(ev("position", t, d, { x: Math.round(1000 * Math.cos(t / 9000 + d)), y: Math.round(800 * Math.sin(t / 9000 + d)), z: 5 }));
  }
  // VSC, chequer, finish, results
  E.push(ev("track_status", T0 + 200 * S, null, { status: "vsc" }), ev("track_status", T0 + 230 * S, null, { status: "vsc_ending" }), ev("track_status", T0 + 236 * S, null, { status: "green" }));
  const chequer = lapStart[1][5] + 90 * S;
  E.push(ev("track_status", chequer, null, { status: "chequered" }), ev("session_status", chequer + 120 * S, null, { status: "finished" }));
  [1, 3, 2, 4].forEach((d, i) => E.push(ev("result", chequer + 180 * S, d, { position: i + 1, status: d === 4 ? "dnf" : "classified", laps: 6, gap: null, time_s: null, points: null })));
  return E;
}

export async function runSynthetic(candidateRoot = CANDIDATE_ROOT, cfg = { gridMs: 500, randomN: 500, posSampleN: 2000, boundaryEvery: 1, jumps: 400 }) {
  ensureBaseline();
  const [B, C] = await engines(candidateRoot);
  const { buildPackage } = await import(pathToFileURL(path.join(BASELINE_DIR, "tools/pitwall/src/pack.mjs")).href);
  const events = inventedRace();
  const pkg = buildPackage(manifest, events, { coreMs: 60000, posMs: 10000 });
  const loader = async (rel) => JSON.parse(JSON.stringify(rel === "index.json" ? pkg.index : pkg.files.get(rel)));
  const clone = () => JSON.parse(JSON.stringify(events));
  const res = await compareEngines(B, C, { id: "sim-harness-race", manText: JSON.stringify(manifest), evB: clone(), evC: clone(), index: pkg.index, loader, cfg });
  // the invented events must all be accepted by the baseline, or the session would test less than it claims
  const s = new B.SessionStore(JSON.parse(JSON.stringify(manifest)));
  const q = s.ingest(clone());
  res.rejected = q.rejected;
  res.rejected_examples = s.quality().examples.slice(0, 5);
  return res;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf("--candidate");
  const r = await runSynthetic(i > 0 ? path.resolve(process.argv[i + 1]) : CANDIDATE_ROOT);
  const groups = Object.entries(r.comparisons).flatMap(([c, v]) => Object.entries(v.sections).map(([k, x]) => ({ comparison: c, section: k, count: x.count, example: x.examples[0] })));
  console.log(JSON.stringify({ session: r.session, moments: r.moments.total + r.jumps, rejected: r.rejected, rejected_examples: r.rejected_examples, not_ready: r.not_ready_count, differences: groups }, null, 1));
  process.exitCode = groups.length || r.rejected || r.not_ready_count ? 1 : 0;
}
