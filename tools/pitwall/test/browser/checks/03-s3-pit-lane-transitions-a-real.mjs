// Browser check section 3 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 3. pit-lane transitions: a real stop, stepped through every 0.5 s ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '3';
export const title = 'pit-lane transitions: a real stop, stepped through every 0.5 s';
export default async function run({ browser, check, shot }) {
  {
    const id = "11326";
    const end = await truth(id, iso(moment("gb21")));
    const stops = end.tower.flatMap((r) => r.pits.history.map((p) => ({ driver: r.driver, code: r.code, ...p }))).filter((p) => p.entry_t && p.exit_t).sort((a, b) => a.entry_t - b.entry_t);
    const page = await open(browser, id, "&t=" + moment("gb07"));
    const picks = [stops[0], stops[Math.floor(stops.length / 2)], stops[stops.length - 1]];
    for (const st of picks) {
      const seq = [], bad = [];
      for (let T = st.entry_t - 14000; T <= st.exit_t + 14000; T += 500) {
        await jump(page, T);
        const r = await compare(page, id);
        bad.push(...r.bad);
        const g = r.drawn[st.driver];
        const k = g.draw ? g.kind : "hidden";
        if (seq[seq.length - 1] !== k) seq.push(k);
      }
      const want = ["on_track", "pit_lane", "pit_stop", "pit_lane", "on_track"];
      check(`Pit stop ${st.code} at ${new Date(st.entry_t).toISOString().slice(11, 19)}: map shows ${want.join(" → ")}`, JSON.stringify(seq) === JSON.stringify(want) && bad.length === 0, `seen ${seq.join(" → ")}${bad.length ? "; " + bad.slice(0, 2).join("; ") : ""}`);
    }
    // a screenshot mid-stop, zoomed on the pit lane, with the car selected
    const st = picks[1];
    await page.evaluate((d) => { window.__pw.view("pit"); window.__pw.select(d); }, st.driver);
    await jump(page, Math.round((st.entry_t + st.exit_t) / 2));
    await shot(page, "3-pit-stop-pitlane-view.png");
    await page.close();
  }
}
