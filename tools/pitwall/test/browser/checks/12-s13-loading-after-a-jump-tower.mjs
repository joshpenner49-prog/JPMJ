// Browser check section 13 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 13. loading after a jump: tower and map wait, never show the old moment ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '13';
export const title = 'loading after a jump: tower and map wait, never show the old moment';
export default async function run({ browser, check, shot }) {
  {
    const id = "11326";
    const page = await open(browser, id, "&t=" + moment("gb07"));
    await page.route("**/pack/11326/core/**", async (route) => { await new Promise((res) => setTimeout(res, 2500)); route.continue(); });
    await page.route("**/pack/11326/kf/**", async (route) => { await new Promise((res) => setTimeout(res, 2500)); route.continue(); });
    const T = iso(moment("gb15"));
    await page.evaluate((t) => window.__pw.jump(t), T);
    await page.waitForTimeout(600);
    const during = await page.evaluate(() => ({
      towerLoading: document.querySelector(".pw-tower").classList.contains("is-loading"),
      mask: document.querySelector(".tw-mask").textContent, maskShown: !document.querySelector(".tw-mask").hidden,
      bodyHidden: getComputedStyle(document.querySelector(".tw-body")).visibility === "hidden",
      cars: Object.values(window.__pw.drawn()).filter((d) => d.shown).length,
      loadingLabel: !document.querySelector('[data-bind="loading"]').hidden,
      thumbLoading: document.querySelector(".tl-track").classList.contains("is-loading"),
      time: document.querySelector('[data-bind="time"]').textContent,
      header: ["flag", "lap", "clock", "flag-sub"].map((k) => document.querySelector(`[data-bind="${k}"]`).textContent),
      flagState: document.querySelector('[data-bind="flag"]').dataset.flag,
    }));
    check("Jump to an unloaded moment: tower values hidden with a loading notice, no cars, loading shown on the controls", during.towerLoading && during.maskShown && during.bodyHidden && during.cars === 0 && during.loadingLabel && during.thumbLoading && during.time.startsWith(moment("gb15").slice(11, 19)), JSON.stringify(during));
    check("Jump to an unloaded moment: the header's flag, lap and clock wait too (never the previous moment's)", JSON.stringify(during.header) === JSON.stringify(["–", "–", "–", ""]) && during.flagState === "none", JSON.stringify(during.header));
    await shot(page, "13-loading-after-jump.png");
    await page.waitForFunction((t) => window.__pw.ready && window.__pw.last.T === t && window.__pw.last.snapshot, T, { timeout: 30000 });
    const r = await compare(page, id);
    check("Once loaded: map, tower and header equal the engine", r.bad.length === 0, r.bad.slice(0, 3).join("; "));
    await page.unrouteAll();
    await page.close();
  }
}
