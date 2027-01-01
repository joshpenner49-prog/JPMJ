// Browser check section 16 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 16. driver panel through a pit stop, a retirement and the finish ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '16';
export const title = 'driver panel through a pit stop, a retirement and the finish';
export default async function run({ browser, check, shot }) {
  {
    const id = "11326";
    const end = await truth(id, iso(moment("gb21")));
    const st = end.tower.flatMap((row) => row.pits.history.map((p) => ({ driver: row.driver, code: row.code, ...p }))).find((p) => p.entry_t && p.exit_t && p.entry_t > iso(moment("gb11")));
    const page = await open(browser, id, `&t=${st.entry_t - 5000}&sel=${st.driver}`, { width: 1920, height: 1080 });
    const bad = [];
    const seen = [];
    for (const t of [st.entry_t - 5000, Math.round((st.entry_t + st.exit_t) / 2), st.exit_t + 3000]) {
      await jump(page, t);
      const r = await both(page, id);
      bad.push(...r.bad);
      seen.push([r.side.driver.fields.status, r.side.driver.pits.length, r.side.driver.fields.pits_note || ""]);
    }
    const okStop = seen[1][0] === "In the pits" && seen[1][2] === "In the pit lane now" && seen[2][1] === seen[0][1] + 1 && seen[1][1] === seen[0][1];
    check(`Pit stop in the driver panel (${st.code}): in the pits during the stop; the stop is listed only once the car has left the pit lane; all values equal the engine`, okStop && bad.length === 0, `${JSON.stringify(seen)}; ${bad.slice(0, 3).join("; ")}`);
    // retirement and finish
    const fin = await truth(id, iso(moment("gb20")));
    const winner = fin.tower[0], ret = fin.tower.find((x) => x.status === "retired");
    const res = [];
    for (const d of [winner.driver, ret.driver]) {
      await page.evaluate((x) => window.__pw.select(x), d);
      await jump(page, iso(moment("gb20")));
      const r = await both(page, id);
      bad.push(...r.bad);
      res.push(await page.evaluate(() => [...document.querySelectorAll(".pd-result dd")].map((e) => e.textContent).join(" / ")));
      if (d === winner.driver) await shot(page, "16-driver-winner.png");
    }
    check(`Finish: the winner's panel shows the official result, a retired car's shows DNF (${winner.code}, ${ret.code}); all values equal the engine`, /^P1 \/ Classified \/ Winner/.test(res[0]) && /Did not finish/.test(res[1]) && bad.length === 0, `${res.join(" | ")}; ${bad.slice(0, 2).join("; ")}`);
    await page.close();
  }
}
