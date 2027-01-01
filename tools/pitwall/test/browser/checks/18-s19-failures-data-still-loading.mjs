// Browser check section 19 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 19. failures: data still loading, and positions that fail to load ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '19';
export const title = 'failures: data still loading, and positions that fail to load';
export default async function run({ browser, check, shot }) {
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
}
