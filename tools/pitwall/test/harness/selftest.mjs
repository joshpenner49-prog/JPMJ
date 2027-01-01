#!/usr/bin/env node
// JP Pit Wall snapshot harness: self-test with planted defects ("mutants").
//
// Each mutant is one small, deliberate regression applied to a COPY of the working tree's engine
// (src/ and app/view/) under data/harness/mutants/<id>/; src/ itself is never touched. The harness
// then runs against the copy. A mutant is "detected" if the run reports at least one unexplained
// difference. Every mutant must be detected; the report records which comparison and which section
// caught it, and at how many moments. Each mutant is also run against the invented session
// (synthetic.mjs), which contains rare situations on purpose; both results are recorded separately. The mutation text must occur exactly once in its file, so a
// refactor that moves the code makes the self-test fail loudly instead of silently testing nothing.
//
//   node test/harness/selftest.mjs            all mutants, quick mode
//   node test/harness/selftest.mjs --only M3  one mutant
//   node test/harness/selftest.mjs --jobs 3   mutants run in parallel (default 3)
//   node test/harness/selftest.mjs --synthetic-only   the invented session only (no private data needed)
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PITWALL, REPO, ensureBaseline, verifyBaseline } from "./baseline.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MUT = path.join(PITWALL, "data", "harness", "mutants");

// what / why: the defect and why it is a genuine regression a user would be misled by.
// sessions: where the affected behaviour occurs (the harness must catch it there).
export const MUTANTS = [
  { id: "M1", file: "src/store.mjs", find: "const timeKnown = end !== null && end <= T;", replace: "const timeKnown = end !== null && end <= T + 1;",
    what: "A lap time is revealed 1 ms before the lap ends.", why: "Breaks causality: the tower shows a time nobody could know yet. The smallest possible leak from the future.", sessions: ["11317"] },
  { id: "M2", file: "src/store.mjs", find: "revealed = cum <= T; }", replace: "revealed = cum - 1 <= T; }",
    what: "A sector time is revealed 1 ms before the sector is completed.", why: "The same causality breach for sectors (and the purple/green marks that depend on them).", sessions: ["11317"] },
  { id: "M3", file: "src/store.mjs", find: "gap_stale: gapE ? T - gapE.t > FRESHNESS.timing.stale : null,", replace: "gap_stale: gapE ? T - gapE.t > FRESHNESS.timing.stale + 1000 : null,",
    what: "A gap is flagged as stale 1 s later than the 30 s rule.", why: "For that second an out-of-date gap is presented as current, against JPSF's freshness rules.", sessions: ["11326"] },
  { id: "M4", file: "src/store.mjs", find: 'const state = age <= POSITION_AGE.fresh ? (inPit ? "pit" : "fresh")', replace: 'const state = age < POSITION_AGE.fresh ? (inPit ? "pit" : "fresh")',
    what: "A car's position turns 'delayed' at exactly 1.5 s instead of after it (an off-by-one at the limit).", why: "The map labels a car's position differently from the specified rule at the boundary.", sessions: ["11342"] },
  { id: "M5", file: "src/store.mjs", find: 'race_control: this._upTo("race_control", null, T).map(', replace: 'race_control: this._upTo("race_control", null, T).filter((e, i) => i !== 5).map(',
    what: "One race-control message (the sixth of the session) disappears.", why: "An official message is silently lost from the feed, and every filter count after it is wrong.", sessions: ["11317"] },
  { id: "M6", file: "src/store.mjs", find: "|| lapsOf(b) - lapsOf(a) || a.driver - b.driver);", replace: "|| lapsOf(b) - lapsOf(a) || b.driver - a.driver);",
    what: "The tower's last tie-break (car number) is reversed.", why: "Changes the order of cars that have no position yet (e.g. before the first timing), so the tower reads differently.", sessions: ["11317"] },
  { id: "M7", file: "src/store.mjs", find: "      for (let i = 0; i < lo - 1; i++) this.byId.delete(L[i].id);\n      ser.list = L.slice(lo - 1);", replace: "      for (let i = 0; i < lo; i++) this.byId.delete(L[i].id);\n      ser.list = L.slice(lo);",
    what: "Compaction also removes the latest value before the cut (off by one).", why: "During playback, after memory is compacted, latest-only facts (track status, weather, order) lose their current value: playback differs from seeking. Only the chunked path can see this.", sessions: ["11326"] },
  { id: "M8", file: "src/store.mjs", find: "session_best: g.bestsComplete && !last.deleted && last.time_s !== null && last.time_s === g.sbLap,", replace: "session_best: g.bestsComplete && last.time_s !== null && last.time_s === g.sbLap,",
    what: "A deleted lap can still be marked as the session's best lap.", why: "A lap the stewards deleted would be shown purple.", sessions: ["11317", "11295"] },
  { id: "M8b", file: "src/store.mjs", find: "        if (lap.deleted || lap.interrupted) continue;\n        if (lap.time_s !== null && (sbLap === null || lap.time_s < sbLap)) sbLap = lap.time_s;", replace: "        if (lap.interrupted) continue;\n        if (lap.time_s !== null && (sbLap === null || lap.time_s < sbLap)) sbLap = lap.time_s;",
    what: "A deleted lap still sets the session-best lap time.", why: "The purple benchmark (and the gap to it) comes from a lap the stewards deleted; every other car's purple mark is then wrong. Only one held session contains a deleted lap faster than every valid lap at the time (Hungary 2026, race).", sessions: ["11342"] },
  { id: "M9", file: "app/view/tower-cells.mjs", find: "  return `+${g.s.toFixed(3)}`;", replace: "  return `+${g.s.toFixed(2)}`;",
    what: "Gaps are shown to hundredths instead of thousandths.", why: "Displayed precision silently changes in the tower and driver panel; the engine is unchanged, only a view model.", sessions: ["11326"] },
  { id: "M10", file: "app/view/rc-model.mjs", find: '["stewards", "Stewards", (m) => m.category === "penalty" || m.category === "investigation"],', replace: '["stewards", "Stewards", (m) => m.category === "penalty"],',
    what: "The Stewards filter drops investigations.", why: "A filter hides official messages it should show.", sessions: ["11326"] },
  { id: "M11", file: "src/store.mjs", find: "gap_stale: gapE ? T - gapE.t > FRESHNESS.timing.stale : null,", replace: "gap_stale: gapE ? T - gapE.t > FRESHNESS.timing.stale : NaN,",
    what: "'Not known' (null) becomes NaN for a car with no gap.", why: "JSON would print NaN as null and hide this; code testing === null then treats the value as known. Tests the comparison's strictness.", sessions: ["11317"] },
  { id: "M12", file: "src/replay.mjs", find: "      store.ingest(kf.events);", replace: '      store.ingest(kf.events.filter((e) => e.kind !== "weather"));',
    what: "A keyframe rebuild drops the weather it carries.", why: "After a jump, weather is blank until the next reading: the keyframe is no longer exact. Only the chunked path sees this.", sessions: ["11326"] },
  { id: "M13", file: "app/view/states.mjs", find: "const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = Math.floor(s % 60);", replace: "const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = Math.round(s % 60);",
    what: "Clock seconds are rounded instead of truncated.", why: "The session clock shows a second early for half of every second.", sessions: ["11317"] },
  { id: "M14", file: "src/store.mjs", find: "if (p.data.exit_t <= T) done.push(", replace: "if (p.data.exit_t < T) done.push(",
    what: "A pit stop completes 1 ms late (at exactly its exit time the car is still in the lane).", why: "Off-by-one at a fact's own time: the stop list and pit state disagree with the rule that a fact is known from its time.", sessions: ["11326"] },
];

function makeMutant(m) {
  const root = path.join(MUT, m.id);
  fs.rmSync(root, { recursive: true, force: true });
  for (const d of ["src", "app/view"]) fs.cpSync(path.join(PITWALL, d), path.join(root, "tools", "pitwall", d), { recursive: true });
  const f = path.join(root, "tools", "pitwall", m.file);
  const text = fs.readFileSync(f, "utf8");
  const n = text.split(m.find).length - 1;
  if (n !== 1) throw new Error(`${m.id}: mutation text occurs ${n} times in ${m.file} (must be exactly once)`);
  fs.writeFileSync(f, text.replace(m.find, m.replace));
  return root;
}

// Runs only when executed directly: importing this module (for MUTANTS) must never start a self-test.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

async function main() {
  const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1].split(",") : null;
  const before = ensureBaseline();
  const srcBefore = execFileSync("git", ["-C", REPO, "status", "--porcelain", "--", "tools/pitwall/src"], { encoding: "utf8" });
  const jobs = process.argv.includes("--jobs") ? Number(process.argv[process.argv.indexOf("--jobs") + 1]) : 3;
  const syntheticOnly = process.argv.includes("--synthetic-only");
  const rows = [];
  function runSyn(root) {
    try { execFileSync(process.execPath, [path.join(HERE, "synthetic.mjs"), "--candidate", root], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }); return { detected: false, groups: [] }; }
    catch (e) { const j = JSON.parse(e.stdout); return { detected: j.differences.length > 0, groups: j.differences.map((d) => ({ comparison: d.comparison, section: d.section, moments: d.count })) }; }
  }
  const runOne = (m) => new Promise((resolve) => {
    let root;
    try { root = makeMutant(m); }
    catch (e) { rows.push({ id: m.id, file: m.file, what: m.what, why: m.why, detected: false, invalid: String(e.message) }); console.log(`${m.id} INVALID  ${e.message}`); return resolve(); }
    const out = path.join(MUT, `${m.id}.report.json`);
    if (syntheticOnly) {
      const syn = runSyn(root);
      rows.push({ id: m.id, file: m.file, what: m.what, why: m.why, detected: syn.detected, real_detected: null, synthetic_detected: syn.detected, synthetic: syn.groups });
      console.log(`${m.id} ${syn.detected ? "DETECTED" : "MISSED  "} [invented session only] ${m.what}`);
      for (const g of syn.groups.slice(0, 4)) console.log(`     ${g.comparison} / ${g.section}: ${g.moments} moments`);
      fs.rmSync(root, { recursive: true, force: true });
      return resolve();
    }
    fs.rmSync(out, { force: true });
    const child = spawn(process.execPath, [path.join(HERE, "run.mjs"), "--quick", "--candidate", root, "--sessions", m.sessions.join(","), "--jobs", "1", "--out", out, "--label", m.id], { stdio: ["ignore", "ignore", "inherit"] });
    child.on("exit", (code) => {
      const syn = runSyn(root);
      const rep = JSON.parse(fs.readFileSync(out, "utf8"));
      const caught = rep.unexplained.map((u) => ({ comparison: u.comparison, section: u.section, moments: u.count, example: u.examples[0] ? { iso: u.examples[0].iso, path: u.examples[0].paths[0] && u.examples[0].paths[0].path } : null }));
      const realDetected = rep.unexplained.length > 0 && code === 1;
      const detected = realDetected || syn.detected;
      const row = { id: m.id, file: m.file, what: m.what, why: m.why, sessions: m.sessions, detected, real_detected: realDetected, synthetic_detected: syn.detected, synthetic: syn.groups, exit: code, caught, moments_compared: rep.sessions.reduce((n, r) => n + (r.moments ? r.moments.total + r.jumps : 0), 0), failed_to_run: rep.failed_to_run.map((f) => f.error.split("\n")[0]) };
      rows.push(row);
      console.log(`${m.id} ${detected ? "DETECTED" : "MISSED  "} [held sessions: ${realDetected ? "yes" : "no"}; invented session: ${syn.detected ? "yes" : "no"}] ${m.what}`);
      for (const c of caught.slice(0, 4)) console.log(`     ${c.comparison} / ${c.section}: ${c.moments} moments${c.example ? ", e.g. " + c.example.iso + " " + c.example.path : ""}`);
      if (row.failed_to_run.length) console.log(`     failed to run: ${row.failed_to_run.join("; ")}`);
      fs.rmSync(root, { recursive: true, force: true });
      resolve();
    });
  });
  const queue = MUTANTS.filter((x) => !only || only.includes(x.id));
  await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, async () => { while (queue.length) await runOne(queue.shift()); }));
  rows.sort((a, b) => parseFloat(a.id.slice(1)) - parseFloat(b.id.slice(1)) || a.id.localeCompare(b.id));
  const after = verifyBaseline();
  const srcAfter = execFileSync("git", ["-C", REPO, "status", "--porcelain", "--", "tools/pitwall/src"], { encoding: "utf8" });
  const summary = { baseline_before: before.ok, baseline_after: after.ok, src_untouched: srcBefore === srcAfter && srcAfter === "", mutants: rows.length, detected: rows.filter((r) => r.detected).length,
    detected_on_held_sessions: syntheticOnly ? null : rows.filter((r) => r.real_detected).length, detected_on_invented_session: rows.filter((r) => r.synthetic_detected).length, rows };
  fs.writeFileSync(path.join(MUT, `selftest${syntheticOnly ? "-synthetic" : ""}${only ? "-" + only.join("-") : ""}.json`), JSON.stringify(summary, null, 1));
  console.log(`${summary.detected}/${summary.mutants} detected (held sessions ${syntheticOnly ? "not run" : summary.detected_on_held_sessions}, invented session ${summary.detected_on_invented_session}); baseline ${after.ok ? "unchanged" : "ALTERED"}; src/ ${summary.src_untouched ? "untouched" : "CHANGED"}`);
  process.exitCode = summary.detected === summary.mutants && after.ok && summary.src_untouched ? 0 : 1;
}
