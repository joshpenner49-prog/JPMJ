// JP Pit Wall 1F performance review harness (needs serve.mjs on 8770 and the private packages).
//   node tools/pitwall/test/perf.check.cjs [load|seek|play|memory]
const { chromium, devices } = require('playwright');
const BASE = 'http://127.0.0.1:8770/';
// Replay moments are kept with the private data (see app.check.mjs): data/reference/moments.json.
const MOMENTS = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'reference', 'moments.json'), 'utf8'));
const moment = (name) => { if (!MOMENTS[name]) throw new Error(`replay moment ${name} missing`); return MOMENTS[name]; };
const DEVICES = [
  ['Desktop 1920x1080', { viewport: { width: 1920, height: 1080 } }, 1, null],
  ['Laptop 1366x768, CPU /2', { viewport: { width: 1366, height: 768 } }, 2, null],
  ['Tablet iPad gen 7, CPU /3', devices['iPad (gen 7)'], 3, null],
  ['Phone Pixel 7, CPU /4', devices['Pixel 7'], 4, null],
];
const SLOW4G = { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 0.75e6 / 8 };
const FAST4G = { offline: false, latency: 60, downloadThroughput: 9e6 / 8, uploadThroughput: 1.5e6 / 8 };
const part = process.argv[2] || 'all';
const q = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
const ms = (x) => `${x.toFixed(1)} ms`;

async function open(b, dev, url, net) {
  const [, opts, thr] = dev;
  const ctx = await b.newContext(opts);
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: thr });
  await cdp.send('Network.enable');
  if (net) await cdp.send('Network.emulateNetworkConditions', net);
  const net_ = { bytes: 0, req: 0, urls: new Map() };
  cdp.on('Network.requestWillBeSent', (e) => net_.urls.set(e.requestId, e.request.url));
  cdp.on('Network.loadingFinished', (e) => { net_.bytes += e.encodedDataLength; net_.req++; });
  const t0 = Date.now();
  await p.goto(BASE + url);
  return { ctx, p, cdp, net: net_, t0 };
}
const ready = (p, timeout = 120000) => p.waitForFunction(() => window.__pw && window.__pw.ready, null, { timeout, polling: 'raf' });

/** Frame intervals and long tasks while fn runs for `secs` of wall time. */
async function frames(p, secs) {
  return p.evaluate((secs) => new Promise((res) => {
    const long = [];
    const po = new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(e.duration); });
    try { po.observe({ type: 'longtask', buffered: false }); } catch {}
    const ts = []; let last = performance.now(); const end = last + secs * 1000;
    const f = (t) => { ts.push(t - last); last = t; if (t < end) requestAnimationFrame(f); else { po.disconnect(); res({ ts, long, T: window.__pw.T }); } };
    requestAnimationFrame(f);
  }), secs);
}

/** CPU profile: inclusive time per app function, as a share of the profiled time. */
function attribute(profile) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const self = new Map();
  const dts = profile.timeDeltas; let total = 0;
  profile.samples.forEach((id, i) => { const d = dts[i] || 0; total += d; self.set(id, (self.get(id) || 0) + d); });
  const incl = new Map(); const selfBy = new Map();
  const key = (n) => { const cf = n.callFrame; const f = (cf.url || '').split('/').pop(); return cf.functionName ? `${cf.functionName} (${f || 'native'})` : `(${cf.url ? f : cf.functionName || 'program'})`; };
  for (const [id, d] of self) {
    const k0 = key(byId.get(id)); selfBy.set(k0, (selfBy.get(k0) || 0) + d);
    const seen = new Set(); let cur = id;
    while (cur !== undefined) { const k = key(byId.get(cur)); if (!seen.has(k)) { seen.add(k); incl.set(k, (incl.get(k) || 0) + d); } cur = parent.get(cur); }
  }
  return { total, incl, selfBy };
}

(async () => {
  const b = await chromium.launch();
  const R = {};

  if (part === 'all' || part === 'load') {
    console.log('\n## Initial load (Silverstone race, cold cache)');
    for (const [dev, net, netName] of [[DEVICES[0], null, 'local'], [DEVICES[1], FAST4G, 'fast 4G'], [DEVICES[2], FAST4G, 'fast 4G'], [DEVICES[3], FAST4G, 'fast 4G'], [DEVICES[3], SLOW4G, 'slow 4G']]) {
      const o = await open(b, dev, '?session=11326&t=' + moment('gb09'), net);
      await o.p.waitForFunction(() => window.__pw && window.__pw.last && window.__pw.last.snapshot, null, { timeout: 180000, polling: 'raf' });
      const first = Date.now() - o.t0;
      await ready(o.p, 180000);
      const full = Date.now() - o.t0;
      const kinds = {}; for (const u of o.net.urls.values()) { const k = /\/pack\/\d+\/(\w+)/.exec(u)?.[1] || (/\.(mjs|css|html|woff2|json)/.exec(u)?.[1] ?? 'other'); kinds[k] = (kinds[k] || 0) + 1; }
      console.log(`${dev[0]}, ${netName}: first frame with data ${first} ms; timing+positions ready ${full} ms; ${o.net.req} requests, ${(o.net.bytes / 1024).toFixed(0)} KiB on the wire; ${JSON.stringify(kinds)}`);
      await o.ctx.close();
    }
  }

  if (part === 'all' || part === 'seek') {
    console.log('\n## Seeking (time from jump to timing and positions ready)');
    for (const dev of [DEVICES[0], DEVICES[3]]) {
      const o = await open(b, dev, '?session=11326&t=' + moment('gb06'), dev === DEVICES[3] ? FAST4G : null);
      await ready(o.p);
      const span = await o.p.evaluate(() => [window.__pw.span?.from, window.__pw.span?.to]);
      const res = await o.p.evaluate(async () => {
        const out = { cold: [], warm: [], back: [] };
        const wait = () => new Promise((r) => { const f = () => (window.__pw.ready ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
        const from = Date.parse(moment('gb06')), to = Date.parse(moment('gb21'));
        const marks = []; for (let i = 0; i < 10; i++) marks.push(from + ((i * 7919) % 10) / 10 * (to - from) + 37000);
        for (const T of marks) { const t = performance.now(); window.__pw.jump(T); await wait(); out.cold.push(performance.now() - t); }
        // warm: within the instant-rewind buffer of the last moment
        const base = window.__pw.T;
        for (let i = 1; i <= 10; i++) { const t = performance.now(); window.__pw.jump(base - i * 9000); await wait(); out.warm.push(performance.now() - t); }
        // repeat of an earlier far moment (in the chunk cache, needs a rebuild)
        for (const T of marks.slice(0, 5)) { const t = performance.now(); window.__pw.jump(T + 5000); await wait(); out.back.push(performance.now() - t); }
        return out;
      });
      for (const k of ['cold', 'warm', 'back']) { const a = res[k].slice().sort((x, y) => x - y); console.log(`${dev[0]}${dev === DEVICES[3] ? ', fast 4G' : ''}: ${k} seek median ${ms(q(a, 0.5))}, worst ${ms(a[a.length - 1])} (n=${a.length})`); }
      await o.ctx.close();
    }
  }

  if (part === 'all' || part === 'play') {
    console.log('\n## Playback at 32x, 20 s per panel (frame intervals; long tasks over 50 ms)');
    for (const dev of DEVICES) {
      for (const tab of ['rc', 'driver', 'session', ...(dev === DEVICES[3] ? ['timing'] : [])]) {
        const o = await open(b, dev, `?session=11326&t=${moment('gb07')}&info=1&tab=${tab}${tab === 'driver' ? '&sel=12' : ''}`);
        await ready(o.p);
        await o.cdp.send('Profiler.enable'); await o.cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await o.cdp.send('Profiler.start');
        await o.p.evaluate(() => window.__pw.play(32));
        const r = await frames(o.p, 20);
        const { profile } = await o.cdp.send('Profiler.stop');
        const a = r.ts.slice(5).sort((x, y) => x - y);
        const fps = 1000 / (a.reduce((s, x) => s + x, 0) / a.length);
        const over = (lim) => a.filter((x) => x > lim).length;
        const at = attribute(profile);
        const pick = ['frame (main.mjs)', 'draw (main.mjs)', 'snapshot (replay.mjs)', 'snapshot (store.mjs)', 'render (map.mjs)', 'render (tower.mjs)', 'render (timeline.mjs)', 'drawSide (main.mjs)', 'renderRc (panels.mjs)', 'renderDriver (panels.mjs)', 'driverModel (driver-model.mjs)', 'renderSession (panels.mjs)', 'sessionModel (session-model.mjs)', '_ingest (replay.mjs)', '_run (replay.mjs)', 'prefetch (replay.mjs)', '(garbage collector)', '(idle)', '(program)'];
        const share = pick.filter((k) => at.incl.has(k) || at.selfBy.has(k)).map((k) => `${k.replace(/ \(.*\)/, '')} ${(100 * ((k.startsWith('(') ? at.selfBy.get(k) : at.incl.get(k)) || 0) / at.total).toFixed(1)}%`);
        console.log(`${dev[0]} [${tab}]: ${fps.toFixed(0)} fps; median ${ms(q(a, 0.5))}, 95th ${ms(q(a, 0.95))}, 99th ${ms(q(a, 0.99))}, worst ${ms(a[a.length - 1])}; frames >20 ms: ${over(20)}/${a.length}, >50 ms: ${over(50)}; long tasks ${r.long.length}${r.long.length ? ` (max ${ms(Math.max(...r.long))})` : ''}`);
        console.log(`   CPU: ${share.join(', ')}`);
        const top = [...at.selfBy.entries()].filter(([k]) => !/^\((idle|program|root)\)/.test(k)).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([k, v]) => `${k} ${(100 * v / at.total).toFixed(1)}%`);
        console.log(`   top self time: ${top.join(', ')}`);
        await o.ctx.close();
      }
    }
  }

  if (part === 'all' || part === 'memory') {
    console.log('\n## Memory over a full race (Silverstone, lights out to chequered flag at 32x, desktop and phone)');
    for (const dev of [DEVICES[0], DEVICES[3]]) {
      const o = await open(b, dev, '?session=11326&t=' + moment('gb02') + '&info=1&tab=rc');
      await ready(o.p);
      await o.cdp.send('Memory.enable').catch(() => {});
      const sample = async () => {
        await o.cdp.send('HeapProfiler.collectGarbage');
        const h = await o.cdp.send('Runtime.getHeapUsage');
        const d = await o.cdp.send('Memory.getDOMCounters');
        const st = await o.p.evaluate(() => ({ T: window.__pw.T, playing: window.__pw.playing, cache: window.__pw.cache ? window.__pw.cache() : null }));
        return { heap: h.usedSize / 1048576, nodes: d.nodes, listeners: d.jsEventListeners, ...st };
      };
      const rows = [await sample()];
      await o.p.evaluate(() => window.__pw.play(32));
      const t0 = Date.now();
      let i = 0;
      while (Date.now() - t0 < 600000) {
        await o.p.waitForTimeout(20000);
        const s = await sample(); rows.push(s); i++;
        if (i % 2 === 0 && dev === DEVICES[0]) await o.p.evaluate(() => { window.__pw.tab(['driver', 'rc', 'session'][Math.floor(Math.random() * 3)]); window.__pw.select([1, 12, 16, 44, 63, 81][Math.floor(Math.random() * 6)]); });
        if (!s.playing) break;
      }
      // a second pass: seek back to the start and play again, so a leak across passes would show
      await o.p.evaluate(() => { window.__pw.jump(Date.parse(moment('gb02'))); window.__pw.play(32); });
      const t1 = Date.now();
      while (Date.now() - t1 < 600000) { await o.p.waitForTimeout(30000); const s = await sample(); rows.push({ ...s, pass: 2 }); if (!s.playing) break; }
      console.log(`${dev[0]}:`);
      for (const r of rows) console.log(`   ${new Date(r.T).toISOString().slice(11, 19)}${r.pass ? ' (2nd pass)' : ''}  heap ${r.heap.toFixed(1)} MiB  DOM nodes ${r.nodes}  listeners ${r.listeners}${r.cache ? `  cache ${JSON.stringify(r.cache)}` : ''}`);
      await o.ctx.close();
    }
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
