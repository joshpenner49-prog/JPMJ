// JP Pit Wall browser checks: shared library (moved unchanged from test/app.check.mjs in Phase 2.0).
// Drives the real page in Chromium and compares what it shows with the snapshot the replay engine
// gives for the same moment, computed independently here in Node from the same package.
// Each module in checks/ imports what it needs from here; run.mjs runs them. See README.md.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { ReplaySource } from "../../src/replay.mjs";
import { carView } from "../../app/view/states.mjs";
import { projection } from "../../app/view/map.mjs";
import { towerCells } from "../../app/view/tower-cells.mjs";
import { driverModel } from "../../app/view/driver-model.mjs";
import { rcModel } from "../../app/view/rc-model.mjs";
import { sessionModel } from "../../app/view/session-model.mjs";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PACKS = path.join(HERE, "..", "..", "data", "pack");
const BASE = process.env.PITWALL_URL || "http://127.0.0.1:8770";

const engines = new Map();
async function engine(id) {
  if (!engines.has(id)) engines.set(id, await ReplaySource.open(async (r) => JSON.parse(fs.readFileSync(path.join(PACKS, id, r)))));
  return engines.get(id);
}
async function truth(id, T) {
  const e = await engine(id);
  await e.seek(T);
  return e.snapshot(T).snapshot;
}
const trackmaps = new Map();
function rotFor(circuit) {
  if (!trackmaps.has(circuit)) trackmaps.set(circuit, projection(JSON.parse(fs.readFileSync(path.join(HERE, "..", "..", "..", "..", "data", "trackmap", circuit + ".json")))));
  return trackmaps.get(circuit);
}

/** Compare what the page drew at its last frame with the engine. Returns mismatches. */
async function compare(page, id) {
  const { T, drawn, mapStatus, tower, lap, time, flag, loadingTower } = await page.evaluate(() => ({
    T: window.__pw.last.T, drawn: window.__pw.drawn(), tower: window.__pw.tower(),
    lap: document.querySelector('[data-bind="lap"]').textContent, time: document.querySelector('[data-bind="time"]').textContent,
    flag: document.querySelector('[data-bind="flag"]').textContent,
    loadingTower: document.querySelector(".pw-tower").classList.contains("is-loading"),
    mapStatus: document.querySelector('[data-bind="map-status"]').hidden ? null : document.querySelector('[data-bind="map-status"]').textContent }));
  const snap = await truth(id, T);
  const rot = rotFor(snap.session.circuit_id);
  const bad = [];
  for (const row of snap.tower) {
    const want = carView(row, T), got = drawn[row.driver];
    if (!got) { bad.push(`${row.code}: not on page`); continue; }
    if (got.draw !== want.draw || got.shown !== want.draw) bad.push(`${row.code}: draw ${got.draw}/${got.shown}, engine ${want.draw}`);
    if (want.draw) {
      if (got.x !== want.x || got.y !== want.y) bad.push(`${row.code}: at ${got.x},${got.y}, engine ${want.x},${want.y}`);
      if (got.kind !== want.kind || got.dataKind !== want.kind) bad.push(`${row.code}: kind ${got.kind}/${got.dataKind}, engine ${want.kind}`);
      if (got.delayed !== want.delayed) bad.push(`${row.code}: delayed ${got.delayed}, engine ${want.delayed}`);
      const [px, py] = rot(want.x, want.y);
      const m = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(got.transform || "");
      if (!m || Math.abs(+m[1] - px) > 0.06 || Math.abs(+m[2] - py) > 0.06) bad.push(`${row.code}: drawn at ${m && m.slice(1)}, should be ${px.toFixed(1)},${py.toFixed(1)}`);
      if (!["fresh", "pit", "delayed"].includes(row.position_xy.state)) bad.push(`${row.code}: drawn with position state ${row.position_xy.state}`);
    }
  }
  // timing tower: same order, every cell as the engine's row would be presented
  const d = (x) => (x === null || x === undefined ? "–" : String(x));
  if (loadingTower) bad.push("tower still loading although the moment is loaded");
  if (tower.map((r) => r.driver).join(",") !== snap.tower.map((r) => r.driver).join(",")) bad.push(`tower order ${tower.map((r) => r.code).join(" ")} vs engine ${snap.tower.map((r) => r.code).join(" ")}`);
  for (const row of snap.tower) {
    const c = towerCells(row, snap.session), got = tower.find((r) => r.driver === row.driver);
    if (!got) { bad.push(`${row.code}: not in tower`); continue; }
    const want = { pos: d(c.pos), st: c.status ? c.status.t : "", a: d(c.a.t), b: d(c.b.t), lap: d(c.lap), last: d(c.last.t), s: c.sectors.map((x) => d(x.t)), ty: c.tyre ? c.tyre.t : "–", age: c.tyre && c.tyre.age !== null ? String(c.tyre.age) : "", pit: c.pits.t ?? "" };
    for (const k of ["pos", "st", "a", "b", "lap", "last", "ty", "age", "pit"]) if (got[k] !== want[k]) bad.push(`${row.code} tower ${k}: "${got[k]}" vs engine "${want[k]}"`);
    if (got.s.join("|") !== want.s.join("|")) bad.push(`${row.code} sectors ${got.s} vs ${want.s}`);
    if ((got.bv === "stale") !== !!c.b.stale) bad.push(`${row.code}: stale mark ${got.bv}, engine ${c.b.stale}`);
  }
  // header and clock: the same moment
  if (time !== new Date(T).toISOString().slice(11, 19) + " UTC") bad.push(`time shown ${time} for ${new Date(T).toISOString()}`);
  const s = snap.session;
  const wantLap = s.format === "timed" ? (s.segment && s.segment.name ? s.segment.name : "–") : s.lap && s.lap.current ? `${s.lap.current}${s.lap.total ? " / " + s.lap.total : ""}` : "–";
  if (lap !== wantLap) bad.push(`header lap "${lap}" vs engine "${wantLap}"`);
  return { T, bad, snap, drawn, mapStatus, tower, flag };
}

/** Compare the side column as on screen with the panel models built here from the engine's snapshot. */
async function compareSide(page, id) {
  const got = await page.evaluate(() => ({ T: window.__pw.last.T, status: window.__pw.last.status, side: window.__pw.side(), selected: window.__pw.selected,
    towerSel: [...document.querySelectorAll(".tw-row.is-sel")].map((r) => Number(r.dataset.driver)) }));
  const { T, side } = got;
  const e = await engine(id);
  const snap = await truth(id, T);
  const bad = [];
  if (side.loading) bad.push("side column still loading although the moment is loaded");
  if (!side.visible) bad.push(`pane ${side.tab} not visible`);
  if (got.selected !== null && got.towerSel.join() !== String(got.selected)) bad.push(`tower selection ${got.towerSel} vs selected ${got.selected}`);
  if (side.tab === "driver") {
    const row = got.selected === null ? null : snap.tower.find((r) => r.driver === got.selected);
    if (!row) { if (side.driver) bad.push("driver panel shown with nothing selected"); return { T, bad, snap, side }; }
    if (!side.driver || side.driver.driver !== row.driver) { bad.push(`driver panel for ${side.driver && side.driver.driver}, selected ${row.driver}`); return { T, bad, snap, side }; }
    const m = driverModel(row, snap, T, e.manifest.streams);
    const want = { number: m.number, name: m.name, code: m.code, team: m.team, pos: m.pos, pos_note: m.pos_note, status: m.status, location: m.location, location_detail: m.location_detail,
      sector_lap: m.sector_lap ? `Lap ${m.sector_lap}` : "Sectors", rc_n: String(m.rc.length) };
    for (const t of m.timing) want["t:" + t.k] = t.t;
    for (const x of m.sectors) want["s:" + x.k] = x.t;
    if (m.pits_note) want.pits_note = m.pits_note;
    for (const [k, v] of Object.entries(want)) if (side.driver.fields[k] !== v) bad.push(`${m.code} panel ${k}: "${side.driver.fields[k]}" vs engine "${v}"`);
    for (const t of m.timing) if ((side.driver.cls["t:" + t.k] || "") !== (t.cls || "")) bad.push(`${m.code} panel ${t.k} mark "${side.driver.cls["t:" + t.k]}" vs "${t.cls}"`);
    const wantStints = m.stints.map((x) => `${x.letter}${x.laps}${x.used}`);
    if (side.driver.stints.join("|") !== wantStints.join("|")) bad.push(`${m.code} stints ${side.driver.stints} vs ${wantStints}`);
    const wantPits = m.pits.map((p) => [p.n, p.lap, p.exit, p.lane, p.stop].join(" "));
    if (side.driver.pits.map((r) => r.join(" ")).join("|") !== wantPits.join("|")) bad.push(`${m.code} pits ${JSON.stringify(side.driver.pits)} vs ${wantPits}`);
    if (side.driver.rc.join() !== m.rc.map((r) => r.id).join()) bad.push(`${m.code} race control ${side.driver.rc.length} vs ${m.rc.length}`);
  } else if (side.tab === "rc") {
    const filter = side.filter || "all";
    const m = rcModel(snap.race_control, e.manifest.drivers, filter, got.selected);
    if (side.rc.length !== m.items.length) bad.push(`race control: ${side.rc.length} messages on screen, engine ${m.items.length} (filter ${filter})`);
    m.items.forEach((it, i) => {
      const g = side.rc[i];
      if (!g) return;
      const w = { id: it.id, t: new Date(it.t).toISOString().slice(11, 19), lap: it.lap, type: it.type, src: it.type_source, msg: it.message, cars: it.cars.map((c) => [c.driver, c.source]) };
      for (const k of Object.keys(w)) if (JSON.stringify(g[k]) !== JSON.stringify(w[k])) bad.push(`race control #${i} ${k}: ${JSON.stringify(g[k])} vs ${JSON.stringify(w[k])}`);
    });
    if (side.rc.some((g) => !snap.race_control.find((x) => x.id === g.id))) bad.push("race control shows a message the engine does not have at T");
  } else if (side.tab === "session") {
    const m = sessionModel(snap, e.manifest, T, got.status);
    const sec = Object.fromEntries(side.session);
    const want = m.streams.map((r) => [r.k, r.v]);
    if (JSON.stringify(sec["Data at this moment"]) !== JSON.stringify(want)) bad.push(`streams ${JSON.stringify(sec["Data at this moment"])} vs ${JSON.stringify(want)}`);
    const sess = m.session.map((r) => [r.k, r.v]);
    if (JSON.stringify(sec["Session"]) !== JSON.stringify(sess)) bad.push(`session ${JSON.stringify(sec["Session"])} vs ${JSON.stringify(sess)}`);
    const counts = `${m.positions.current} current${m.positions.delayed} delayed${m.positions.none} not on the map`;
    if ((side.counts || "").replace(/\s+/g, "") !== counts.replace(/\s+/g, "")) bad.push(`position counts "${side.counts}" vs "${counts}"`);
    const limits = [...m.limits, ...m.standing];
    if (side.limits.join("|") !== limits.join("|")) bad.push("limitations differ");
  }
  return { T, bad, snap, side };
}
async function both(page, id) { const a = await compare(page, id), b = await compareSide(page, id); return { ...a, side: b.side, bad: [...a.bad, ...b.bad] }; }

async function open(browser, id, q = "", vp = { width: 1600, height: 900 }) {
  const page = await browser.newPage({ viewport: vp });
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") page.errors.push(m.text()); });
  await page.goto(`${BASE}/?session=${id}${q}`);
  await page.waitForFunction(() => window.__pw && window.__pw.ready, null, { timeout: 30000 });
  return page;
}
async function jump(page, T) {
  await page.evaluate((t) => window.__pw.jump(t), T);
  await page.waitForFunction((t) => window.__pw.ready && window.__pw.last && window.__pw.last.T === t, T, { timeout: 30000 });
}
const iso = (s) => Date.parse(s);
/* Replay moments. The checks replay real sessions at chosen moments, many of them real event times
   (a red flag, a safety car, a pit stop), which are OpenF1-derived, so they are kept with the data in
   the private, git-ignored data/reference/moments.json ({ "<name>": "<ISO time>" }). */
const MOMENTS = JSON.parse(fs.readFileSync(path.join(HERE, "..", "..", "data", "reference", "moments.json"), "utf8"));
const moment = (name) => { if (!MOMENTS[name]) throw new Error(`replay moment ${name} not in data/reference/moments.json`); return MOMENTS[name]; };


/* shared by the Phase 1 closure checks (P1 to P4); the runner sets current.browser */
export const current = { browser: null };
// Phones emulate real devices (mobile viewport), where content wider than the screen zooms the whole
// page out instead of scrolling: so "no sideways overflow" is clientWidth === innerWidth as well.
export async function openDev(dev, id, t) {
  const ctx = await current.browser.newContext(typeof dev === "string" ? { ...devices[dev] } : { viewport: dev });
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(String(e)));
  await page.goto(`${BASE}/?session=${id}&t=${t}`);
  await page.waitForFunction(() => window.__pw && window.__pw.ready && window.__pw.last && window.__pw.last.snapshot, null, { timeout: 30000 });
  await page.waitForTimeout(250);
  page.done = () => ctx.close();
  return page;
}
export const sideways = () => { const d = document.documentElement; return d.clientWidth !== innerWidth || d.scrollWidth > d.clientWidth + 1; };

export { fs, path, devices, BASE, PACKS, HERE, carView, projection, towerCells, driverModel, rcModel, sessionModel, ReplaySource, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, MOMENTS };
