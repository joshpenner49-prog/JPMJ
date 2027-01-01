// Browser check section 14 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 14. red flag and qualifying in the tower ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '14';
export const title = 'red flag and qualifying in the tower';
export default async function run({ browser, check, shot }) {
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
}
