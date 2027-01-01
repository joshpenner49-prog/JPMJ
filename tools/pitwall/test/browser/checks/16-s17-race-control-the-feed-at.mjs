// Browser check section 17 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 17. race control: the feed at every moment, filters, seeking back, a red flag ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '17';
export const title = 'race control: the feed at every moment, filters, seeking back, a red flag';
export default async function run({ browser, check, shot }) {
  {
    const id = "9636";
    const page = await open(browser, id, "&t=" + moment("sp02") + "&tab=rc", { width: 1920, height: 1080 });
    const bad = [];
    for (const m of ["sp01", "sp03", "sp06", "sp08", "sp11", "sp04", "sp13"]) {
      await jump(page, iso(moment(m)));
      bad.push(...(await both(page, id)).bad.map((b) => `${m} ${b}`));
    }
    // filters
    for (const f of ["track", "stewards", "limits", "blue", "other", "all"]) {
      await page.locator(`.rc-f[data-filter="${f}"]`).click();
      await page.waitForTimeout(80);
      bad.push(...(await compareSide(page, id)).bad.map((b) => `filter ${f}: ${b}`));
    }
    check("Race control (São Paulo 2024): at 7 moments forwards and backwards, and under every filter, the feed equals the engine message for message: text, time, lap, type and cars", bad.length === 0, bad.slice(0, 3).join("; "));
    // the red flag: absent one second before, at the top one second after, with the header in the same frame
    await jump(page, iso(moment("sp06")));
    const before = await page.evaluate(() => window.__pw.side().rc.some((m) => m.msg === "RED FLAG"));
    await jump(page, iso(moment("sp08")));
    const r = await both(page, id);
    // messages published in the same second keep race control's own order (here RED FLAG, then a sector clear)
    const newest = r.side.rc.filter((m) => m.t === r.side.rc[0].t);
    const top = newest.find((m) => m.msg === "RED FLAG");
    check("Red flag message: not shown before it was published, among the newest once it was, marked as a flag published by race control, with the header red in the same frame", !before && top && top.type === "Red flag" && top.src === "provider" && r.side.rc[0].t === moment("sp07").slice(11, 19) && /red/i.test(r.flag), `before ${before}; newest ${JSON.stringify(newest.map((m) => m.msg))}; flag ${r.flag}`);
    await shot(page, "17-race-control-red-flag.png");
    // play through the stoppage at 8x: feed, tower, map and header together
    await jump(page, iso(moment("sp05")));
    await page.evaluate(() => window.__pw.play(8));
    const pb = [];
    for (let i = 0; i < 12; i++) { await page.waitForTimeout(300); const x = await both(page, id); pb.push(...x.bad); }
    await page.evaluate(() => window.__pw.pause());
    check("Playback at 8× across the red flag: race control, tower, map and header equal the engine at every check", pb.length === 0, pb.slice(0, 3).join("; "));
    await page.close();
  }
}
