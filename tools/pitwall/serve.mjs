// JP Pit Wall: local development server for the private replay command centre.
//   node tools/pitwall/serve.mjs [port]        then open http://127.0.0.1:8770/?session=11326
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
const PORT = Number(process.argv[2] || process.env.PORT || 8770);
const TYPES = { ".html": "text/html; charset=utf-8", ".mjs": "text/javascript", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png" };
const SITE_ALLOWED = [/^fonts\//, /^fonts\.css$/, /^data\/trackmap\/[a-z0-9-]+\.json$/];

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

const server = http.createServer((req, res) => {
  const file = resolve(req.url);
  if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end("not found"); return; }
  const ext = path.extname(file);
  const headers = { "Content-Type": TYPES[ext] || "application/octet-stream", "Cache-Control": ext === ".json" && file.includes("/pack/") ? "max-age=3600" : "no-cache" };
  let body = fs.readFileSync(file);
  if (/\.(json|mjs|js|css|html)$/.test(ext) && /gzip/.test(req.headers["accept-encoding"] || "")) { body = zlib.gzipSync(body, { level: 6 }); headers["Content-Encoding"] = "gzip"; }
  headers["Content-Length"] = body.length;
  res.writeHead(200, headers);
  res.end(body);
});
server.listen(PORT, "127.0.0.1", () => console.log(`JP Pit Wall (private) on http://127.0.0.1:${PORT}/?session=11326`));
