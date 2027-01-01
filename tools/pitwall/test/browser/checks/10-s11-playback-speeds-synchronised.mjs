// Browser check section 11 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 11. playback speeds: synchronised, and no file downloaded twice ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '11';
export const title = 'playback speeds: synchronised, and no file downloaded twice';
export default async function run({ browser, check, shot }) {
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
}
