// Browser check section 12 (moved unchanged from test/app.check.mjs in Phase 2.0).
// ---------- 12. timeline: click, drag, keyboard; everything updates together ----------
import { fs, path, devices, BASE, carView, towerCells, driverModel, rcModel, sessionModel, engine, truth, rotFor, compare, compareSide, both, open, jump, iso, moment, openDev, sideways } from "../lib.mjs";

export const section = '12';
export const title = 'timeline: click, drag, keyboard; everything updates together';
export default async function run({ browser, check, shot }) {
  {
    const id = "11326";
    const page = await open(browser, id, "&t=" + moment("gb09"));
    const box = await page.locator(".tl-track").boundingBox();
    const span = await page.evaluate(() => window.__pw.span());
    const bad = [];
    for (const f of [0.82, 0.35, 0.6, 0.12]) {
      await page.mouse.click(box.x + box.width * f, box.y + box.height / 2);
      await page.waitForFunction(() => window.__pw.ready && window.__pw.last.snapshot, null, { timeout: 30000 });
      const r = await compare(page, id);
      const want = span.from + f * (span.to - span.from);
      if (Math.abs(r.T - want) > (span.to - span.from) / box.width * 2) bad.push(`click at ${f}: T ${new Date(r.T).toISOString()}`);
      bad.push(...r.bad);
    }
    // drag across a large part of the race, then let go
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) { await page.mouse.move(box.x + box.width * (0.3 + i * 0.025), box.y + box.height / 2); await page.waitForTimeout(30); }
    await page.mouse.up();
    await page.waitForFunction(() => window.__pw.ready && window.__pw.last.snapshot, null, { timeout: 30000 });
    bad.push(...(await compare(page, id)).bad);
    // keyboard: arrows and space
    const Tk = await page.evaluate(() => window.__pw.T);
    await page.keyboard.press("ArrowLeft");
    await page.waitForFunction((t) => window.__pw.ready && window.__pw.last.T === t - 10000, Tk, { timeout: 30000 });
    bad.push(...(await compare(page, id)).bad);
    await page.keyboard.press("Shift+ArrowRight");
    await page.waitForFunction((t) => window.__pw.ready && window.__pw.last.T === t + 50000, Tk, { timeout: 30000 });
    bad.push(...(await compare(page, id)).bad);
    // the timeline marks nothing later than the moment shown
    const marks = await page.evaluate(() => { const th = parseFloat(document.querySelector(".tl-thumb").style.left); return [...document.querySelectorAll(".tl-marks > *")].map((m) => [m.className, parseFloat(m.style.left), th]); });
    const future = marks.filter(([, l, th]) => l > th + 0.01);
    check("Timeline: clicks, a drag and the keyboard move map, tower, header and clock together, all equal to the engine", bad.length === 0, bad.slice(0, 3).join("; "));
    check("Timeline marks only what is known by the moment shown (no future red flags or finish)", future.length === 0, `${marks.length} marks; ${future.map((m) => m[0]).join(",")}`);
    await page.close();
  }
}
