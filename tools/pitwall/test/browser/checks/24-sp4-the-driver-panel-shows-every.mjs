// Browser check section P4 (moved unchanged from test/app.check.mjs in Phase 2.0).
// P4: the driver panel shows every driver's full name (wraps, never cut off) on tablets, laptops and small phones
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = 'P4';
export const title = "the driver panel shows every driver's full name (wraps, never cut off) on tablets, laptops and small phones";
export default async function run({ browser, check, shot }) {
  {
    const out = [];
    let ok = true;
    for (const dev of [{ width: 1180, height: 820 }, { width: 1024, height: 768 }, "iPad Mini", "iPhone SE"]) {
      for (const [id, m] of [["11326", "gb10"], ["9636", "sp01"]]) {
        const page = await openDev(dev, id, moment(m));
        const drivers = await page.evaluate(() => window.__pw.last.snapshot.tower.map((r) => r.driver));
        const bad = [];
        let two = 0;
        for (const d of drivers) {
          await page.evaluate((x) => window.__pw.select(x), d);
          await page.waitForTimeout(40);
          const r = await page.evaluate(() => {
            const n = document.querySelector(".pd-name"), tm = document.querySelector(".pd-team"), lh = parseFloat(getComputedStyle(n).lineHeight);
            return { name: n.textContent, clip: n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + lh / 2 || tm.scrollWidth > tm.clientWidth + 1, lines: Math.round((n.clientHeight - 2) / lh) };
          });
          if (r.clip) bad.push(r.name);
          if (r.lines > 1) two++;
        }
        if (bad.length) ok = false;
        out.push(`${typeof dev === "string" ? dev : dev.width + "×" + dev.height} ${id}: ${drivers.length} names, ${two} on two lines${bad.length ? ", CLIPPED " + bad.join(", ") : ""}`);
        await page.done();
      }
    }
    check("P4 driver panel names (tablet, laptop, iPad Mini, iPhone SE; every driver of two sessions): no name or team line cut off", ok, out.join(" | "));
  }
}
