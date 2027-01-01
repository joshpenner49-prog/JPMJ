// JP Pit Wall 1C: browser checks of the command centre against the replay engine.
//   node tools/pitwall/serve.mjs &      (private, 127.0.0.1)
//   node --max-old-space-size=8000 tools/pitwall/test/app.check.mjs [outdir]
// Drives the real page in Chromium and compares every car it draws with the snapshot the replay
// engine gives for the same moment, computed independently here in Node from the same package.
// Needs the git-ignored packages in data/pack/, so it is not part of the node --test suite.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { ReplaySource } from "../src/replay.mjs";
import { carView } from "../app/view/states.mjs";
import { projection } from "../app/view/map.mjs";
import { towerCells } from "../app/view/tower-cells.mjs";
import { driverModel } from "../app/view/driver-model.mjs";
import { rcModel } from "../app/view/rc-model.mjs";
import { sessionModel } from "../app/view/session-model.mjs";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PACKS = path.join(HERE, "..", "data", "pack");
const BASE = process.env.PITWALL_URL || "http://127.0.0.1:8770";
const OUT = process.argv[2] || null;
const results = [];
let failures = 0;
const check = (name, ok, info = "") => { results.push({ name, ok, info }); if (!ok) failures++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${info ? " — " + info : ""}`); };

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
  if (!trackmaps.has(circuit)) trackmaps.set(circuit, projection(JSON.parse(fs.readFileSync(path.join(HERE, "..", "..", "..", "data", "trackmap", circuit + ".json")))));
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
const shot = async (page, name) => { if (OUT) await page.screenshot({ path: path.join(OUT, name) }); };
const iso = (s) => Date.parse(s);
/* Replay moments. The checks replay real sessions at chosen moments, many of them real event times
   (a red flag, a safety car, a pit stop), which are OpenF1-derived, so they are kept with the data in
   the private, git-ignored data/reference/moments.json ({ "<name>": "<ISO time>" }). */
const MOMENTS = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "reference", "moments.json"), "utf8"));
const moment = (name) => { if (!MOMENTS[name]) throw new Error(`replay moment ${name} not in data/reference/moments.json`); return MOMENTS[name]; };

const browser = await chromium.launch();
try {
  // ---------- 1. playback: every car, every sampled frame, equals the engine ----------
  {
    const id = "11326";
    const page = await open(browser, id, "&t=" + moment("gb09"));
    await page.evaluate(() => window.__pw.play(8));
    let frames = 0, mism = [], moved = 0, prev = null, maxStep = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < 20000) {
      await page.waitForTimeout(250);
      const r = await compare(page, id);
      frames++;
      mism.push(...r.bad.map((b) => `${new Date(r.T).toISOString().slice(11, 19)} ${b}`));
      if (prev) {
        let n = 0;
        for (const d in r.drawn) if (r.drawn[d].draw && prev.drawn[d] && prev.drawn[d].draw && (r.drawn[d].x !== prev.drawn[d].x || r.drawn[d].y !== prev.drawn[d].y)) n++;
        moved = Math.max(moved, n);
        maxStep = Math.max(maxStep, r.T - prev.T);
      }
      prev = r;
    }
    const T1 = await page.evaluate(() => window.__pw.T);
    check("Playback at 8×: every drawn car equals the engine's snapshot at that moment", mism.length === 0, `${frames} frames compared over ${((T1 - iso(moment("gb09"))) / 1000).toFixed(0)} s of race; ${mism.slice(0, 4).join("; ")}`);
    check("Playback moves cars (actual movement, not static)", moved >= 18, `up to ${moved} cars moved between consecutive checks`);
    check("No page errors during playback", page.errors.length === 0, page.errors.slice(0, 3).join(" | "));
    await page.evaluate(() => window.__pw.pause());
    await shot(page, "1-playback-desktop.png");
    await page.close();
  }

  // ---------- 2. seeking and jumping, forwards and backwards, across chunks ----------
  {
    const id = "11326";
    const page = await open(browser, id, "&t=" + moment("gb07"));
    const span = await page.evaluate(() => window.__pw.span());
    let rnd = 12345;
    const next = () => (rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648;
    const targets = [];
    for (let i = 0; i < 30; i++) targets.push(Math.round(span.from + next() * (span.to - span.from)));
    targets.push(iso(moment("gb17")), iso(moment("gb04")), iso(moment("gb05")), iso(moment("gb19")), iso(moment("gb03")));
    const bad = [];
    for (const T of targets) {
      await jump(page, T);
      const r = await compare(page, id);
      bad.push(...r.bad.map((b) => `${new Date(T).toISOString().slice(11, 19)} ${b}`));
    }
    check("35 jumps (random, backwards, forwards, small and large): page equals engine after each", bad.length === 0, bad.slice(0, 4).join("; "));
    await page.close();
  }

  // ---------- 3. pit-lane transitions: a real stop, stepped through every 0.5 s ----------
  {
    const id = "11326";
    const end = await truth(id, iso(moment("gb21")));
    const stops = end.tower.flatMap((r) => r.pits.history.map((p) => ({ driver: r.driver, code: r.code, ...p }))).filter((p) => p.entry_t && p.exit_t).sort((a, b) => a.entry_t - b.entry_t);
    const page = await open(browser, id, "&t=" + moment("gb07"));
    const picks = [stops[0], stops[Math.floor(stops.length / 2)], stops[stops.length - 1]];
    for (const st of picks) {
      const seq = [], bad = [];
      for (let T = st.entry_t - 14000; T <= st.exit_t + 14000; T += 500) {
        await jump(page, T);
        const r = await compare(page, id);
        bad.push(...r.bad);
        const g = r.drawn[st.driver];
        const k = g.draw ? g.kind : "hidden";
        if (seq[seq.length - 1] !== k) seq.push(k);
      }
      const want = ["on_track", "pit_lane", "pit_stop", "pit_lane", "on_track"];
      check(`Pit stop ${st.code} at ${new Date(st.entry_t).toISOString().slice(11, 19)}: map shows ${want.join(" → ")}`, JSON.stringify(seq) === JSON.stringify(want) && bad.length === 0, `seen ${seq.join(" → ")}${bad.length ? "; " + bad.slice(0, 2).join("; ") : ""}`);
    }
    // a screenshot mid-stop, zoomed on the pit lane, with the car selected
    const st = picks[1];
    await page.evaluate((d) => { window.__pw.view("pit"); window.__pw.select(d); }, st.driver);
    await jump(page, Math.round((st.entry_t + st.exit_t) / 2));
    await shot(page, "3-pit-stop-pitlane-view.png");
    await page.close();
  }

  // ---------- 4. red flag: São Paulo 2024 ----------
  {
    const id = "9636";
    const T = iso(moment("sp10"));
    const page = await open(browser, id, `&t=${T}`);
    await jump(page, T);
    const r = await compare(page, id);
    const banner = await page.evaluate(() => { const b = document.querySelector('[data-bind="banner"]'); return b.hidden ? null : b.textContent; });
    const flag = await page.evaluate(() => document.querySelector('[data-bind="flag"]').textContent);
    const kinds = {};
    for (const d in r.drawn) if (r.drawn[d].draw) kinds[r.drawn[d].kind] = (kinds[r.drawn[d].kind] || 0) + 1;
    check("Red flag (São Paulo 2024, during the stoppage): page equals engine", r.bad.length === 0, r.bad.slice(0, 3).join("; "));
    check("Red flag: banner and flag shown, no car moving on track", !!banner && /red/i.test(banner) && /red/i.test(flag) && !kinds.on_track, `banner "${banner}", flag "${flag}", drawn ${JSON.stringify(kinds)}`);
    await shot(page, "4-red-flag-circuit.png");
    await page.evaluate(() => window.__pw.view("pit"));
    await page.waitForTimeout(200);
    await shot(page, "4-red-flag-pitlane.png");
    // play through the restart
    await jump(page, iso(moment("sp12")));
    await page.evaluate(() => { window.__pw.view("circuit"); window.__pw.play(4); });
    const bad = [];
    let sawGreen = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 12000) {
      await page.waitForTimeout(400);
      const x = await compare(page, id);
      bad.push(...x.bad);
      if (!x.snap.session.suspended) sawGreen = true;
    }
    check("Red flag: playing out of the stoppage, page equals engine at every check", bad.length === 0 && sawGreen, `${sawGreen ? "session resumed during the check" : "did not reach the resumption"}; ${bad.slice(0, 3).join("; ")}`);
    await page.close();
  }

  // ---------- 5. qualifying red flag with cars held in the pit lane: Monaco 2026 Q ----------
  {
    const id = "11295";
    const T = iso(moment("mc01"));
    const page = await open(browser, id, `&t=${T}&view=pit`);
    await jump(page, T);
    const r = await compare(page, id);
    const kinds = {};
    for (const d in r.drawn) if (r.drawn[d].draw) kinds[r.drawn[d].kind] = (kinds[r.drawn[d].kind] || 0) + 1;
    check("Monaco Q red flag (street circuit): page equals engine, cars stationary in the pit lane", r.bad.length === 0 && (kinds.stopped_in_pit_lane || 0) >= 15, JSON.stringify(kinds));
    await shot(page, "5-monaco-q-red-flag-pitlane.png");
    await page.close();
  }

  // ---------- 6. loading: no car is drawn from a moment that is not loaded ----------
  {
    const id = "11326";
    const page = await open(browser, id, "&t=" + moment("gb07"));
    await page.route("**/pack/11326/pos/**", async (route) => { await new Promise((res) => setTimeout(res, 2500)); route.continue(); });
    const T = iso(moment("gb14"));
    await page.evaluate((t) => window.__pw.jump(t), T);
    await page.waitForTimeout(700);
    const during = await page.evaluate(() => ({ drawn: window.__pw.drawn(), status: document.querySelector('[data-bind="map-status"]').textContent, hidden: document.querySelector('[data-bind="map-status"]').hidden, T: window.__pw.last && window.__pw.last.T, pos: document.querySelector(".pw").dataset.positions }));
    const shown = Object.values(during.drawn).filter((d) => d.shown).length;
    check("While positions load: no car on the map, a loading notice shown", shown === 0 && !during.hidden && /load/i.test(during.status), `${shown} shown; notice "${during.status}"; positions ${during.pos}`);
    await page.evaluate(() => window.__pw.tab("session"));
    await page.waitForTimeout(100);
    const off = await page.evaluate(() => { const e = document.querySelector('[data-k="off"]'); const st = Object.fromEntries(window.__pw.side().session)["Data at this moment"].find(([k]) => k === "Car positions"); return (e ? e.textContent : "(no list)") + " | " + (st ? st[1] : ""); });
    check("While positions load: the session panel lists every car as loading and says positions are loading", /Loading positions/.test(off) && /\| Loading$/.test(off), off.slice(0, 80) + "…" + off.slice(-20));
    await page.evaluate(() => window.__pw.tab("rc"));
    await shot(page, "6-loading.png");
    await page.waitForFunction((t) => window.__pw.ready && window.__pw.last.T === t, T, { timeout: 30000 });
    const r = await compare(page, id);
    check("After loading: page equals engine", r.bad.length === 0, r.bad.slice(0, 3).join("; "));
    await page.unroute("**/pack/11326/pos/**");
    await page.close();
  }

  // ---------- 7. lost and delayed positions: a retirement, and the end of the race ----------
  {
    const id = "11326";
    const page = await open(browser, id, "&t=" + moment("gb22"));
    const bad = [], seenStates = new Set();
    for (const s of ["gb33", "gb17", "gb34", "gb22", "gb35"]) {
      const T = iso(moment(s));
      await jump(page, T);
      const r = await compare(page, id);
      bad.push(...r.bad.map((b) => `${s} ${b}`));
      for (const row of r.snap.tower) seenStates.add(row.position_xy.state);
    }
    check("Lost and delayed positions: drawn only as the engine says (lost = off the map)", bad.length === 0 && seenStates.has("lost"), `position states seen: ${[...seenStates].join(", ")}; ${bad.slice(0, 3).join("; ")}`);
    await shot(page, "7-after-finish.png");
    await page.close();
  }

  // ---------- 8. a session whose locations were withheld: Hungary 2026 ----------
  {
    const id = "11342";
    const T = iso(moment("hu01"));
    const page = await open(browser, id, `&t=${T}`);
    await jump(page, T);
    const r = await compare(page, id);
    await page.evaluate(() => window.__pw.tab("session"));
    await page.waitForTimeout(100);
    const loc = await page.evaluate(() => Object.fromEntries(window.__pw.side().session)["Data at this moment"].map(([k, v]) => k + "=" + v).join(", "));
    const kinds = new Set(Object.values(r.drawn).filter((d) => d.draw).map((d) => d.kind));
    check("Hungary 2026 (locations withheld): no derived state drawn, panel says withheld", r.bad.length === 0 && kinds.size === 1 && kinds.has("unknown") && /Car locations=Withheld/.test(loc), `kinds ${[...kinds]}; ${loc}`);
    await shot(page, "8-hungary-withheld.png");
    await page.close();
  }

  // ---------- 10. timing tower through the race (1D) ----------
  {
    const id = "11326";
    const page = await open(browser, id, "&t=" + moment("gb01"));
    const bad = [], seen = { stale: 0, pit: 0, out: 0, ret: 0, fin: 0, dnf: 0, lapped: 0, pb: 0, sb: 0, pending: 0 };
    const moments = ["gb01", "gb03", "gb25", "gb26", "gb24", "gb27", "gb13", "gb28", "gb29", "gb18", "gb30", "gb31", "gb20", "gb32"];
    for (const m of moments) {
      await jump(page, iso(moment(m)));
      const r = await compare(page, id);
      bad.push(...r.bad.map((b) => `${m} ${b}`));
      for (const t of r.tower) {
        if (t.bv === "stale") seen.stale++;
        if (t.st === "PIT") seen.pit++;
        if (t.st === "OUT") seen.out++;
        if (t.st === "RET") seen.ret++;
        if (t.st === "FIN") seen.fin++;
        if (t.b === "DNF") seen.dnf++;
        if (/LAP/.test(t.b)) seen.lapped++;
        if (t.sv.includes("pb") || t.lastv === "pb") seen.pb++;
        if (t.sv.includes("sb") || t.lastv === "sb") seen.sb++;
        if (t.sv.includes("pending")) seen.pending++;
      }
    }
    check(`Tower at ${moments.length} moments from before the start to after the finish: every cell equals the engine`, bad.length === 0, bad.slice(0, 4).join("; "));
    check("Tower states covered: pit, out lap, retired, finished, DNF, lapped, stale gaps, best marks, pending sectors", Object.values(seen).every((v) => v > 0), JSON.stringify(seen));
    await jump(page, iso(moment("gb20")));
    const r = await compare(page, id);
    check("Finish: chequered flag in the header, official result in the tower", /chequered/i.test(r.flag) && r.tower[0].b === "WINNER", `flag "${r.flag}", P1 gap cell "${r.tower[0].b}"`);
    await shot(page, "10-finish.png");
    // a pit stop in the tower: PIT during the transit, then the stop count goes up
    const end = await truth(id, iso(moment("gb21")));
    const st = end.tower.flatMap((row) => row.pits.history.map((p) => ({ driver: row.driver, code: row.code, ...p }))).find((p) => p.entry_t && p.exit_t && p.entry_t > iso(moment("gb11")));
    await jump(page, st.entry_t - 5000); const before = (await compare(page, id)).tower.find((t) => t.driver === st.driver);
    await jump(page, Math.round((st.entry_t + st.exit_t) / 2)); const during = (await compare(page, id)).tower.find((t) => t.driver === st.driver);
    await jump(page, st.exit_t + 5000); const after = (await compare(page, id)).tower.find((t) => t.driver === st.driver);
    check(`Pit stop in the tower (${st.code}): PIT while in the pit lane, count ${before.pit || 0} → ${after.pit}`, during.st === "PIT" && before.st !== "PIT" && Number(after.pit) === Number(before.pit || 0) + 1, `before "${before.st}", during "${during.st}", after "${after.st}"`);
    await page.close();
  }

  // ---------- 11. playback speeds: synchronised, and no file downloaded twice ----------
  {
    const id = "11326";
    const page = await open(browser, id, "&t=" + moment("gb08"));
    const urls = [];
    page.on("request", (r) => { if (r.url().includes("/pack/")) urls.push(r.url().split("/pack/")[1]); });
    for (const rate of [1, 4, 16, 32]) {
      const T0 = await page.evaluate(() => window.__pw.T);
      await page.evaluate((x) => window.__pw.play(x), rate);
      const bad = [];
      let n = 0;
      const t0 = Date.now();
      while (Date.now() - t0 < 6000) {
        await page.waitForTimeout(300);
        const r = await compare(page, id);
        bad.push(...r.bad.map((b) => `${new Date(r.T).toISOString().slice(11, 19)} ${b}`));
        n++;
      }
      await page.evaluate(() => window.__pw.pause());
      const T1 = await page.evaluate(() => window.__pw.T);
      const ratio = (T1 - T0) / 1000 / ((Date.now() - t0) / 1000);
      check(`Playback at ${rate}×: map, tower and header equal the engine at all ${n} checks; replay ran at ${ratio.toFixed(1)}×`, bad.length === 0 && ratio > rate * 0.75 && ratio <= rate * 1.05, bad.slice(0, 3).join("; "));
    }
    const dup = urls.length - new Set(urls).size;
    check("No package file downloaded twice during playback at every speed", dup === 0, `${urls.length} requests, ${new Set(urls).size} distinct`);
    await page.close();
  }

  // ---------- 12. timeline: click, drag, keyboard; everything updates together ----------
  {
    const id = "11326";
    const page = await open(browser, id, "&t=" + moment("gb09"));
    const box = await page.locator(".tl-track").boundingBox();
    const span = await page.evaluate(() => window.__pw.span());
    const bad = [];
    for (const f of [0.82, 0.35, 0.6, 0.12]) {
      await page.mouse.click(box.x + box.width * f, box.y + box.height / 2);
      await page.waitForFunction(() => window.__pw.ready && window.__pw.last.snapshot, null, { timeout: 30000 });
      const r = await compare(page, id);
      const want = span.from + f * (span.to - span.from);
      if (Math.abs(r.T - want) > (span.to - span.from) / box.width * 2) bad.push(`click at ${f}: T ${new Date(r.T).toISOString()}`);
      bad.push(...r.bad);
    }
    // drag across a large part of the race, then let go
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) { await page.mouse.move(box.x + box.width * (0.3 + i * 0.025), box.y + box.height / 2); await page.waitForTimeout(30); }
    await page.mouse.up();
    await page.waitForFunction(() => window.__pw.ready && window.__pw.last.snapshot, null, { timeout: 30000 });
    bad.push(...(await compare(page, id)).bad);
    // keyboard: arrows and space
    const Tk = await page.evaluate(() => window.__pw.T);
    await page.keyboard.press("ArrowLeft");
    await page.waitForFunction((t) => window.__pw.ready && window.__pw.last.T === t - 10000, Tk, { timeout: 30000 });
    bad.push(...(await compare(page, id)).bad);
    await page.keyboard.press("Shift+ArrowRight");
    await page.waitForFunction((t) => window.__pw.ready && window.__pw.last.T === t + 50000, Tk, { timeout: 30000 });
    bad.push(...(await compare(page, id)).bad);
    // the timeline marks nothing later than the moment shown
    const marks = await page.evaluate(() => { const th = parseFloat(document.querySelector(".tl-thumb").style.left); return [...document.querySelectorAll(".tl-marks > *")].map((m) => [m.className, parseFloat(m.style.left), th]); });
    const future = marks.filter(([, l, th]) => l > th + 0.01);
    check("Timeline: clicks, a drag and the keyboard move map, tower, header and clock together, all equal to the engine", bad.length === 0, bad.slice(0, 3).join("; "));
    check("Timeline marks only what is known by the moment shown (no future red flags or finish)", future.length === 0, `${marks.length} marks; ${future.map((m) => m[0]).join(",")}`);
    await page.close();
  }

  // ---------- 13. loading after a jump: tower and map wait, never show the old moment ----------
  {
    const id = "11326";
    const page = await open(browser, id, "&t=" + moment("gb07"));
    await page.route("**/pack/11326/core/**", async (route) => { await new Promise((res) => setTimeout(res, 2500)); route.continue(); });
    await page.route("**/pack/11326/kf/**", async (route) => { await new Promise((res) => setTimeout(res, 2500)); route.continue(); });
    const T = iso(moment("gb15"));
    await page.evaluate((t) => window.__pw.jump(t), T);
    await page.waitForTimeout(600);
    const during = await page.evaluate(() => ({
      towerLoading: document.querySelector(".pw-tower").classList.contains("is-loading"),
      mask: document.querySelector(".tw-mask").textContent, maskShown: !document.querySelector(".tw-mask").hidden,
      bodyHidden: getComputedStyle(document.querySelector(".tw-body")).visibility === "hidden",
      cars: Object.values(window.__pw.drawn()).filter((d) => d.shown).length,
      loadingLabel: !document.querySelector('[data-bind="loading"]').hidden,
      thumbLoading: document.querySelector(".tl-track").classList.contains("is-loading"),
      time: document.querySelector('[data-bind="time"]').textContent,
      header: ["flag", "lap", "clock", "flag-sub"].map((k) => document.querySelector(`[data-bind="${k}"]`).textContent),
      flagState: document.querySelector('[data-bind="flag"]').dataset.flag,
    }));
    check("Jump to an unloaded moment: tower values hidden with a loading notice, no cars, loading shown on the controls", during.towerLoading && during.maskShown && during.bodyHidden && during.cars === 0 && during.loadingLabel && during.thumbLoading && during.time.startsWith(moment("gb15").slice(11, 19)), JSON.stringify(during));
    check("Jump to an unloaded moment: the header's flag, lap and clock wait too (never the previous moment's)", JSON.stringify(during.header) === JSON.stringify(["–", "–", "–", ""]) && during.flagState === "none", JSON.stringify(during.header));
    await shot(page, "13-loading-after-jump.png");
    await page.waitForFunction((t) => window.__pw.ready && window.__pw.last.T === t && window.__pw.last.snapshot, T, { timeout: 30000 });
    const r = await compare(page, id);
    check("Once loaded: map, tower and header equal the engine", r.bad.length === 0, r.bad.slice(0, 3).join("; "));
    await page.unrouteAll();
    await page.close();
  }

  // ---------- 14. red flag and qualifying in the tower ----------
  {
    const page = await open(browser, "9636", "&t=" + moment("sp09"));
    await jump(page, iso(moment("sp09")));
    const r = await compare(page, "9636");
    const stale = r.tower.filter((t) => t.bv === "stale").length;
    check("São Paulo red flag: tower equals engine; gaps not updated during the stoppage are marked stale", r.bad.length === 0 && /red/i.test(r.flag), `flag "${r.flag}", ${stale} stale gap cells; ${r.bad.slice(0, 2).join("; ")}`);
    await shot(page, "14-red-flag-tower.png");
    await page.close();
    const q = await open(browser, "11295", "&t=" + moment("mc02"));
    const bad = [];
    for (const m of ["mc03", "mc01", "mc02", "mc04", "mc05"]) { await jump(q, iso(moment(m))); bad.push(...(await compare(q, "11295")).bad.map((b) => `${m} ${b}`)); }
    check("Monaco qualifying: best times, gaps to first and eliminations equal the engine through Q1, the red flag, Q2, Q3 and the result", bad.length === 0, bad.slice(0, 3).join("; "));
    await jump(q, iso(moment("mc02")));
    await shot(q, "14-qualifying-tower.png");
    await q.close();
  }

  // ---------- 15. driver panel: selection from the map, the tower and race control (1E) ----------
  {
    const id = "11326";
    const page = await open(browser, id, "&t=" + moment("gb10"), { width: 1920, height: 1080 });
    await jump(page, iso(moment("gb10")));
    const bad = [];
    // click a car on the map
    const target = (await truth(id, iso(moment("gb10")))).tower[3];
    const at = await page.evaluate((d) => { const c = document.querySelector(`.car[data-driver="${d}"]`) || [...document.querySelectorAll(".car")].find((g) => g.__d === d); const r = (c || document.body).getBoundingClientRect(); return c ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; }, target.driver);
    if (at) await page.mouse.click(at.x, at.y); else await page.evaluate((d) => window.__pw.select(d), target.driver);
    await page.waitForTimeout(150);
    let r = await both(page, id);
    const viaMap = r.side.tab === "driver" && r.side.driver && r.side.driver.driver === target.driver;
    bad.push(...r.bad);
    // click another row in the tower
    const other = r.snap.tower[0];
    await page.locator(`.tw-row[data-driver="${other.driver}"]`).click();
    await page.waitForTimeout(150);
    r = await both(page, id);
    const viaTower = r.side.driver && r.side.driver.driver === other.driver;
    bad.push(...r.bad);
    // pick a car from a race-control message
    await page.evaluate(() => window.__pw.tab("rc"));
    await page.waitForTimeout(100);
    const chip = page.locator(".rc-list .ps-car").first();
    const chipCar = Number(await chip.getAttribute("data-car"));
    await chip.click();
    await page.waitForTimeout(150);
    r = await both(page, id);
    const viaRc = r.side.tab === "driver" && r.side.driver && r.side.driver.driver === chipCar;
    bad.push(...r.bad);
    // the selection follows the replay: seek back and forward, then play
    for (const m of ["gb07", "gb23", "gb24"]) { await jump(page, iso(moment(m))); bad.push(...(await both(page, id)).bad.map((b) => `${m} ${b}`)); }
    await page.evaluate(() => window.__pw.play(16));
    for (let i = 0; i < 12; i++) { await page.waitForTimeout(300); const x = await both(page, id); bad.push(...x.bad.map((b) => `${new Date(x.T).toISOString().slice(11, 19)} ${b}`)); }
    await page.evaluate(() => window.__pw.pause());
    // Escape clears the selection and returns to the previous tab
    await page.keyboard.press("Escape");
    await page.waitForTimeout(100);
    const after = await page.evaluate(() => ({ sel: window.__pw.selected, tab: window.__pw.side().tab, rows: document.querySelectorAll(".tw-row.is-sel").length }));
    check("Driver panel opens from a map click, a tower row and a race-control car link, and follows seeking and 16× playback: every value equals the engine", viaMap && viaTower && viaRc && bad.length === 0, `${viaMap}/${viaTower}/${viaRc}; ${bad.slice(0, 3).join("; ")}`);
    check("Escape clears the selection everywhere and returns to the previous tab", after.sel === null && after.tab === "rc" && after.rows === 0, JSON.stringify(after));
    await page.close();
  }

  // ---------- 16. driver panel through a pit stop, a retirement and the finish ----------
  {
    const id = "11326";
    const end = await truth(id, iso(moment("gb21")));
    const st = end.tower.flatMap((row) => row.pits.history.map((p) => ({ driver: row.driver, code: row.code, ...p }))).find((p) => p.entry_t && p.exit_t && p.entry_t > iso(moment("gb11")));
    const page = await open(browser, id, `&t=${st.entry_t - 5000}&sel=${st.driver}`, { width: 1920, height: 1080 });
    const bad = [];
    const seen = [];
    for (const t of [st.entry_t - 5000, Math.round((st.entry_t + st.exit_t) / 2), st.exit_t + 3000]) {
      await jump(page, t);
      const r = await both(page, id);
      bad.push(...r.bad);
      seen.push([r.side.driver.fields.status, r.side.driver.pits.length, r.side.driver.fields.pits_note || ""]);
    }
    const okStop = seen[1][0] === "In the pits" && seen[1][2] === "In the pit lane now" && seen[2][1] === seen[0][1] + 1 && seen[1][1] === seen[0][1];
    check(`Pit stop in the driver panel (${st.code}): in the pits during the stop; the stop is listed only once the car has left the pit lane; all values equal the engine`, okStop && bad.length === 0, `${JSON.stringify(seen)}; ${bad.slice(0, 3).join("; ")}`);
    // retirement and finish
    const fin = await truth(id, iso(moment("gb20")));
    const winner = fin.tower[0], ret = fin.tower.find((x) => x.status === "retired");
    const res = [];
    for (const d of [winner.driver, ret.driver]) {
      await page.evaluate((x) => window.__pw.select(x), d);
      await jump(page, iso(moment("gb20")));
      const r = await both(page, id);
      bad.push(...r.bad);
      res.push(await page.evaluate(() => [...document.querySelectorAll(".pd-result dd")].map((e) => e.textContent).join(" / ")));
      if (d === winner.driver) await shot(page, "16-driver-winner.png");
    }
    check(`Finish: the winner's panel shows the official result, a retired car's shows DNF (${winner.code}, ${ret.code}); all values equal the engine`, /^P1 \/ Classified \/ Winner/.test(res[0]) && /Did not finish/.test(res[1]) && bad.length === 0, `${res.join(" | ")}; ${bad.slice(0, 2).join("; ")}`);
    await page.close();
  }

  // ---------- 17. race control: the feed at every moment, filters, seeking back, a red flag ----------
  {
    const id = "9636";
    const page = await open(browser, id, "&t=" + moment("sp02") + "&tab=rc", { width: 1920, height: 1080 });
    const bad = [];
    for (const m of ["sp01", "sp03", "sp06", "sp08", "sp11", "sp04", "sp13"]) {
      await jump(page, iso(moment(m)));
      bad.push(...(await both(page, id)).bad.map((b) => `${m} ${b}`));
    }
    // filters
    for (const f of ["track", "stewards", "limits", "blue", "other", "all"]) {
      await page.locator(`.rc-f[data-filter="${f}"]`).click();
      await page.waitForTimeout(80);
      bad.push(...(await compareSide(page, id)).bad.map((b) => `filter ${f}: ${b}`));
    }
    check("Race control (São Paulo 2024): at 7 moments forwards and backwards, and under every filter, the feed equals the engine message for message: text, time, lap, type and cars", bad.length === 0, bad.slice(0, 3).join("; "));
    // the red flag: absent one second before, at the top one second after, with the header in the same frame
    await jump(page, iso(moment("sp06")));
    const before = await page.evaluate(() => window.__pw.side().rc.some((m) => m.msg === "RED FLAG"));
    await jump(page, iso(moment("sp08")));
    const r = await both(page, id);
    // messages published in the same second keep race control's own order (here RED FLAG, then a sector clear)
    const newest = r.side.rc.filter((m) => m.t === r.side.rc[0].t);
    const top = newest.find((m) => m.msg === "RED FLAG");
    check("Red flag message: not shown before it was published, among the newest once it was, marked as a flag published by race control, with the header red in the same frame", !before && top && top.type === "Red flag" && top.src === "provider" && r.side.rc[0].t === moment("sp07").slice(11, 19) && /red/i.test(r.flag), `before ${before}; newest ${JSON.stringify(newest.map((m) => m.msg))}; flag ${r.flag}`);
    await shot(page, "17-race-control-red-flag.png");
    // play through the stoppage at 8x: feed, tower, map and header together
    await jump(page, iso(moment("sp05")));
    await page.evaluate(() => window.__pw.play(8));
    const pb = [];
    for (let i = 0; i < 12; i++) { await page.waitForTimeout(300); const x = await both(page, id); pb.push(...x.bad); }
    await page.evaluate(() => window.__pw.pause());
    check("Playback at 8× across the red flag: race control, tower, map and header equal the engine at every check", pb.length === 0, pb.slice(0, 3).join("; "));
    await page.close();
  }

  // ---------- 18. session information: a clean session and one with withheld locations ----------
  {
    const bad = [];
    const a = await open(browser, "11326", "&t=" + moment("gb09") + "&tab=session", { width: 1920, height: 1080 });
    await jump(a, iso(moment("gb09")));
    bad.push(...(await both(a, "11326")).bad);
    await a.close();
    const h = await open(browser, "11342", "&t=" + moment("hu01") + "&tab=session", { width: 1920, height: 1080 });
    await jump(h, iso(moment("hu01")));
    const r = await both(h, "11342");
    bad.push(...r.bad);
    const sec = Object.fromEntries(r.side.session);
    const loc = (sec["Data at this moment"] || []).find(([k]) => k === "Car locations");
    const badge = await h.evaluate(() => document.querySelector('[data-bind="tab-session"]').textContent);
    check("Session information equals the manifest and the engine at the moment shown (Silverstone, Hungary)", bad.length === 0, bad.slice(0, 3).join("; "));
    check("Hungary: withheld locations, delayed positions and the reason are stated, the first limitation, and flagged on the tab", loc && loc[1] === "Withheld" && /withheld/i.test(r.side.limits[0]) && badge === "!", `${JSON.stringify(loc)}; ${r.side.counts}; badge "${badge}"`);
    await shot(h, "18-session-hungary.png");
    await h.close();
  }

  // ---------- 19. failures: data still loading, and positions that fail to load ----------
  {
    const id = "11326";
    const page = await open(browser, id, "&t=" + moment("gb07") + "&sel=16", { width: 1920, height: 1080 });
    await page.route("**/pack/11326/core/**", async (route) => { await new Promise((res) => setTimeout(res, 2500)); route.continue(); });
    await page.route("**/pack/11326/kf/**", async (route) => { await new Promise((res) => setTimeout(res, 2500)); route.continue(); });
    await page.evaluate((t) => window.__pw.jump(t), iso(moment("gb16")));
    await page.waitForTimeout(600);
    const during = await page.evaluate(() => ({ s: window.__pw.side().loading, mask: !document.querySelector('[data-bind="side-mask"]').hidden, coverd: getComputedStyle(document.querySelector('[data-bind="side-mask"]')).position }));
    await shot(page, "19-loading-side.png");
    await page.waitForFunction((t) => window.__pw.ready && window.__pw.last.T === t && window.__pw.last.snapshot, iso(moment("gb16")), { timeout: 30000 });
    const r = await both(page, id);
    check("Jump to an unloaded moment: the side panels hide their values behind a loading notice, then equal the engine once loaded", during.s && during.mask && r.bad.length === 0, `${JSON.stringify(during)}; ${r.bad.slice(0, 2).join("; ")}`);
    await page.unrouteAll();
    // a position file that fails: the session panel says so; timing still shown
    await page.route("**/pack/11326/pos/**", (route) => route.fulfill({ status: 500, body: "fail" }));
    await page.evaluate(() => window.__pw.tab("session"));
    await page.evaluate((t) => window.__pw.jump(t), iso(moment("gb18")));
    let failed = null;
    try {
      await page.waitForFunction(() => window.__pw.last && window.__pw.last.status.positions === "error" && window.__pw.last.snapshot, null, { timeout: 15000 });
      failed = await page.evaluate(() => ({ st: Object.fromEntries(window.__pw.side().session)["Data at this moment"].find(([k]) => k === "Car positions"), cars: Object.values(window.__pw.drawn()).filter((d) => d.shown).length, mapStatus: document.querySelector('[data-bind="map-status"]').textContent, rows: window.__pw.tower().length }));
    } catch { failed = { timeout: true }; }
    check("Positions that fail to load: no cars drawn, the map and the session panel say so, the timing tower still shows timing", failed && failed.st && failed.st[1] === "Failed to load" && failed.cars === 0 && /failed/i.test(failed.mapStatus) && failed.rows > 0, JSON.stringify(failed));
    await shot(page, "19-positions-failed.png");
    await page.unrouteAll();
    await page.close();
  }

  // ---------- 20. panel layouts: beside the map on laptops, tabs on phones ----------
  {
    const out = [];
    for (const [name, vp] of [["1600", { width: 1600, height: 900 }], ["1280", { width: 1280, height: 720 }]]) {
      const page = await open(browser, "11326", "&t=" + moment("gb13") + "&sel=12", vp);
      await jump(page, iso(moment("gb13")));
      const r = await both(page, "11326");
      const m = await page.evaluate(() => { const map = document.querySelector(".pw-mapwrap").getBoundingClientRect(), side = document.querySelector(".pw-side").getBoundingClientRect(); return { mapRight: Math.round(map.right), sideLeft: Math.round(side.left), sideW: Math.round(side.width), overflowX: document.documentElement.scrollWidth > innerWidth + 1 }; });
      out.push(`${name}: ${JSON.stringify(m)}`);
      if (!(m.mapRight <= m.sideLeft + 1 && m.sideW >= 320 && !m.overflowX && r.bad.length === 0)) out.push(`FAIL ${name} ${r.bad.slice(0, 2).join("; ")}`);
      await shot(page, `20-panels-${name}.png`);
      await page.close();
    }
    check("Laptops (1600, 1280): selecting a car opens the panels beside the map, never over it; no sideways scroll; values equal the engine", !out.some((x) => x.startsWith("FAIL")), out.join(" | "));
    const ph = await open(browser, "11326", "&t=" + moment("gb13"), { width: 390, height: 844 });
    await jump(ph, iso(moment("gb13")));
    const t0 = await ph.evaluate(() => ({ tab: window.__pw.side().tab, tower: getComputedStyle(document.querySelector(".pw-tower")).display }));
    await ph.locator('.tw-row[data-driver="12"]').click();
    await ph.waitForTimeout(150);
    const r = await both(ph, "11326");
    const t1 = await ph.evaluate(() => ({ tab: window.__pw.side().tab, tower: getComputedStyle(document.querySelector(".pw-tower")).display, overflowX: document.documentElement.scrollWidth > innerWidth + 1 }));
    await shot(ph, "20-phone-driver.png");
    await ph.locator('[data-tab="rc"]').click();
    await ph.waitForTimeout(100);
    const r2 = await compareSide(ph, "11326");
    await ph.locator('[data-tab="timing"]').click();
    const t2 = await ph.evaluate(() => getComputedStyle(document.querySelector(".pw-tower")).display);
    check("Phone: tabs under the map; tapping a driver in the timing list opens their panel; race control and timing one tap away; values equal the engine", t0.tab === "timing" && t0.tower !== "none" && t1.tab === "driver" && t1.tower === "none" && !t1.overflowX && t2 !== "none" && r.bad.length === 0 && r2.bad.length === 0, `${JSON.stringify([t0, t1, t2])}; ${[...r.bad, ...r2.bad].slice(0, 2).join("; ")}`);
    await ph.close();
  }

  // ---------- 9. layouts ----------
  for (const [name, vp] of [["desktop-1920", { width: 1920, height: 1080 }], ["laptop-1280", { width: 1280, height: 720 }], ["tablet-834", { width: 834, height: 1112 }], ["phone-390", { width: 390, height: 844 }]]) {
    const page = await open(browser, "11326", "&t=" + moment("gb12"), vp);
    await jump(page, iso(moment("gb12")));
    const r = await compare(page, "11326");
    const m = await page.evaluate(() => {
      const map = document.querySelector(".pw-mapwrap").getBoundingClientRect();
      return { overflowX: document.documentElement.scrollWidth > innerWidth + 1, mapW: Math.round(map.width), mapH: Math.round(map.height), share: (map.width * map.height) / (innerWidth * innerHeight) };
    });
    check(`Layout ${name}: no sideways scroll, map is the main element, page equals engine`, !m.overflowX && m.mapH >= 280 && r.bad.length === 0, `map ${m.mapW}×${m.mapH} (${Math.round(m.share * 100)}% of the first screen)${m.overflowX ? "; SIDEWAYS SCROLL" : ""}${r.bad.length ? "; " + r.bad.slice(0, 3).join("; ") : ""}`);
    await shot(page, `9-layout-${name}.png`);
    await page.close();
  }

  // ---------- 10. Phase 1 closure visual requirements (P1 to P4) ----------
  // Phones emulate real devices (mobile viewport), where content wider than the screen zooms the whole
  // page out instead of scrolling: so "no sideways overflow" is clientWidth === innerWidth as well.
  async function openDev(dev, id, t) {
    const ctx = await browser.newContext(typeof dev === "string" ? { ...devices[dev] } : { viewport: dev });
    const page = await ctx.newPage();
    page.errors = [];
    page.on("pageerror", (e) => page.errors.push(String(e)));
    await page.goto(`${BASE}/?session=${id}&t=${t}`);
    await page.waitForFunction(() => window.__pw && window.__pw.ready && window.__pw.last && window.__pw.last.snapshot, null, { timeout: 30000 });
    await page.waitForTimeout(250);
    page.done = () => ctx.close();
    return page;
  }
  const sideways = () => { const d = document.documentElement; return d.clientWidth !== innerWidth || d.scrollWidth > d.clientWidth + 1; };

  // P1: on phones the panel tabs and some of their content are on the first screen, with no sideways overflow
  {
    const out = [];
    let ok = true;
    for (const dev of ["iPhone SE", "iPhone 13", "Pixel 7"]) {
      for (const [id, m] of [["11326", "gb12"], ["11295", "mc01"]]) {
        const page = await openDev(dev, id, moment(m));
        const r = await page.evaluate((sw) => {
          const tabs = document.querySelector(".ps-tabs").getBoundingClientRect(), tr = document.querySelector(".pw-transport").getBoundingClientRect(), top = document.querySelector(".pw-top").getBoundingClientRect();
          return { header: Math.round(top.height), tabsBottom: Math.round(tabs.bottom), transportTop: Math.round(tr.top), sideways: new Function("return (" + sw + ")()")() };
        }, sideways.toString());
        const room = r.transportTop - r.tabsBottom;
        const good = r.tabsBottom <= r.transportTop && room >= 24 && r.header <= 100 && !r.sideways && page.errors.length === 0;
        if (!good) ok = false;
        out.push(`${dev} ${id}: header ${r.header}, tabs end ${r.tabsBottom}, ${room}px of panel before the controls${r.sideways ? ", SIDEWAYS" : ""}${good ? "" : " FAIL"}`);
        if (dev === "iPhone 13") await shot(page, `10-p1-${id}-iphone13.png`);
        await page.done();
      }
    }
    check("P1 phones (iPhone SE, iPhone 13, Pixel 7; race and qualifying): compact header, panel tabs and content on the first screen, no sideways overflow", ok, out.join(" | "));
  }

  // P2: laptops and tablets with the panels open drop the columns the driver panel repeats; the standalone tower keeps them all
  {
    const out = [];
    let ok = true;
    const cols = (page) => page.evaluate(() => {
      const vis = (row) => [...row.children].filter((c) => getComputedStyle(c).display !== "none");
      const head = vis(document.querySelector(".tw-head")), rows = [...document.querySelectorAll(".tw-row")].slice(0, 5);
      const aligned = rows.every((row) => { const v = vis(row); return v.length === head.length && head.every((c, i) => Math.abs(c.getBoundingClientRect().left - v[i].getBoundingClientRect().left) < 3); });
      const clipped = rows.flatMap((row) => vis(row).filter((c) => c.tagName === "SPAN" && c.scrollWidth > c.clientWidth + 1).map((c) => c.className));
      return { names: head.map((c) => c.className.replace(/^c-/, "").split(" ")[0]), aligned, clipped, side: document.querySelector(".pw").dataset.side || "" };
    });
    const ALL = ["pos", "drv", "st", "a", "b", "lap", "last", "s", "s", "s", "ty", "pit"];
    for (const [vp, id, m, want] of [
      [{ width: 1280, height: 800 }, "11326", "gb12", { open: ["pos", "drv", "st", "b", "last", "ty"], closed: ["pos", "drv", "st", "a", "b", "lap", "last", "ty", "pit"] }],
      [{ width: 1024, height: 768 }, "11295", "mc01", { open: ["pos", "drv", "st", "a", "b", "last", "ty"], closed: ["pos", "drv", "st", "a", "b", "lap", "last", "ty", "pit"] }],
      [{ width: 1600, height: 900 }, "11326", "gb12", { open: ["pos", "drv", "st", "b", "last", "ty"], closed: ALL }],
      [{ width: 1920, height: 1080 }, "11326", "gb12", { open: ALL, closed: null }],
    ]) {
      const page = await openDev(vp, id, moment(m));
      const res = {};
      for (const state of ["closed", "open"]) {
        if (want[state] === null) continue;
        if (state === "open") { await page.evaluate(() => window.__pw.info(true)); await page.waitForTimeout(150); }
        else if (vp.width < 1700) { await page.evaluate(() => window.__pw.info(false)); await page.waitForTimeout(150); }
        const c = await cols(page);
        const good = JSON.stringify(c.names) === JSON.stringify(want[state]) && c.aligned && c.clipped.length === 0;
        if (!good) ok = false;
        res[state] = `${c.names.join(" ")}${c.aligned ? "" : " MISALIGNED"}${c.clipped.length ? " CLIPPED " + c.clipped.join(",") : ""}${good ? "" : " FAIL"}`;
      }
      if (vp.width === 1280) await shot(page, "10-p2-1280-panels-open.png");
      out.push(`${vp.width} ${id} closed [${res.closed || "n/a (panels always open)"}] open [${res.open}]`);
      await page.done();
    }
    check("P2 laptop and tablet (861–1699 px): panels open drops interval (races), lap, sectors and pit from the tower; panels closed and 1700 px+ keep every column; heads align, nothing clipped", ok, out.join(" | "));
  }

  // P3: map labels in crowded moments: no tag covers another tag or another car; the selected car's tag always shows
  {
    const out = [];
    let ok = true;
    const measure = (page) => page.evaluate(() => {
      const box = (e) => e.getBoundingClientRect();
      const hit = (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
      const cars = [...document.querySelectorAll(".pw-map .car")].filter((g) => g.style.display !== "none");
      const tags = cars.filter((g) => g.querySelector(".tag").style.display !== "none");
      let tt = 0, tc = 0, tl = 0;
      for (let i = 0; i < tags.length; i++) for (let j = i + 1; j < tags.length; j++) if (hit(box(tags[i].querySelector(".tag")), box(tags[j].querySelector(".tag")))) tt++;
      for (const a of tags) for (const c of cars) if (c !== a && hit(box(a.querySelector(".tag")), box(c.querySelector(".dot")))) tc++;
      for (const l of document.querySelectorAll(".trk-corner g:not(.is-covered)")) if (tags.some((a) => hit(box(l), box(a.querySelector(".tag"))))) tl++;
      const sel = document.querySelector(".pw-map .car.is-sel");
      return { cars: cars.length, tags: tags.length, tt, tc, tl, selTag: sel ? sel.querySelector(".tag").style.display !== "none" : null };
    });
    for (const dev of [{ width: 1920, height: 1080 }, { width: 1366, height: 768 }, "iPhone 13"]) {
      for (const [id, m, sel] of [["11326", "gb01", true], ["11326", "gb10", false], ["11295", "mc01", true], ["11342", "hu01", false]]) {
        const page = await openDev(dev, id, moment(m));
        // select the mid-field car of the moment (in a pack), taken from the snapshot itself
        if (sel) { await page.evaluate(() => { const t = window.__pw.last.snapshot.tower; window.__pw.select(t[Math.floor(t.length / 2)].driver); }); await page.waitForTimeout(150); }
        const r = await measure(page);
        const good = r.tt === 0 && r.tc === 0 && r.tl === 0 && (!sel || r.selTag === true) && page.errors.length === 0;
        if (!good) ok = false;
        const name = typeof dev === "string" ? dev : dev.width;
        if (!good || (m === "mc01" && name === 1366)) out.push(`${name} ${m}: ${r.tags}/${r.cars} tags shown, tag/tag ${r.tt}, tag/car ${r.tc}, tag over a label ${r.tl}${sel ? `, selected tag ${r.selTag === null ? "NO CAR SELECTED" : r.selTag ? "shown" : "HIDDEN"}` : ""}${good ? "" : " FAIL"}`);
        if (m === "mc01" && name === 1366) await shot(page, "10-p3-pack-1366.png");
        await page.done();
      }
    }
    check("P3 map labels (three screen sizes, four crowded moments incl. a grid and a red-flag pit queue): no overlaps; the selected car's tag always shown", ok, out.join(" | ") || "all clear");
  }

  // P4: the driver panel shows every driver's full name (wraps, never cut off) on tablets, laptops and small phones
  {
    const out = [];
    let ok = true;
    for (const dev of [{ width: 1180, height: 820 }, { width: 1024, height: 768 }, "iPad Mini", "iPhone SE"]) {
      for (const [id, m] of [["11326", "gb10"], ["9636", "sp01"]]) {
        const page = await openDev(dev, id, moment(m));
        const drivers = await page.evaluate(() => window.__pw.last.snapshot.tower.map((r) => r.driver));
        const bad = [];
        let two = 0;
        for (const d of drivers) {
          await page.evaluate((x) => window.__pw.select(x), d);
          await page.waitForTimeout(40);
          const r = await page.evaluate(() => {
            const n = document.querySelector(".pd-name"), tm = document.querySelector(".pd-team"), lh = parseFloat(getComputedStyle(n).lineHeight);
            return { name: n.textContent, clip: n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + lh / 2 || tm.scrollWidth > tm.clientWidth + 1, lines: Math.round((n.clientHeight - 2) / lh) };
          });
          if (r.clip) bad.push(r.name);
          if (r.lines > 1) two++;
        }
        if (bad.length) ok = false;
        out.push(`${typeof dev === "string" ? dev : dev.width + "×" + dev.height} ${id}: ${drivers.length} names, ${two} on two lines${bad.length ? ", CLIPPED " + bad.join(", ") : ""}`);
        await page.done();
      }
    }
    check("P4 driver panel names (tablet, laptop, iPad Mini, iPhone SE; every driver of two sessions): no name or team line cut off", ok, out.join(" | "));
  }
} finally {
  await browser.close();
}
console.log(`\n${results.length - failures}/${results.length} checks passed`);
if (OUT) fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 1));
process.exit(failures ? 1 : 0);
