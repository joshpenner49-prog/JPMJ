// Browser check section 10 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 10. timing tower through the race (1D) ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '10';
export const title = 'timing tower through the race (1D)';
export default async function run({ browser, check, shot }) {
  {
    const id = "11326";
    const page = await open(browser, id, "&t=" + moment("gb01"));
    const bad = [], seen = { stale: 0, pit: 0, out: 0, ret: 0, fin: 0, dnf: 0, lapped: 0, pb: 0, sb: 0, pending: 0 };
    const moments = ["gb01", "gb03", "gb25", "gb26", "gb24", "gb27", "gb13", "gb28", "gb29", "gb18", "gb30", "gb31", "gb20", "gb32"];
    for (const m of moments) {
      await jump(page, iso(moment(m)));
      const r = await compare(page, id);
      bad.push(...r.bad.map((b) => `${m} ${b}`));
      for (const t of r.tower) {
        if (t.bv === "stale") seen.stale++;
        if (t.st === "PIT") seen.pit++;
        if (t.st === "OUT") seen.out++;
        if (t.st === "RET") seen.ret++;
        if (t.st === "FIN") seen.fin++;
        if (t.b === "DNF") seen.dnf++;
        if (/LAP/.test(t.b)) seen.lapped++;
        if (t.sv.includes("pb") || t.lastv === "pb") seen.pb++;
        if (t.sv.includes("sb") || t.lastv === "sb") seen.sb++;
        if (t.sv.includes("pending")) seen.pending++;
      }
    }
    check(`Tower at ${moments.length} moments from before the start to after the finish: every cell equals the engine`, bad.length === 0, bad.slice(0, 4).join("; "));
    check("Tower states covered: pit, out lap, retired, finished, DNF, lapped, stale gaps, best marks, pending sectors", Object.values(seen).every((v) => v > 0), JSON.stringify(seen));
    await jump(page, iso(moment("gb20")));
    const r = await compare(page, id);
    check("Finish: chequered flag in the header, official result in the tower", /chequered/i.test(r.flag) && r.tower[0].b === "WINNER", `flag "${r.flag}", P1 gap cell "${r.tower[0].b}"`);
    await shot(page, "10-finish.png");
    // a pit stop in the tower: PIT during the transit, then the stop count goes up
    const end = await truth(id, iso(moment("gb21")));
    const st = end.tower.flatMap((row) => row.pits.history.map((p) => ({ driver: row.driver, code: row.code, ...p }))).find((p) => p.entry_t && p.exit_t && p.entry_t > iso(moment("gb11")));
    await jump(page, st.entry_t - 5000); const before = (await compare(page, id)).tower.find((t) => t.driver === st.driver);
    await jump(page, Math.round((st.entry_t + st.exit_t) / 2)); const during = (await compare(page, id)).tower.find((t) => t.driver === st.driver);
    await jump(page, st.exit_t + 5000); const after = (await compare(page, id)).tower.find((t) => t.driver === st.driver);
    check(`Pit stop in the tower (${st.code}): PIT while in the pit lane, count ${before.pit || 0} → ${after.pit}`, during.st === "PIT" && before.st !== "PIT" && Number(after.pit) === Number(before.pit || 0) + 1, `before "${before.st}", during "${during.st}", after "${after.st}"`);
    await page.close();
  }
}
