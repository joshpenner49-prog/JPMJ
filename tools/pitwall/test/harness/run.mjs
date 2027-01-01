#!/usr/bin/env node
// JP Pit Wall snapshot comparison harness. See HARNESS.md.
//
//   node test/harness/run.mjs                 full run, all held sessions, 3 parallel jobs
//   node test/harness/run.mjs --quick         subsampled moments (minutes, for iteration)
//   node test/harness/run.mjs --sessions 11326,9636 --jobs 2
//   node test/harness/run.mjs --candidate <dir>   compare another engine tree (a directory holding
//                                                 tools/pitwall/{src,app/view}); used by the self-test
//
// Exit code 0 only if: the baseline verifies before and after, every comparison at every moment is
// equal or covered by an approved entry in data/harness/allow.json, and no session failed to run.
// Reports go to data/harness/reports/ (git-ignored: they quote real session values).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fork } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ensureBaseline, verifyBaseline, BASELINE_DIR, BASELINE_COMMIT, engineAt, CANDIDATE_ROOT, PITWALL } from "./baseline.mjs";
import { moments, rng } from "./moments.mjs";
import { canon, diffPaths } from "./canon.mjs";

const SELF = fileURLToPath(import.meta.url);
const JPSF_DIR = path.join(PITWALL, "data", "jpsf");
const PACK_DIR = path.join(PITWALL, "data", "pack");
const REPORTS = path.join(PITWALL, "data", "harness", "reports");
const ALLOW = path.join(PITWALL, "data", "harness", "allow.json");
export const FULL = { gridMs: 1000, randomN: 2000, posSampleN: 5000, boundaryEvery: 1, jumps: 1500 };
export const QUICK = { gridMs: 10000, randomN: 200, posSampleN: 300, boundaryEvery: 12, jumps: 150 };
const EXAMPLES = 12; // examples kept per (comparison, section)

function args(argv) {
  const a = { quick: false, jobs: 3, sessions: null, candidate: CANDIDATE_ROOT, out: null, child: null, label: "" };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--quick") a.quick = true;
    else if (k === "--jobs") a.jobs = Number(argv[++i]);
    else if (k === "--sessions") a.sessions = argv[++i].split(",");
    else if (k === "--candidate") a.candidate = path.resolve(argv[++i]);
    else if (k === "--out") a.out = path.resolve(argv[++i]);
    else if (k === "--label") a.label = argv[++i];
    else if (k === "--child") a.child = argv[++i];
    else throw new Error(`unknown argument ${k}`);
  }
  return a;
}

export function heldSessions() {
  return fs.readdirSync(JPSF_DIR).filter((id) => fs.existsSync(path.join(PACK_DIR, id, "index.json"))).sort();
}

function readEvents(id) {
  const out = [];
  for (const f of ["events.jsonl", "derived.jsonl"]) {
    const p = path.join(JPSF_DIR, id, f);
    if (fs.existsSync(p)) for (const l of fs.readFileSync(p, "utf8").split("\n")) if (l) out.push(JSON.parse(l));
  }
  return out;
}

async function loadEngine(paths) {
  const imp = (p) => import(pathToFileURL(p).href);
  const [store, replay, jpsf, tc, dm, rc, sm] = await Promise.all([paths.store, paths.replay, paths.jpsf, paths.towerCells, paths.driverModel, paths.rcModel, paths.sessionModel].map(imp));
  return { SessionStore: store.SessionStore, ReplaySource: replay.ReplaySource, jpsf, towerCells: tc.towerCells, gapHeads: tc.gapHeads, driverModel: dm.driverModel, rcModel: rc.rcModel, sessionModel: sm.sessionModel };
}

/**
 * Everything the command centre shows at T, split into named sections, each canonicalised.
 * The sections are the snapshot's top-level fields plus the view models the panels are drawn from.
 */
function outputs(E, snap, status, T, man, rcFilters, sel, panelStatus = status) {
  const sec = {};
  if (!snap) { sec["snapshot"] = canon(null); sec["status"] = canon(status); return sec; }
  for (const k of Object.keys(snap).sort()) sec[`snap.${k}`] = canon(snap[k]);
  const session = { ...snap.session, format: snap.session.format };
  sec["view.gap_heads"] = canon(E.gapHeads(session));
  sec["view.tower_cells"] = canon(snap.tower.map((r) => E.towerCells(r, session)));
  sec["view.driver_panel"] = canon(snap.tower.map((r) => E.driverModel(r, snap, T, man.streams)));
  const rc = {};
  for (const f of rcFilters) rc[f] = E.rcModel(snap.race_control, man.drivers, f, f === "car" ? sel : null);
  rc["all_selected"] = E.rcModel(snap.race_control, man.drivers, "all", sel);
  sec["view.race_control"] = canon(rc);
  sec["view.session_panel"] = canon(E.sessionModel(snap, man, T, panelStatus));
  if (status) sec["status"] = canon(status);
  return sec;
}

class Tally {
  constructor() { this.cmp = {}; }
  add(comparison, section, T, a, b, detail) {
    const c = (this.cmp[comparison] ||= { moments: 0, differing_moments: 0, sections: {} });
    const s = (c.sections[section] ||= { count: 0, first: null, last: null, examples: [] });
    s.count++;
    s.first = s.first === null ? T : Math.min(s.first, T);
    s.last = s.last === null ? T : Math.max(s.last, T);
    if (s.examples.length < EXAMPLES) s.examples.push({ T, iso: new Date(T).toISOString(), paths: detail() });
  }
}

/** Compare two section maps; every section present in either is compared. Returns true if equal. */
function compareSections(tally, comparison, T, A, B, parse) {
  const c = (tally.cmp[comparison] ||= { moments: 0, differing_moments: 0, sections: {} });
  c.moments++;
  let same = true;
  for (const k of [...new Set([...Object.keys(A), ...Object.keys(B)])].sort()) {
    if (A[k] === B[k]) continue;
    same = false;
    tally.add(comparison, k, T, A[k], B[k], () => parse ? parse(k) : []);
  }
  if (!same) c.differing_moments++;
  return same;
}

export const engines = (candidateRoot) => Promise.all([loadEngine(engineAt(BASELINE_DIR)), loadEngine(engineAt(candidateRoot))]);

async function runSession(id, cfg, candidateRoot) {
  const [B, C] = await engines(candidateRoot);
  const manText = fs.readFileSync(path.join(JPSF_DIR, id, "manifest.json"), "utf8");
  const index = JSON.parse(fs.readFileSync(path.join(PACK_DIR, id, "index.json"), "utf8"));
  const loader = (rel) => Promise.resolve(JSON.parse(fs.readFileSync(path.join(PACK_DIR, id, rel), "utf8")));
  // each engine gets its own parsed copy of everything, so neither can see the other's mutations
  return compareEngines(B, C, { id, manText, evB: readEvents(id), evC: readEvents(id), index, loader, cfg });
}

/**
 * The comparison itself, for one session: whole-session stores and package replay sources of both
 * engines, at every moment of moments(). `loader(rel)` must return a fresh parsed object per call.
 */
export async function compareEngines(B, C, { id, manText, evB, evC, index, loader, cfg }) {
  const t0 = Date.now();
  const manB = JSON.parse(manText), manC = JSON.parse(manText);
  const wholeB = new B.SessionStore(manB); wholeB.ingest(evB);
  const wholeC = new C.SessionStore(manC); wholeC.ingest(evC);
  const repB = await B.ReplaySource.open(loader), repC = await C.ReplaySource.open(loader);
  const manView = JSON.parse(manText); // the manifest the views receive (main.mjs passes src.manifest)

  // moments from the events and the BASELINE's thresholds only
  const M = moments(evB, { span: index.span, KINDS: B.jpsf.KINDS, FRESHNESS: B.jpsf.FRESHNESS, POSITION_AGE: B.jpsf.POSITION_AGE, ...cfg });
  const { RC_FILTERS } = await import(pathToFileURL(path.join(BASELINE_DIR, "tools/pitwall/app/view/rc-model.mjs")).href);
  const rcFilters = [...RC_FILTERS.map(([k]) => k), "car"];
  const wholeStatus = { t: 0, core: "ready", positions: index.positions.available ? "ready" : "unavailable", errors: [] };

  const tally = new Tally();
  const hash = { baseline: crypto.createHash("sha256"), candidate: crypto.createHash("sha256") };
  const feed = (h, secs) => { for (const k of Object.keys(secs).sort()) h.update(k).update("\0").update(secs[k]).update("\n"); };
  const notReady = [];

  const step = async (T, i, pass) => {
    await Promise.all([repB.seek(T), repC.seek(T)]);
    const rB = repB.snapshot(T), rC = repC.snapshot(T);
    const selRows = (rB.snapshot || rC.snapshot || { tower: [] }).tower;
    const sel = selRows.length ? selRows[i % selRows.length].driver : null;
    const ws = { ...wholeStatus, t: T };
    const sWB = wholeB.snapshot(T), sWC = wholeC.snapshot(T);
    // the whole path has no loading state: its session panel sees a fully loaded status
    const oWB = outputs(B, sWB, null, T, manView, rcFilters, sel, ws);
    const oWC = outputs(C, sWC, null, T, manView, rcFilters, sel, ws);
    const oCB = outputs(B, rB.snapshot, rB.status, T, manView, rcFilters, sel);
    const oCC = outputs(C, rC.snapshot, rC.status, T, manView, rcFilters, sel);
    if (pass === "sweep") { feed(hash.baseline, oWB); feed(hash.candidate, oWC); }
    const parseW = (k) => diffPaths(secObj(B, sWB, null, T, k), secObj(C, sWC, null, T, k));
    compareSections(tally, "whole: baseline vs candidate", T, oWB, oWC, parseW);
    compareSections(tally, `chunked (${pass}): baseline vs candidate`, T, oCB, oCC, (k) => diffPaths(secObj(B, rB.snapshot, rB.status, T, k), secObj(C, rC.snapshot, rC.status, T, k)));
    // the package path must reproduce the whole session (candidate engine on both sides);
    // map.positions is the one field the replay source adds (the load state of positions), so it is
    // compared separately against the status rather than against the whole store
    if (rC.status.core !== "ready" || !["ready", "unavailable"].includes(rC.status.positions)) { notReady.push({ T, status: rC.status }); return; }
    const a = snapSections(sWC), b = snapSections(rC.snapshot, true);
    compareSections(tally, `package (${pass}): candidate chunked vs candidate whole`, T, a, b, (k) => diffPaths(pick(sWC, k), pick(stripPos(rC.snapshot), k)));
    if (rC.snapshot.map.positions !== rC.status.positions) tally.add(`package (${pass}): candidate chunked vs candidate whole`, "snap.map.positions", T, null, null, () => [{ path: "$.map.positions", baseline: rC.status.positions, candidate: rC.snapshot.map.positions }]);
    function secObj(E, snap, status, T, k) { // re-derive one section as an object, for the diff detail only
      if (k === "status") return status;
      if (k === "snapshot") return snap;
      if (k.startsWith("snap.")) return snap ? snap[k.slice(5)] : undefined;
      const session = { ...snap.session, format: snap.session.format };
      if (k === "view.gap_heads") return E.gapHeads(session);
      if (k === "view.tower_cells") return snap.tower.map((r) => E.towerCells(r, session));
      if (k === "view.driver_panel") return snap.tower.map((r) => E.driverModel(r, snap, T, manView.streams));
      if (k === "view.session_panel") return E.sessionModel(snap, manView, T, status || ws);
      if (k === "view.race_control") { const rc = {}; for (const f of rcFilters) rc[f] = E.rcModel(snap.race_control, manView.drivers, f, f === "car" ? sel : null); rc.all_selected = E.rcModel(snap.race_control, manView.drivers, "all", sel); return rc; }
    }
  };
  const stripPos = (s) => { const o = { ...s, map: { ...s.map } }; delete o.map.positions; return o; };
  const pick = (s, k) => s[k.slice(5)];
  const snapSections = (s, strip) => { const o = strip ? stripPos(s) : s; const r = {}; for (const k of Object.keys(o).sort()) r[`snap.${k}`] = canon(o[k]); return r; };

  // pass 1: playback order, every moment, forwards (exercises chunk loading and compaction)
  for (let i = 0; i < M.list.length; i++) await step(M.list[i], i, "sweep");
  // pass 2: seeded jumps in random order, forwards and backwards (exercises keyframe rebuilds)
  const r = rng((Number(id) || id.length * 7919) ^ 0x5eed);
  for (let i = 0; i < cfg.jumps; i++) await step(M.list[Math.floor(r() * M.list.length)], i, "jumps");

  return {
    session: id, season: manB.session.season, type: manB.session.type, circuit: manB.session.circuit_id,
    events: evB.length, moments: M.stats, jumps: cfg.jumps,
    replay_stats: { baseline: repB.stats, candidate: repC.stats },
    not_ready: notReady.slice(0, 20), not_ready_count: notReady.length,
    output_digest: { baseline: hash.baseline.digest("hex"), candidate: hash.candidate.digest("hex") },
    comparisons: tally.cmp, seconds: (Date.now() - t0) / 1000,
  };
}

/** Approved differences. An entry covers a difference if session, comparison, section and time all match. */
export function loadAllow(file = ALLOW) {
  if (!fs.existsSync(file)) return [];
  const list = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(list)) throw new Error("allow.json must be an array");
  for (const [i, e] of list.entries()) {
    for (const k of ["session", "comparison", "section", "from", "to", "reason", "approved_by", "approved_on"]) if (!(k in e)) throw new Error(`allow.json entry ${i}: missing ${k}`);
  }
  return list;
}
const tms = (v) => typeof v === "number" ? v : Date.parse(v);
export function applyAllow(results, allow) {
  const used = new Set();
  const unexplained = [];
  for (const res of results) for (const [cmp, c] of Object.entries(res.comparisons || {})) for (const [sec, s] of Object.entries(c.sections)) {
    const hit = allow.findIndex((e) => (e.session === "*" || e.session === res.session) && cmp.startsWith(e.comparison) && (e.section === "*" || sec === e.section) && s.first >= tms(e.from) && s.last <= tms(e.to));
    if (hit >= 0) { used.add(hit); s.allowed_by = hit; } else unexplained.push({ session: res.session, comparison: cmp, section: sec, count: s.count, first: new Date(s.first).toISOString(), last: new Date(s.last).toISOString(), examples: s.examples.slice(0, 3) });
  }
  return { unexplained, unused: allow.map((e, i) => ({ ...e, index: i })).filter((e) => !used.has(e.index)) };
}

async function main() {
  const a = args(process.argv.slice(2));
  const cfg = a.quick ? QUICK : FULL;
  if (a.child) { // worker: one session, result on stdout as JSON
    try { process.send({ ok: true, result: await runSession(a.child, cfg, a.candidate) }); }
    catch (err) { process.send({ ok: false, session: a.child, error: String(err && err.stack || err) }); }
    return;
  }
  const started = new Date();
  const before = ensureBaseline();
  const sessions = a.sessions || heldSessions();
  if (!sessions.length) throw new Error("no held sessions found");
  console.log(`harness ${a.quick ? "QUICK" : "FULL"}: baseline ${BASELINE_COMMIT.slice(0, 7)} verified (${before.files} files, digest ${before.digest.slice(0, 12)}), candidate ${a.candidate === CANDIDATE_ROOT ? "working tree" : a.candidate}, ${sessions.length} sessions, ${a.jobs} jobs`);
  const queue = [...sessions];
  const results = [];
  const runOne = (id) => new Promise((resolve) => {
    const child = fork(SELF, ["--child", id, "--candidate", a.candidate, ...(a.quick ? ["--quick"] : [])], { execArgv: ["--max-old-space-size=4500"], stdio: ["ignore", "inherit", "inherit", "ipc"] });
    let got = null;
    child.on("message", (m) => { got = m; });
    child.on("exit", (code) => {
      const r = got && got.ok ? got.result : { session: id, error: got ? got.error : `worker exited ${code} without a result` };
      results.push(r);
      const diffs = r.comparisons ? Object.values(r.comparisons).reduce((n, c) => n + c.differing_moments, 0) : "—";
      console.log(`  ${id}: ${r.error ? "FAILED TO RUN " + r.error.split("\n")[0] : `${r.moments.total} moments + ${r.jumps} jumps, ${diffs} differing moments, ${r.seconds.toFixed(0)} s`}`);
      resolve();
    });
  });
  await Promise.all(Array.from({ length: Math.min(a.jobs, queue.length) }, async () => { while (queue.length) await runOne(queue.shift()); }));
  results.sort((x, y) => x.session.localeCompare(y.session));
  const after = verifyBaseline();
  const allow = loadAllow();
  const { unexplained, unused } = applyAllow(results.filter((r) => !r.error), allow);
  const failedToRun = results.filter((r) => r.error);
  const notReady = results.reduce((n, r) => n + (r.not_ready_count || 0), 0);
  const ok = before.ok && after.ok && !failedToRun.length && !unexplained.length && !notReady;
  const report = {
    harness: 1, mode: a.quick ? "quick" : "full", label: a.label, config: cfg, started: started.toISOString(), finished: new Date().toISOString(),
    baseline: { commit: BASELINE_COMMIT, before, after }, candidate: a.candidate === CANDIDATE_ROOT ? "working tree" : a.candidate,
    ok, unexplained, allow_unused: unused, failed_to_run: failedToRun, not_ready_total: notReady, sessions: results,
    // a digest of everything the candidate showed at every sweep moment, per session: equal digests
    // across two runs prove the harness (and the engine) are deterministic
    run_digest: crypto.createHash("sha256").update(results.map((r) => `${r.session}:${r.output_digest ? r.output_digest.candidate : "ERR"}`).join("\n")).digest("hex"),
  };
  fs.mkdirSync(REPORTS, { recursive: true });
  const out = a.out || path.join(REPORTS, `${started.toISOString().replace(/[:.]/g, "-")}-${report.mode}${a.label ? "-" + a.label : ""}.json`);
  fs.writeFileSync(out, JSON.stringify(report, null, 1));
  const totalMoments = results.reduce((n, r) => n + (r.moments ? r.moments.total + r.jumps : 0), 0);
  console.log(`baseline after run: ${after.ok ? "verified unchanged" : "ALTERED: " + after.problems.join("; ")}`);
  console.log(`${totalMoments} moments compared; ${unexplained.length} unexplained difference groups; ${unused.length} unused allow entries; ${failedToRun.length} sessions failed to run; ${notReady} moments not ready after seek`);
  for (const u of unexplained.slice(0, 20)) console.log(`  DIFF ${u.session} ${u.comparison} ${u.section}: ${u.count} moments ${u.first}..${u.last} e.g. ${JSON.stringify(u.examples[0] && u.examples[0].paths[0])}`);
  console.log(`run digest ${report.run_digest}\nreport ${path.relative(PITWALL, out)}\n${ok ? "PASS" : "FAIL"}`);
  process.exitCode = ok ? 0 : 1;
}

if (process.argv[1] === SELF) main().catch((e) => { console.error(e); process.exitCode = 2; });
