// Browser check section 9 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 9. layouts ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '9';
export const title = 'layouts';
export default async function run({ browser, check, shot }) {
  for (const [name, vp] of [["desktop-1920", { width: 1920, height: 1080 }], ["laptop-1280", { width: 1280, height: 720 }], ["tablet-834", { width: 834, height: 1112 }], ["phone-390", { width: 390, height: 844 }]]) {
    const page = await open(browser, "11326", "&t=" + moment("gb12"), vp);
    await jump(page, iso(moment("gb12")));
    const r = await compare(page, "11326");
    const m = await page.evaluate(() => {
      const map = document.querySelector(".pw-mapwrap").getBoundingClientRect();
      return { overflowX: document.documentElement.scrollWidth > innerWidth + 1, mapW: Math.round(map.width), mapH: Math.round(map.height), share: (map.width * map.height) / (innerWidth * innerHeight) };
    });
    check(`Layout ${name}: no sideways scroll, map is the main element, page equals engine`, !m.overflowX && m.mapH >= 280 && r.bad.length === 0, `map ${m.mapW}×${m.mapH} (${Math.round(m.share * 100)}% of the first screen)${m.overflowX ? "; SIDEWAYS SCROLL" : ""}${r.bad.length ? "; " + r.bad.slice(0, 3).join("; ") : ""}`);
    await shot(page, `9-layout-${name}.png`);
    await page.close();
  }
}
