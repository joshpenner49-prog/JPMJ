#!/usr/bin/env node
// JP Pit Wall visual regression: capture a fixed set of screenshots of the command centre.
//   node test/visual/shots.mjs <outdir> [--only name,name]      (server at PITWALL_URL, default 127.0.0.1:8770)
// Every shot is at a fixed replay moment, paused, after fonts and label placement have settled, at
// deviceScaleFactor 1, so two captures of unchanged code are pixel-identical (compare.mjs checks).
// Moments come from the private data/reference/moments.json (real event times are OpenF1-derived).
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.PITWALL_URL || "http://127.0.0.1:8770";
const MOMENTS = JSON.parse(fs.readFileSync(path.join(HERE, "..", "..", "data", "reference", "moments.json"), "utf8"));
const out = process.argv[2];
if (!out) throw new Error("usage: shots.mjs <outdir>");
fs.mkdirSync(out, { recursive: true });

// [name, device or viewport, session, moment, panels (true open, false closed, null default), tab]
const RACE = ["11326", "gb12"], QUALI = ["11295", "mc01"], RACE2 = ["9636", "sp01"];
export const SHOTS = [
  ["phone-320", { width: 320, height: 700, isMobile: true, hasTouch: true }, ...RACE, null, null],
  ["phone-se", "iPhone SE", ...RACE, null, null],
  ["phone-13", "iPhone 13", ...RACE, null, null],
  ["phone-13-quali", "iPhone 13", ...QUALI, null, null],
  ["pixel-7", "Pixel 7", ...RACE, null, null],
  ["tablet-ipad-mini", "iPad Mini", ...RACE, null, null],
  ["tablet-834-open", { width: 834, height: 1112 }, ...RACE, true, null],
  ["laptop-1024-open", { width: 1024, height: 768 }, ...RACE, true, null],
  ["laptop-1024-closed", { width: 1024, height: 768 }, ...RACE, false, null],
  ["laptop-1280-open", { width: 1280, height: 800 }, ...RACE, true, null],
  ["laptop-1280-closed", { width: 1280, height: 800 }, ...RACE, false, null],
  ["laptop-1280-open-quali", { width: 1280, height: 800 }, ...QUALI, true, null],
  ["laptop-1280-closed-quali", { width: 1280, height: 800 }, ...QUALI, false, null],
  ["desktop-1600-open", { width: 1600, height: 900 }, ...RACE, true, null],
  ["desktop-1600-closed", { width: 1600, height: 900 }, ...RACE, false, null],
  ["desktop-1600-open-quali", { width: 1600, height: 900 }, ...QUALI, true, null],
  ["desktop-1920", { width: 1920, height: 1080 }, ...RACE, null, null],
  ["desktop-1920-quali", { width: 1920, height: 1080 }, ...QUALI, null, null],
  ["desktop-1920-race2", { width: 1920, height: 1080 }, ...RACE2, null, null],
  ["wide-2560", { width: 2560, height: 1440 }, ...RACE, null, null],
  ["wide-2560-quali", { width: 2560, height: 1440 }, ...QUALI, null, null],
];

const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1].split(",") : null;
const browser = await chromium.launch();
const log = [];
try {
  for (const [name, dev, id, m, panels] of SHOTS) {
    if (only && !only.includes(name)) continue;
    const opts = typeof dev === "string" ? { ...devices[dev] } : { viewport: { width: dev.width, height: dev.height }, isMobile: !!dev.isMobile, hasTouch: !!dev.hasTouch };
    opts.deviceScaleFactor = 1;
    const ctx = await browser.newContext({ ...opts, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    // panels open through the URL (applied at boot, before the first draw), never by a later click:
    // map labels keep their slot while uncovered, so resizing the map after a first placement would
    // make the result depend on timing
    await page.goto(`${BASE}/?session=${id}&t=${MOMENTS[m]}${panels ? "&info=1" : ""}`);
    await page.waitForFunction(() => window.__pw && window.__pw.ready && window.__pw.last && window.__pw.last.snapshot, null, { timeout: 30000 });
    const side = await page.evaluate(() => document.querySelector(".pw").dataset.side || "");
    if (panels === true && side !== "open") throw new Error(`${name}: panels not open`);
    if (panels === false && side === "open") throw new Error(`${name}: panels open by default`);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(600); // label placement (100 ms throttle, trailing pass) and layout settle
    const grid = await page.evaluate(() => { const r = document.querySelector(".tw-row"); return r ? getComputedStyle(r).gridTemplateColumns : null; });
    // where things are (page coordinates, for classifying any difference) and the map tags' slots
    const layout = await page.evaluate(() => {
      const box = (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.floor(r.left + scrollX), Math.floor(r.top + scrollY), Math.ceil(r.right + scrollX), Math.ceil(r.bottom + scrollY)]; };
      const tags = [...document.querySelectorAll("g.car")].map((g) => { const t = g.querySelector("g.tag"); return `${g.dataset.driver}:${t && t.style.display !== "none" ? t.getAttribute("transform") : "hidden"}`; }).sort();
      return { tower: box(".pw-tower"), badge: box(".pw-mode"), map: box(".pw-mapwrap"), side: box(".pw-side"), transport: box(".pw-transport"), header: box(".pw-top"), flag: box(".pw-flag"), tags };
    });
    await page.screenshot({ path: path.join(out, name + ".png"), fullPage: true, animations: "disabled", caret: "hide" });
    log.push({ name, id, moment: m, panels, side, grid, layout, errors });
    await ctx.close();
  }
} finally { await browser.close(); }
fs.writeFileSync(path.join(out, "shots.json"), JSON.stringify(log, null, 1));
console.log(`${log.length} screenshots in ${out}; page errors: ${log.reduce((n, l) => n + l.errors.length, 0)}`);
