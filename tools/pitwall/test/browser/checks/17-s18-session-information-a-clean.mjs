// Browser check section 18 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 18. session information: a clean session and one with withheld locations ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '18';
export const title = 'session information: a clean session and one with withheld locations';
export default async function run({ browser, check, shot }) {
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
}
