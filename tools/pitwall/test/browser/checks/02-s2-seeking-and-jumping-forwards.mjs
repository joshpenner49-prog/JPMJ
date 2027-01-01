// Browser check section 2 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 2. seeking and jumping, forwards and backwards, across chunks ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '2';
export const title = 'seeking and jumping, forwards and backwards, across chunks';
export default async function run({ browser, check, shot }) {
  {
    const id = "11326";
    const page = await open(browser, id, "&t=" + moment("gb07"));
    const span = await page.evaluate(() => window.__pw.span());
    let rnd = 12345;
    const next = () => (rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648;
    const targets = [];
    for (let i = 0; i < 30; i++) targets.push(Math.round(span.from + next() * (span.to - span.from)));
    targets.push(iso(moment("gb17")), iso(moment("gb04")), iso(moment("gb05")), iso(moment("gb19")), iso(moment("gb03")));
    const bad = [];
    for (const T of targets) {
      await jump(page, T);
      const r = await compare(page, id);
      bad.push(...r.bad.map((b) => `${new Date(T).toISOString().slice(11, 19)} ${b}`));
    }
    check("35 jumps (random, backwards, forwards, small and large): page equals engine after each", bad.length === 0, bad.slice(0, 4).join("; "));
    await page.close();
  }
}
