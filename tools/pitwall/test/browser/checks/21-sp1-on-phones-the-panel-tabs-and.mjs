// Browser check section P1 (moved unchanged from test/app.check.mjs in Phase 2.0).
// P1: on phones the panel tabs and some of their content are on the first screen, with no sideways overflow
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = 'P1';
export const title = 'on phones the panel tabs and some of their content are on the first screen, with no sideways overflow';
export default async function run({ browser, check, shot }) {
  {
    const out = [];
    let ok = true;
    for (const dev of ["iPhone SE", "iPhone 13", "Pixel 7"]) {
      for (const [id, m] of [["11326", "gb12"], ["11295", "mc01"]]) {
        const page = await openDev(dev, id, moment(m));
        const r = await page.evaluate((sw) => {
          const tabs = document.querySelector(".ps-tabs").getBoundingClientRect(), tr = document.querySelector(".pw-transport").getBoundingClientRect(), top = document.querySelector(".pw-top").getBoundingClientRect();
          return { header: Math.round(top.height), tabsBottom: Math.round(tabs.bottom), transportTop: Math.round(tr.top), sideways: new Function("return (" + sw + ")()")() };
        }, sideways.toString());
        const room = r.transportTop - r.tabsBottom;
        const good = r.tabsBottom <= r.transportTop && room >= 24 && r.header <= 100 && !r.sideways && page.errors.length === 0;
        if (!good) ok = false;
        out.push(`${dev} ${id}: header ${r.header}, tabs end ${r.tabsBottom}, ${room}px of panel before the controls${r.sideways ? ", SIDEWAYS" : ""}${good ? "" : " FAIL"}`);
        if (dev === "iPhone 13") await shot(page, `10-p1-${id}-iphone13.png`);
        await page.done();
      }
    }
    check("P1 phones (iPhone SE, iPhone 13, Pixel 7; race and qualifying): compact header, panel tabs and content on the first screen, no sideways overflow", ok, out.join(" | "));
  }
}
