// Browser check section P2 (moved unchanged from test/app.check.mjs in Phase 2.0).
// P2: laptops and tablets with the panels open drop the columns the driver panel repeats; the standalone tower keeps them all
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = 'P2';
export const title = 'laptops and tablets with the panels open drop the columns the driver panel repeats; the standalone tower keeps them all';
export default async function run({ browser, check, shot }) {
  {
    const out = [];
    let ok = true;
    const cols = (page) => page.evaluate(() => {
      const vis = (row) => [...row.children].filter((c) => getComputedStyle(c).display !== "none");
      const head = vis(document.querySelector(".tw-head")), rows = [...document.querySelectorAll(".tw-row")].slice(0, 5);
      const aligned = rows.every((row) => { const v = vis(row); return v.length === head.length && head.every((c, i) => Math.abs(c.getBoundingClientRect().left - v[i].getBoundingClientRect().left) < 3); });
      const clipped = rows.flatMap((row) => vis(row).filter((c) => c.tagName === "SPAN" && c.scrollWidth > c.clientWidth + 1).map((c) => c.className));
      return { names: head.map((c) => c.className.replace(/^c-/, "").split(" ")[0]), aligned, clipped, side: document.querySelector(".pw").dataset.side || "" };
    });
    const ALL = ["pos", "drv", "st", "a", "b", "lap", "last", "s", "s", "s", "ty", "pit"];
    for (const [vp, id, m, want] of [
      [{ width: 1280, height: 800 }, "11326", "gb12", { open: ["pos", "drv", "st", "b", "last", "ty"], closed: ["pos", "drv", "st", "a", "b", "lap", "last", "ty", "pit"] }],
      [{ width: 1024, height: 768 }, "11295", "mc01", { open: ["pos", "drv", "st", "a", "b", "last", "ty"], closed: ["pos", "drv", "st", "a", "b", "lap", "last", "ty", "pit"] }],
      [{ width: 1600, height: 900 }, "11326", "gb12", { open: ["pos", "drv", "st", "b", "last", "ty"], closed: ALL }],
      [{ width: 1920, height: 1080 }, "11326", "gb12", { open: ALL, closed: null }],
    ]) {
      const page = await openDev(vp, id, moment(m));
      const res = {};
      for (const state of ["closed", "open"]) {
        if (want[state] === null) continue;
        if (state === "open") { await page.evaluate(() => window.__pw.info(true)); await page.waitForTimeout(150); }
        else if (vp.width < 1700) { await page.evaluate(() => window.__pw.info(false)); await page.waitForTimeout(150); }
        const c = await cols(page);
        const good = JSON.stringify(c.names) === JSON.stringify(want[state]) && c.aligned && c.clipped.length === 0;
        if (!good) ok = false;
        res[state] = `${c.names.join(" ")}${c.aligned ? "" : " MISALIGNED"}${c.clipped.length ? " CLIPPED " + c.clipped.join(",") : ""}${good ? "" : " FAIL"}`;
      }
      if (vp.width === 1280) await shot(page, "10-p2-1280-panels-open.png");
      out.push(`${vp.width} ${id} closed [${res.closed || "n/a (panels always open)"}] open [${res.open}]`);
      await page.done();
    }
    check("P2 laptop and tablet (861–1699 px): panels open drops interval (races), lap, sectors and pit from the tower; panels closed and 1700 px+ keep every column; heads align, nothing clipped", ok, out.join(" | "));
  }
}
