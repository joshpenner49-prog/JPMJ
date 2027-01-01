// Browser check section 15 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 15. driver panel: selection from the map, the tower and race control (1E) ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '15';
export const title = 'driver panel: selection from the map, the tower and race control (1E)';
export default async function run({ browser, check, shot }) {
  {
    const id = "11326";
    const page = await open(browser, id, "&t=" + moment("gb10"), { width: 1920, height: 1080 });
    await jump(page, iso(moment("gb10")));
    const bad = [];
    // click a car on the map
    const target = (await truth(id, iso(moment("gb10")))).tower[3];
    const at = await page.evaluate((d) => { const c = document.querySelector(`.car[data-driver="${d}"]`) || [...document.querySelectorAll(".car")].find((g) => g.__d === d); const r = (c || document.body).getBoundingClientRect(); return c ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; }, target.driver);
    if (at) await page.mouse.click(at.x, at.y); else await page.evaluate((d) => window.__pw.select(d), target.driver);
    await page.waitForTimeout(150);
    let r = await both(page, id);
    const viaMap = r.side.tab === "driver" && r.side.driver && r.side.driver.driver === target.driver;
    bad.push(...r.bad);
    // click another row in the tower
    const other = r.snap.tower[0];
    await page.locator(`.tw-row[data-driver="${other.driver}"]`).click();
    await page.waitForTimeout(150);
    r = await both(page, id);
    const viaTower = r.side.driver && r.side.driver.driver === other.driver;
    bad.push(...r.bad);
    // pick a car from a race-control message
    await page.evaluate(() => window.__pw.tab("rc"));
    await page.waitForTimeout(100);
    const chip = page.locator(".rc-list .ps-car").first();
    const chipCar = Number(await chip.getAttribute("data-car"));
    await chip.click();
    await page.waitForTimeout(150);
    r = await both(page, id);
    const viaRc = r.side.tab === "driver" && r.side.driver && r.side.driver.driver === chipCar;
    bad.push(...r.bad);
    // the selection follows the replay: seek back and forward, then play
    for (const m of ["gb07", "gb23", "gb24"]) { await jump(page, iso(moment(m))); bad.push(...(await both(page, id)).bad.map((b) => `${m} ${b}`)); }
    await page.evaluate(() => window.__pw.play(16));
    for (let i = 0; i < 12; i++) { await page.waitForTimeout(300); const x = await both(page, id); bad.push(...x.bad.map((b) => `${new Date(x.T).toISOString().slice(11, 19)} ${b}`)); }
    await page.evaluate(() => window.__pw.pause());
    // Escape clears the selection and returns to the previous tab
    await page.keyboard.press("Escape");
    await page.waitForTimeout(100);
    const after = await page.evaluate(() => ({ sel: window.__pw.selected, tab: window.__pw.side().tab, rows: document.querySelectorAll(".tw-row.is-sel").length }));
    check("Driver panel opens from a map click, a tower row and a race-control car link, and follows seeking and 16× playback: every value equals the engine", viaMap && viaTower && viaRc && bad.length === 0, `${viaMap}/${viaTower}/${viaRc}; ${bad.slice(0, 3).join("; ")}`);
    check("Escape clears the selection everywhere and returns to the previous tab", after.sel === null && after.tab === "rc" && after.rows === 0, JSON.stringify(after));
    await page.close();
  }
}
