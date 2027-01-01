// Browser check section 6 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 6. loading: no car is drawn from a moment that is not loaded ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '6';
export const title = 'loading: no car is drawn from a moment that is not loaded';
export default async function run({ browser, check, shot }) {
  {
    const id = "11326";
    const page = await open(browser, id, "&t=" + moment("gb07"));
    await page.route("**/pack/11326/pos/**", async (route) => { await new Promise((res) => setTimeout(res, 2500)); route.continue(); });
    const T = iso(moment("gb14"));
    await page.evaluate((t) => window.__pw.jump(t), T);
    await page.waitForTimeout(700);
    const during = await page.evaluate(() => ({ drawn: window.__pw.drawn(), status: document.querySelector('[data-bind="map-status"]').textContent, hidden: document.querySelector('[data-bind="map-status"]').hidden, T: window.__pw.last && window.__pw.last.T, pos: document.querySelector(".pw").dataset.positions }));
    const shown = Object.values(during.drawn).filter((d) => d.shown).length;
    check("While positions load: no car on the map, a loading notice shown", shown === 0 && !during.hidden && /load/i.test(during.status), `${shown} shown; notice "${during.status}"; positions ${during.pos}`);
    await page.evaluate(() => window.__pw.tab("session"));
    await page.waitForTimeout(100);
    const off = await page.evaluate(() => { const e = document.querySelector('[data-k="off"]'); const st = Object.fromEntries(window.__pw.side().session)["Data at this moment"].find(([k]) => k === "Car positions"); return (e ? e.textContent : "(no list)") + " | " + (st ? st[1] : ""); });
    check("While positions load: the session panel lists every car as loading and says positions are loading", /Loading positions/.test(off) && /\| Loading$/.test(off), off.slice(0, 80) + "…" + off.slice(-20));
    await page.evaluate(() => window.__pw.tab("rc"));
    await shot(page, "6-loading.png");
    await page.waitForFunction((t) => window.__pw.ready && window.__pw.last.T === t, T, { timeout: 30000 });
    const r = await compare(page, id);
    check("After loading: page equals engine", r.bad.length === 0, r.bad.slice(0, 3).join("; "));
    await page.unroute("**/pack/11326/pos/**");
    await page.close();
  }
}
