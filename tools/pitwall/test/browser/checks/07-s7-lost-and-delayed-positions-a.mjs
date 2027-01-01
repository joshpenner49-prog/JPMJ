// Browser check section 7 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 7. lost and delayed positions: a retirement, and the end of the race ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '7';
export const title = 'lost and delayed positions: a retirement, and the end of the race';
export default async function run({ browser, check, shot }) {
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
}
