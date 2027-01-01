// Browser check section 5 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 5. qualifying red flag with cars held in the pit lane: Monaco 2026 Q ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '5';
export const title = 'qualifying red flag with cars held in the pit lane: Monaco 2026 Q';
export default async function run({ browser, check, shot }) {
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
}
