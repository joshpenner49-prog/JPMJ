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

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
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
    const off = await page.evaluate(() => document.querySelector('[data-bind="offmap"]').textContent);
    check("While positions load: the off-map list says why", /Loading positions/.test(off), off.slice(0, 80));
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
    const loc = await page.evaluate(() => [...document.querySelectorAll(".pw-fresh dt")].map((d) => d.textContent + "=" + d.nextElementSibling.textContent).join(", "));
    const kinds = new Set(Object.values(r.drawn).filter((d) => d.draw).map((d) => d.kind));
    check("Hungary 2026 (locations withheld): no derived state drawn, panel says withheld", r.bad.length === 0 && kinds.size === 1 && kinds.has("unknown") && /Locations=Withheld/.test(loc), `kinds ${[...kinds]}; ${loc}`);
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
    }));
    check("Jump to an unloaded moment: tower values hidden with a loading notice, no cars, loading shown on the controls", during.towerLoading && during.maskShown && during.bodyHidden && during.cars === 0 && during.loadingLabel && during.thumbLoading && during.time.startsWith(moment("gb15").slice(11, 19)), JSON.stringify(during));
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
} finally {
  await browser.close();
}
console.log(`\n${results.length - failures}/${results.length} checks passed`);
if (OUT) fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 1));
process.exit(failures ? 1 : 0);
