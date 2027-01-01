// JP Pit Wall: local development server for the private replay command centre.
//   node tools/pitwall/serve.mjs [port]        then open http://127.0.0.1:8770/?session=11326
//   node tools/pitwall/serve.mjs [port] --release   serve data/release/ (build_release.mjs) the way a
//                                                    static host would: precompressed files, cache rules, 304s
// Binds to 127.0.0.1 only: OpenF1-derived packages are for personal use and must not be served
// to anyone else. Serves JSON compressed, as a normal web host would.
//   /              -> tools/pitwall/app/
//   /pitwall/...   -> tools/pitwall/ (src/, data/pack/)
//   /site/...      -> the site's own fonts and circuit traces only
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const ARGS = process.argv.slice(2);
const RELEASE = ARGS.includes("--release");
const PORT = Number(ARGS.find((a) => /^\d+$/.test(a)) || process.env.PORT || 8770);
const REL_ROOT = path.join(HERE, "data", "release");
const TYPES = { ".html": "text/html; charset=utf-8", ".mjs": "text/javascript", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png" };
const SITE_ALLOWED = [/^fonts\//, /^fonts\.css$/, /^data\/trackmap\/[a-z0-9-]+\.json$/];

function resolveRelease(url) {
  const p = decodeURIComponent(url.split("?")[0]);
  if (p.includes("..") || p.includes("\0")) return null;
  if (p === "/" || p === "/index.html") return path.join(REL_ROOT, "index.html");
  if (!/^\/(app\/[0-9a-f]{12}\/[\w/.-]+|pack\/[\w-]+\/[\w/.-]+\.json)$/.test(p)) return null;
  return path.join(REL_ROOT, p.slice(1));
}
/** Cache rules, as in the release's _headers. */
function cacheFor(p) {
  if (p === "/" || p === "/index.html") return "no-cache";
  if (/^\/pack\/[\w-]+\/index\.json$/.test(p)) return "private, no-cache";
  if (p.startsWith("/pack/")) return "private, max-age=31536000, immutable";
  return "public, max-age=31536000, immutable";
}

function resolve(url) {
  const p = decodeURIComponent(url.split("?")[0]);
  if (p.includes("..")) return null;
  if (p === "/" || p === "") return path.join(HERE, "app", "index.html");
  if (p.startsWith("/pitwall/")) {
    const rel = p.slice("/pitwall/".length);
    if (!/^(src\/[\w.-]+\.mjs|data\/pack\/[\w-]+\/[\w/.-]+\.json)$/.test(rel)) return null;
    return path.join(HERE, rel);
  }
  if (p.startsWith("/site/")) {
    const rel = p.slice("/site/".length);
    return SITE_ALLOWED.some((r) => r.test(rel)) ? path.join(ROOT, rel) : null;
  }
  return path.join(HERE, "app", p.slice(1));
}

// The browser must address this server as itself: refuse any other Host, so a page on another site
// cannot use DNS rebinding to read the private packages through the browser of the person running it.
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const SECURITY = {
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Cross-Origin-Opener-Policy": "same-origin",
  "X-Robots-Tag": "noindex, nofollow",
};
const refuse = (res, code, text) => { res.writeHead(code, { "Content-Type": "text/plain; charset=utf-8", ...SECURITY }); res.end(text); };

const server = http.createServer((req, res) => {
  try {
    if (!HOSTS.has(req.headers.host || "")) return refuse(res, 421, "wrong host");
    if (req.method !== "GET" && req.method !== "HEAD") return refuse(res, 405, "method not allowed");
    let file;
    try { file = (RELEASE ? resolveRelease : resolve)(req.url); } catch { file = null; } // malformed percent-encoding
    if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return refuse(res, 404, "not found");
    if (RELEASE) return sendRelease(req, res, file);
    const ext = path.extname(file);
    const headers = { ...SECURITY, "Content-Type": TYPES[ext] || "application/octet-stream", "Cache-Control": ext === ".json" && file.includes("/pack/") ? "private, max-age=3600" : "no-cache" };
    let body = fs.readFileSync(file);
    if (/\.(json|mjs|js|css|html)$/.test(ext) && /gzip/.test(req.headers["accept-encoding"] || "")) { body = zlib.gzipSync(body, { level: 6 }); headers["Content-Encoding"] = "gzip"; headers["Vary"] = "Accept-Encoding"; }
    headers["Content-Length"] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === "HEAD" ? undefined : body);
  } catch (e) {
    console.error("serve:", e.message);
    if (!res.headersSent) refuse(res, 500, "error"); else res.end();
  }
});
function sendRelease(req, res, file) {
  const ext = path.extname(file);
  const accept = req.headers["accept-encoding"] || "";
  let body = file, enc = null;
  if (/\bbr\b/.test(accept) && fs.existsSync(file + ".br")) { body = file + ".br"; enc = "br"; }
  else if (/\bgzip\b/.test(accept) && fs.existsSync(file + ".gz")) { body = file + ".gz"; enc = "gzip"; }
  const st = fs.statSync(body);
  const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}${enc ? "-" + enc : ""}"`;
  const headers = { ...SECURITY, "Content-Type": TYPES[ext] || "application/octet-stream", "Cache-Control": cacheFor(decodeURIComponent(req.url.split("?")[0])), ETag: etag, Vary: "Accept-Encoding" };
  if (enc) headers["Content-Encoding"] = enc;
  if (req.headers["if-none-match"] === etag) { res.writeHead(304, headers); return res.end(); }
  headers["Content-Length"] = st.size;
  res.writeHead(200, headers);
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(body).pipe(res);
}

server.listen(PORT, "127.0.0.1", () => console.log(`JP Pit Wall (private${RELEASE ? ", release build" : ""}) on http://127.0.0.1:${PORT}/?session=11326`));
