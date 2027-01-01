// Renders jp-letters.png (white J and P from img/insignia.svg) for the halo decal and cards.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 760, height: 688 } });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="27 28 52 47" width="760" height="688">
  <path d="M41 30 H50 V61 Q50 73 39.5 73 Q29 73 29 62 V59 H37.5 V61 Q37.5 64.5 39.5 64.5 Q41 64.5 41 61 Z" fill="#fff"/>
  <path fill-rule="evenodd" d="M53 30 H66 Q76.5 30 76.5 41.5 Q76.5 53 66 53 H62 V73 H53 Z M62 37.5 H65 Q68.5 37.5 68.5 41.5 Q68.5 45.5 65 45.5 H62 Z" fill="#fff"/></svg>`;
  await p.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  await p.screenshot({ path: __dirname + '/jp-letters.png', omitBackground: true }); await b.close();
})();
