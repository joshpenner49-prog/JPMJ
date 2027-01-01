// Browser check section 20 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 20. panel layouts: beside the map on laptops, tabs on phones ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '20';
export const title = 'panel layouts: beside the map on laptops, tabs on phones';
export default async function run({ browser, check, shot }) {
  {
    const out = [];
    for (const [name, vp] of [["1600", { width: 1600, height: 900 }], ["1280", { width: 1280, height: 720 }]]) {
      const page = await open(browser, "11326", "&t=" + moment("gb13") + "&sel=12", vp);
      await jump(page, iso(moment("gb13")));
      const r = await both(page, "11326");
      const m = await page.evaluate(() => { const map = document.querySelector(".pw-mapwrap").getBoundingClientRect(), side = document.querySelector(".pw-side").getBoundingClientRect(); return { mapRight: Math.round(map.right), sideLeft: Math.round(side.left), sideW: Math.round(side.width), overflowX: document.documentElement.scrollWidth > innerWidth + 1 }; });
      out.push(`${name}: ${JSON.stringify(m)}`);
      if (!(m.mapRight <= m.sideLeft + 1 && m.sideW >= 320 && !m.overflowX && r.bad.length === 0)) out.push(`FAIL ${name} ${r.bad.slice(0, 2).join("; ")}`);
      await shot(page, `20-panels-${name}.png`);
      await page.close();
    }
    check("Laptops (1600, 1280): selecting a car opens the panels beside the map, never over it; no sideways scroll; values equal the engine", !out.some((x) => x.startsWith("FAIL")), out.join(" | "));
    const ph = await open(browser, "11326", "&t=" + moment("gb13"), { width: 390, height: 844 });
    await jump(ph, iso(moment("gb13")));
    const t0 = await ph.evaluate(() => ({ tab: window.__pw.side().tab, tower: getComputedStyle(document.querySelector(".pw-tower")).display }));
    await ph.locator('.tw-row[data-driver="12"]').click();
    await ph.waitForTimeout(150);
    const r = await both(ph, "11326");
    const t1 = await ph.evaluate(() => ({ tab: window.__pw.side().tab, tower: getComputedStyle(document.querySelector(".pw-tower")).display, overflowX: document.documentElement.scrollWidth > innerWidth + 1 }));
    await shot(ph, "20-phone-driver.png");
    await ph.locator('[data-tab="rc"]').click();
    await ph.waitForTimeout(100);
    const r2 = await compareSide(ph, "11326");
    await ph.locator('[data-tab="timing"]').click();
    const t2 = await ph.evaluate(() => getComputedStyle(document.querySelector(".pw-tower")).display);
    check("Phone: tabs under the map; tapping a driver in the timing list opens their panel; race control and timing one tap away; values equal the engine", t0.tab === "timing" && t0.tower !== "none" && t1.tab === "driver" && t1.tower === "none" && !t1.overflowX && t2 !== "none" && r.bad.length === 0 && r2.bad.length === 0, `${JSON.stringify([t0, t1, t2])}; ${[...r.bad, ...r2.bad].slice(0, 2).join("; ")}`);
    await ph.close();
  }
}
