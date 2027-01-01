// Browser check section 8 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 8. a session whose locations were withheld: Hungary 2026 ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '8';
export const title = 'a session whose locations were withheld: Hungary 2026';
export default async function run({ browser, check, shot }) {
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
}
