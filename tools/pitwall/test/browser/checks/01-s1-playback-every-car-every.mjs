// Browser check section 1 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 1. playback: every car, every sampled frame, equals the engine ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '1';
export const title = 'playback: every car, every sampled frame, equals the engine';
export default async function run({ browser, check, shot }) {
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
}
