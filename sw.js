/* ============================================================
   SERVICE WORKER: offline reading
   Network first for everything on this site, so a new deploy shows up at
   once; the last copy of each page is kept for when there is no signal.
   Pages never opened before fall back to offline.html. Other sites
   (fonts, analytics, Substack) are left alone.
   Bump VERSION to drop old caches.
   ============================================================ */
const VERSION = "jpmj-v19";
const CORE = [
  "./", "index.html", "offline.html", "season-2027.html", "standings.html", "search.html",
  "styles.css", "race-week.css", "season.css", "search.css",
  "script.js", "js/season-hub.js", "js/search.js", "js/precision-mark.js",
  "data/search-index.json", "img/insignia.svg", "manifest.webmanifest",
  "fonts.css", "fonts/dm-serif-display-400-latin.woff2", "fonts/manrope-400-latin.woff2", "fonts/ibm-plex-mono-500-latin.woff2",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(CORE.map((u) => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (/\.(pdf|zip|mp4|webm|mov|m3u8|m4s)$/i.test(url.pathname)) return; // big downloads and video (range requests, stream pieces): straight from the network
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok && res.type === "basic") {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(req, copy));
      }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: req.mode === "navigate" }).then((hit) => {
      if (hit) return hit;
      if (req.mode === "navigate") return caches.match("offline.html");
      return Response.error();
    }))
  );
});
