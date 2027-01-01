// Browser check section P3 (moved unchanged from test/app.check.mjs in Phase 2.0).
// P3: map labels in crowded moments: no tag covers another tag or another car; the selected car's tag always shows
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = 'P3';
export const title = "map labels in crowded moments: no tag covers another tag or another car; the selected car's tag always shows";
export default async function run({ browser, check, shot }) {
  {
    const out = [];
    let ok = true;
    const measure = (page) => page.evaluate(() => {
      const box = (e) => e.getBoundingClientRect();
      const hit = (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
      const cars = [...document.querySelectorAll(".pw-map .car")].filter((g) => g.style.display !== "none");
      const tags = cars.filter((g) => g.querySelector(".tag").style.display !== "none");
      let tt = 0, tc = 0, tl = 0;
      for (let i = 0; i < tags.length; i++) for (let j = i + 1; j < tags.length; j++) if (hit(box(tags[i].querySelector(".tag")), box(tags[j].querySelector(".tag")))) tt++;
      for (const a of tags) for (const c of cars) if (c !== a && hit(box(a.querySelector(".tag")), box(c.querySelector(".dot")))) tc++;
      for (const l of document.querySelectorAll(".trk-corner g:not(.is-covered)")) if (tags.some((a) => hit(box(l), box(a.querySelector(".tag"))))) tl++;
      const sel = document.querySelector(".pw-map .car.is-sel");
      return { cars: cars.length, tags: tags.length, tt, tc, tl, selTag: sel ? sel.querySelector(".tag").style.display !== "none" : null };
    });
    for (const dev of [{ width: 1920, height: 1080 }, { width: 1366, height: 768 }, "iPhone 13"]) {
      for (const [id, m, sel] of [["11326", "gb01", true], ["11326", "gb10", false], ["11295", "mc01", true], ["11342", "hu01", false]]) {
        const page = await openDev(dev, id, moment(m));
        // select the mid-field car of the moment (in a pack), taken from the snapshot itself
        if (sel) { await page.evaluate(() => { const t = window.__pw.last.snapshot.tower; window.__pw.select(t[Math.floor(t.length / 2)].driver); }); await page.waitForTimeout(150); }
        const r = await measure(page);
        const good = r.tt === 0 && r.tc === 0 && r.tl === 0 && (!sel || r.selTag === true) && page.errors.length === 0;
        if (!good) ok = false;
        const name = typeof dev === "string" ? dev : dev.width;
        if (!good || (m === "mc01" && name === 1366)) out.push(`${name} ${m}: ${r.tags}/${r.cars} tags shown, tag/tag ${r.tt}, tag/car ${r.tc}, tag over a label ${r.tl}${sel ? `, selected tag ${r.selTag === null ? "NO CAR SELECTED" : r.selTag ? "shown" : "HIDDEN"}` : ""}${good ? "" : " FAIL"}`);
        if (m === "mc01" && name === 1366) await shot(page, "10-p3-pack-1366.png");
        await page.done();
      }
    }
    check("P3 map labels (three screen sizes, four crowded moments incl. a grid and a red-flag pit queue): no overlaps; the selected car's tag always shown", ok, out.join(" | ") || "all clear");
  }
}
