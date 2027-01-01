// Site regression check: pages, links, interactive features.
// Usage: python3 -m http.server 8765 (in the repo), then node tools/site_check.js
// Update the race-week and per-race expectations each week.
const pw = require(require('child_process').execSync('npm root -g').toString().trim() + '/playwright');
const U = 'http://localhost:8765/';
const PAGES = ['index.html', 'season-2027.html', 'predict-2027.html', 'search.html', 'ratings-2027.html', 'the-annual.html', 'circuit-guides.html', 'archive.html', 'standings.html', 'drivers.html', 'drivers/1/index.html', 'drivers/12/index.html',
  'verdict.html', 'lightsout.html', 'raceday.html', 'about.html', 'contact.html', 'privacy.html', 'command-centre.html', 'thank-you-2026.html',
  'f1-academy.html', 'f1-academy-drivers.html',
  // the season preview is only published once Josh has written all of it
  ...(require('fs').existsSync(require('path').join(__dirname, '..', 'f1-academy-preview.html')) ? ['f1-academy-preview.html'] : [])];
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { cond ? pass++ : fail++; if (!cond) console.log('FAIL', name, extra || ''); };
(async () => {
  const b = await pw.chromium.launch();
  for (const [w, tag] of [[1280, 'desktop'], [390, 'mobile']]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 900 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('jp-analytics-consent', 'denied'); } catch (e) {} });
    for (const pg of PAGES) {
      const p = await ctx.newPage(); const errs = [];
      p.on('pageerror', e => errs.push(e.message));
      p.on('response', r => { if (r.status() >= 400 && r.url().startsWith(U)) errs.push(r.status() + ' ' + r.url()); });
      await p.goto(U + pg, { waitUntil: 'networkidle' });
      ok(`${tag} ${pg} no errors`, errs.length === 0, errs.join(' | '));
      ok(`${tag} ${pg} no sideways scroll`, !(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
      ok(`${tag} ${pg} race week`, (await p.$eval('html', e => e.dataset.raceWeek)) === 'annual');
      await p.close();
    }
    await ctx.close();
  }
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('jp-analytics-consent', 'denied'); } catch (e) {} });
  const p = await ctx.newPage();
  // festive layer: on, lights drawn, ?festive=off previews without it, and it comes off on its date
  await p.goto(U + 'index.html', { waitUntil: 'networkidle' });
  const fest = await p.$eval('html', e => [e.dataset.festive, e.dataset.festiveUntil]);
  // the layer is optional (tools/set_festive.py on/off): check it only while a page carries it
  const festOn = !!fest[0];
  ok('festive layer ' + (festOn ? 'on until a date' : 'off'), !festOn || /^\d{4}-\d{2}-\d{2}$/.test(fest[1] || ''), fest.join(' '));
  if (festOn) ok('festive lights drawn', (await p.$eval('.masthead', m => getComputedStyle(m, '::before').backgroundImage)).startsWith('url('));
  await p.goto(U + 'index.html?festive=off', { waitUntil: 'networkidle' });
  ok('festive preview off', (await p.$eval('html', e => e.hasAttribute('data-festive'))) === false);
  {
    const c2 = await b.newContext(); await c2.addInitScript(() => { const D = Date; Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(2027, 0, 2, 12); } }; });
    const p2 = await c2.newPage(); await p2.goto(U + 'index.html', { waitUntil: 'load' });
    ok('festive layer comes off on its date', (await p2.$eval('html', e => e.hasAttribute('data-festive'))) === false);
    await c2.close();
  }
  // search engines: the sitemap lists the guides and none of the working files (tools/build_sitemap.py)
  {
    const sm = require('fs').readFileSync(require('path').join(__dirname, '..', 'sitemap.xml'), 'utf8');
    ok('sitemap lists the circuit guides', /circuit-guide-suzuka\.html/.test(sm) && /circuit-guides\.html/.test(sm));
    ok('sitemap leaves out working files', !/\/(tools|merch|promo)\/|search\.html|template/.test(sm));
  }
  // Predict 2027: a Netlify form with every 2027 driver and team, locking at Bahrain FP1
  {
    await p.goto(U + 'predict-2027.html', { waitUntil: 'domcontentloaded' });
    const f = await p.$eval('form[name="predict-2027"]', f => ({ net: f.hasAttribute('data-netlify'), hp: f.getAttribute('netlify-honeypot'),
      fn: (f.querySelector('input[name="form-name"]') || {}).value, wdc: f.querySelectorAll('input[name="wdc"]').length, wcc: f.querySelectorAll('input[name="wcc"]').length }));
    ok('predict form is a Netlify form', f.net && f.hp === 'bot-field' && f.fn === 'predict-2027', JSON.stringify(f));
    ok('predict form has 22 drivers and 11 teams', f.wdc === 22 && f.wcc === 11, f.wdc + '/' + f.wcc);
    ok('predict closes at Bahrain FP1', (await p.getAttribute('[data-pk-deadline]', 'data-pk-deadline')) === '2027-03-12T14:30:00+03:00');
  }
  // every internal link on every page resolves
  const links = new Set();
  for (const pg of PAGES) {
    await p.goto(U + pg, { waitUntil: 'domcontentloaded' });
    for (const h of await p.$$eval('a[href]', as => as.map(a => a.href))) if (h.startsWith(U)) links.add(h.split('#')[0]);
  }
  for (const l of links) { const r = await p.request.get(l); ok('link ' + l.replace(U, ''), r.status() === 200, r.status()); }
  // offline reading (PWA)
  const man = await (await p.request.get(U + 'manifest.webmanifest')).json();
  ok('manifest: name and 3 icons', man.short_name === 'JPMJ' && man.icons.length === 3);
  for (const ic of man.icons) ok('manifest icon ' + ic.src, (await p.request.get(U + ic.src)).status() === 200);
  ok('service worker file', (await p.request.get(U + 'sw.js')).status() === 200 && (await p.request.get(U + 'offline.html')).status() === 200);
  // ratings scaffold (noindex until JP's first scores)
  await p.goto(U + 'ratings-2027.html', { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('.rt-grid tbody tr', { timeout: 5000 }).catch(() => {});
  ok('ratings: 22 driver rows, 24 rounds', (await p.$$eval('.rt-grid tbody tr', e => e.length)) === 22 && (await p.$$eval('.rt-rh', e => e.length)) === 24);
  // printed Annual shop page
  await p.goto(U + 'the-annual.html', { waitUntil: 'domcontentloaded' });
  ok('annual shop: buy box shown', await p.isVisible('.an-buybox'));
  ok('print files kept out of the deploy', !/^annual\//m.test(require('child_process').execSync('git archive HEAD | tar -t', { maxBuffer: 1 << 26 }).toString()));
  // site search
  let fresh = true; try { require('child_process').execSync('python3 tools/build_search_index.py --check', { stdio: 'pipe' }); } catch (e) { fresh = false; }
  ok('search index up to date', fresh);
  await p.goto(U + 'search.html?q=monaco', { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('.sr-item', { timeout: 5000 }).catch(() => {});
  ok('search finds Monaco', (await p.$$eval('.sr-item', e => e.length)) > 2);
  // 2027 season hub
  await p.goto(U + 'season-2027.html', { waitUntil: 'domcontentloaded' });
  ok('hub: 24 rounds + testing', (await p.$$eval('.sh-ev', e => e.length)) === 25);
  ok('hub: 22 drivers linked', (await p.$$eval('.sh-team a', e => e.length)) === 22);
  ok('hub: one round marked next', (await p.$$eval('.sh-ev.is-next', e => e.length)) === 1);
  await p.click('[data-tz="track"]');
  ok('hub: track time shows UTC offset', /UTC\+3/.test(await p.textContent('#ev-bahrain .sh-s-time')));
  await p.click('[data-tz="local"]');
  ok('hub: nav marks the page', (await p.getAttribute('.masthead-nav a[aria-current]', 'href')) === 'season-2027.html');
  // homepage
  await p.goto(U + 'index.html', { waitUntil: 'networkidle' });
  ok('countdown label', /Bahrain GP/.test(await p.textContent('[data-countdown-label]')));
  ok('lead circuit is Yas Marina', /5\.281/.test(await p.textContent('.lead')) && /Yas Marina/.test(await p.textContent('.lead')));
  ok('annual cover shown', await p.isVisible('.annual-cover') && /Season one, in the books/.test(await p.textContent('.annual-cover h1')));
  ok('annual: 23 winners', (await p.$$eval('.an-win', e => e.length)) === 23);
  ok('ticker duplicated for scrolling', await p.$$eval('.ticker-item', e => { const n = e.length / 2, t = e.map(x => x.textContent); return n >= 1 && Number.isInteger(n) && t.slice(0, n).join('|') === t.slice(n).join('|'); }));  // every item, shown twice
  ok('home standings 10 rows', (await p.$$eval('.intel-table tbody tr', e => e.length)) === 10);
  ok('vegas sign hidden', !(await p.isVisible('.vegas-stage')));
  ok('odds board hidden', !(await p.isVisible('.odds-board')));
  ok('no 3D sphere loaded', !(await p.$('.vg3d')));
  await p.click('[data-target="recap-more"]'); ok('recap expands', await p.isVisible('#recap-more'));
  await p.click('[data-target="breaking-more"]'); ok('breaking expands', await p.isVisible('#breaking-more'));
  // standings
  await p.goto(U + 'standings.html', { waitUntil: 'networkidle' });
  ok('standings 25 drivers', (await p.$$eval('#drivers-panel tbody tr', e => e.length)) === 25);
  ok('standings ABU column', /ABU/.test(await p.textContent('#drivers-panel thead')));
  // drivers search + career toggle
  await p.goto(U + 'drivers.html'); await p.fill('#driverSearch', 'ferrari');
  ok('drivers search', (await p.$$eval('.driver-grid-card', c => c.filter(x => getComputedStyle(x).display !== 'none' && !x.classList.contains('hidden')).length)) === 2);
  await p.goto(U + 'drivers/3/index.html', { waitUntil: 'networkidle' });
  await p.click('.stat-toggle button[data-range="career"]');
  ok('career toggle shows figures', (await p.$$eval('.tile-value', t => t.map(x => x.textContent).join(' '))).length > 5);
  // archive
  await p.goto(U + 'archive.html', { waitUntil: 'networkidle' });
  await p.click('#round-23 .race-row-head');
  ok('archive round 23 opens', await p.isVisible('#round-23 .race-detail'));
  // race day page: no download for the upcoming Abu Dhabi edition
  await p.goto(U + 'raceday.html', { waitUntil: 'networkidle' });
  ok('raceday latest is Abu Dhabi', /Abu Dhabi Grand Prix/.test(await p.textContent('.rd-latest')));
  ok('latest download is live', !!(await p.$('.rd-latest a[download]')));
  ok('archive has 3 editions', (await p.$$eval('section[aria-labelledby="rd-archive-h"] .rd-archive li', e => e.length)) === 3);
  ok('19 Annual editions listed', (await p.$$eval('section[aria-labelledby="rd-annual-eds-h"] .rd-archive li', e => e.length)) === 19);
  // lights out game: no jackpot outside Vegas
  await p.goto(U + 'lightsout.html', { waitUntil: 'networkidle' });
  ok('no jackpot outside Vegas', !(await p.$('.pit-jackpot')));
  console.log(`${pass} passed, ${fail} failed`);
  await b.close();
})();
