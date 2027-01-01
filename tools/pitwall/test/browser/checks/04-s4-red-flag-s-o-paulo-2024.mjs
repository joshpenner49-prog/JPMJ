// Browser check section 4 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 4. red flag: São Paulo 2024 ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '4';
export const title = 'red flag: São Paulo 2024';
export default async function run({ browser, check, shot }) {
  {
    const id = "9636";
    const T = iso(moment("sp10"));
    const page = await open(browser, id, `&t=${T}`);
    await jump(page, T);
    const r = await compare(page, id);
    const banner = await page.evaluate(() => { const b = document.querySelector('[data-bind="banner"]'); return b.hidden ? null : b.textContent; });
    const flag = await page.evaluate(() => document.querySelector('[data-bind="flag"]').textContent);
    const kinds = {};
    for (const d in r.drawn) if (r.drawn[d].draw) kinds[r.drawn[d].kind] = (kinds[r.drawn[d].kind] || 0) + 1;
    check("Red flag (São Paulo 2024, during the stoppage): page equals engine", r.bad.length === 0, r.bad.slice(0, 3).join("; "));
    check("Red flag: banner and flag shown, no car moving on track", !!banner && /red/i.test(banner) && /red/i.test(flag) && !kinds.on_track, `banner "${banner}", flag "${flag}", drawn ${JSON.stringify(kinds)}`);
    await shot(page, "4-red-flag-circuit.png");
    await page.evaluate(() => window.__pw.view("pit"));
    await page.waitForTimeout(200);
    await shot(page, "4-red-flag-pitlane.png");
    // play through the restart
    await jump(page, iso(moment("sp12")));
    await page.evaluate(() => { window.__pw.view("circuit"); window.__pw.play(4); });
    const bad = [];
    let sawGreen = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 12000) {
      await page.waitForTimeout(400);
      const x = await compare(page, id);
      bad.push(...x.bad);
      if (!x.snap.session.suspended) sawGreen = true;
    }
    check("Red flag: playing out of the stoppage, page equals engine at every check", bad.length === 0 && sawGreen, `${sawGreen ? "session resumed during the check" : "did not reach the resumption"}; ${bad.slice(0, 3).join("; ")}`);
    await page.close();
  }
}
