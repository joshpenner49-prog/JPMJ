// JP Pit Wall: private release build. Lays the command centre out exactly as a static host would
// serve it, so the hosting design (caching, compression, invalidation) can be tested before anything
// is deployed. Writes to tools/pitwall/data/release/ (git-ignored: it contains OpenF1-derived packages).
//
//   node tools/pitwall/build_release.mjs [session ...] [--no-cache]      default: every package in data/pack/
//
// Layout (URL = path under the release directory):
//   /index.html                     the shell; always revalidated (it names the current app build)
//   /app/<hash>/...                 app code, styles, fonts, public circuit traces; content-addressed, cached for good
//   /pack/<id>/index.json           a session package's index; always revalidated (it names the current chunks)
//   /pack/<id>/<dir>/<n>.<hash>.json  chunks, keyframes, positions, geometry; content-addressed, cached for good
//   *.br, *.gz                      precompressed next to every text file (Brotli 11, gzip 9)
//   _headers                        the cache and security rules, in the format Cloudflare and Netlify read
//   release.json                    what was built
// The app tree and the pack tree are separate so they can be served under different access rules.
//
// Compression cache (data/release-cache/, git-ignored): Brotli 11 is most of the build's time, so each
// compressed output is kept under the sha256 of its input and the compression settings. An entry is
// used only after it is decompressed and found byte-identical to the input; a missing, unreadable or
// damaged entry is recompressed and rewritten. The output is therefore byte-identical with or without
// the cache (--no-cache compresses everything and neither reads nor writes the cache).
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const OUT = path.join(HERE, "data", "release");
const hash = (buf, n = 12) => crypto.createHash("sha256").update(buf).digest("hex").slice(0, n);
const TEXT = /\.(html|css|mjs|js|json|svg|txt)$/;
const ARGS = process.argv.slice(2);
const USE_CACHE = !ARGS.includes("--no-cache");
const CACHE = path.join(HERE, "data", "release-cache");
const cacheStats = { hit: 0, miss: 0, damaged: 0 };

// compression settings are part of the cache key: changing them can never reuse an old output
const CODECS = {
  br: { tag: "br-q11-sizehint", make: (buf) => zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length } }), undo: (b) => zlib.brotliDecompressSync(b) },
  gz: { tag: "gz-l9", make: (buf) => zlib.gzipSync(buf, { level: 9 }), undo: (b) => zlib.gunzipSync(b) },
};
function compress(kind, buf) {
  const c = CODECS[kind];
  if (!USE_CACHE) return c.make(buf);
  const key = crypto.createHash("sha256").update(c.tag).update("\0").update(buf).digest("hex");
  const f = path.join(CACHE, key.slice(0, 2), `${key}.${kind}`);
  if (fs.existsSync(f)) {
    let ok = false, out = null;
    try { out = fs.readFileSync(f); ok = c.undo(out).equals(buf); } catch { ok = false; }
    if (ok) { cacheStats.hit++; return out; }
    cacheStats.damaged++;
  } else cacheStats.miss++;
  const out = c.make(buf);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, out);
  fs.renameSync(tmp, f); // never leaves a half-written entry
  return out;
}

function write(rel, buf) {
  const f = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, buf);
  if (!TEXT.test(rel)) return;
  const br = compress("br", buf);
  const gz = compress("gz", buf);
  if (br.length < buf.length) fs.writeFileSync(f + ".br", br);
  if (gz.length < buf.length) fs.writeFileSync(f + ".gz", gz);
  return { raw: buf.length, br: Math.min(br.length, buf.length), gz: Math.min(gz.length, buf.length) };
}

/* ---------------- app ---------------- */
// the module graph from main.mjs: only what the app imports is shipped
function graph(entry) {
  const seen = new Map(); // abs path -> source
  const visit = (abs) => {
    if (seen.has(abs)) return;
    let src = fs.readFileSync(abs, "utf8");
    seen.set(abs, src);
    for (const [, spec] of src.matchAll(/^\s*import\s[^"']*["']([^"']+)["']/gm)) {
      const target = spec.startsWith("/pitwall/") ? path.join(HERE, spec.slice("/pitwall/".length)) : path.resolve(path.dirname(abs), spec);
      if (!target.startsWith(HERE + path.sep)) throw new Error(`import outside tools/pitwall: ${spec} in ${abs}`);
      visit(target);
    }
  };
  visit(entry);
  return seen;
}

const modules = graph(path.join(HERE, "app", "main.mjs"));
// app/x.mjs -> x.mjs, app/view/x.mjs -> view/x.mjs, src/x.mjs -> src/x.mjs
const appRel = (abs) => { const r = path.relative(HERE, abs).split(path.sep).join("/"); return r.startsWith("app/") ? r.slice(4) : r; };
const files = new Map(); // rel under app/<hash>/ -> Buffer
for (const [abs, src] of modules) {
  const rel = appRel(abs);
  // rewrite imports to paths relative to this module inside the build
  const out = src.replace(/^(\s*import\s[^"']*["'])([^"']+)(["'])/gm, (m, a, spec, b) => {
    const target = spec.startsWith("/pitwall/") ? path.join(HERE, spec.slice("/pitwall/".length)) : path.resolve(path.dirname(abs), spec);
    let r = path.posix.relative(path.posix.dirname(rel), appRel(target));
    if (!r.startsWith(".")) r = "./" + r;
    return a + r + b;
  });
  files.set(rel, Buffer.from(out));
}
files.set("pitwall.css", fs.readFileSync(path.join(HERE, "app", "pitwall.css")));
const fontsCss = fs.readFileSync(path.join(ROOT, "fonts.css"), "utf8");
files.set("fonts.css", Buffer.from(fontsCss));
for (const [, f] of fontsCss.matchAll(/url\((fonts\/[\w.-]+\.woff2)\)/g)) files.set(f, fs.readFileSync(path.join(ROOT, f)));
files.set("fonts/OFL.txt", fs.readFileSync(path.join(ROOT, "fonts", "OFL.txt")));
// circuit traces: already public on the site (from F1's live-timing circuit data, not OpenF1)
for (const f of fs.readdirSync(path.join(ROOT, "data", "trackmap"))) if (/^[a-z0-9-]+\.json$/.test(f)) files.set(`trackmap/${f}`, fs.readFileSync(path.join(ROOT, "data", "trackmap", f)));

const appHash = hash(Buffer.concat([...files.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([k, v]) => [Buffer.from(k), v])));
const A = `/app/${appHash}/`;

fs.rmSync(OUT, { recursive: true, force: true });
const stats = { app: { hash: appHash, files: 0, raw: 0, br: 0, gz: 0 }, packs: {} };
for (const [rel, buf] of files) {
  const s = write(`app/${appHash}/${rel}`, buf);
  stats.app.files++;
  stats.app.raw += buf.length; stats.app.br += s ? s.br : buf.length; stats.app.gz += s ? s.gz : buf.length;
}

// the shell: absolute, content-addressed URLs, and every module preloaded so the browser fetches
// the whole graph at once instead of discovering it one import at a time
let html = fs.readFileSync(path.join(HERE, "app", "index.html"), "utf8");
const preload = [...modules.keys()].map((abs) => `<link rel="modulepreload" href="${A}${appRel(abs)}">`).join("\n");
html = html
  .replace('href="/site/fonts.css"', `href="${A}fonts.css"`)
  .replace('href="pitwall.css"', `href="${A}pitwall.css"`)
  .replace('<script type="module" src="main.mjs"></script>', `<script type="module" src="${A}main.mjs"></script>`)
  .replace('<meta name="pw-packs" content="/pitwall/data/pack/">', '<meta name="pw-packs" content="/pack/">')
  .replace('<meta name="pw-trackmaps" content="/site/data/trackmap/">', `<meta name="pw-trackmaps" content="${A}trackmap/">`)
  .replace("</head>", `${preload}\n</head>`);
for (const must of [`${A}main.mjs`, `${A}pitwall.css`, `${A}fonts.css`, 'content="/pack/"', `${A}trackmap/`]) if (!html.includes(must)) throw new Error(`index.html rewrite failed: ${must}`);
write("index.html", Buffer.from(html));

/* ---------------- packs ---------------- */
const ids = ARGS.filter((a) => !a.startsWith("--")).length ? ARGS.filter((a) => !a.startsWith("--")) : fs.readdirSync(path.join(HERE, "data", "pack")).filter((d) => /^[\w-]+$/.test(d));
for (const id of ids) {
  const dir = path.join(HERE, "data", "pack", id);
  const index = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"));
  const st = { files: 0, raw: 0, br: 0, gz: 0 };
  const rename = (entry) => {
    const buf = fs.readFileSync(path.join(dir, entry.file));
    const named = entry.file.replace(/\.json$/, `.${hash(buf, 10)}.json`);
    const s = write(`pack/${id}/${named}`, buf);
    st.files++; st.raw += s.raw; st.br += s.br; st.gz += s.gz;
    entry.file = named;
  };
  for (const c of [...index.core.chunks, ...index.keyframes, ...index.positions.chunks]) rename(c);
  if (index.geometry) rename(index.geometry);
  const s = write(`pack/${id}/index.json`, Buffer.from(JSON.stringify(index)));
  st.files++; st.raw += s.raw; st.br += s.br; st.gz += s.gz;
  stats.packs[id] = st;
}

/* ---------------- rules ---------------- */
const SECURITY = [
  "  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "  X-Content-Type-Options: nosniff",
  "  Referrer-Policy: no-referrer",
  "  Cross-Origin-Resource-Policy: same-origin",
  "  Cross-Origin-Opener-Policy: same-origin",
  "  X-Robots-Tag: noindex, nofollow",
];
fs.writeFileSync(path.join(OUT, "_headers"), [
  "# JP Pit Wall cache and security rules (Cloudflare Pages / Netlify _headers format).",
  "# Generated by build_release.mjs. Packages are private: serve /pack/* only behind authentication.",
  "/*", ...SECURITY,
  "/", "  Cache-Control: no-cache",
  "/index.html", "  Cache-Control: no-cache",
  "/app/*", "  Cache-Control: public, max-age=31536000, immutable",
  "/pack/*", "  Cache-Control: private, max-age=31536000, immutable",
  "/pack/*/index.json", "  ! Cache-Control", "  Cache-Control: private, no-cache",
  "",
].join("\n"));
stats.built = new Date().toISOString();
fs.writeFileSync(path.join(OUT, "release.json"), JSON.stringify(stats, null, 1));

const kib = (n) => `${(n / 1024).toFixed(0)} KiB`;
console.log(`app ${appHash}: ${stats.app.files} files, ${kib(stats.app.raw)} raw, ${kib(stats.app.br)} Brotli, ${kib(stats.app.gz)} gzip`);
for (const [id, s] of Object.entries(stats.packs)) console.log(`pack ${id}: ${s.files} files, ${kib(s.raw)} raw, ${kib(s.br)} Brotli, ${kib(s.gz)} gzip`);
console.log(`compression cache: ${USE_CACHE ? `${cacheStats.hit} reused, ${cacheStats.miss} new, ${cacheStats.damaged} damaged and rebuilt` : "off (--no-cache)"}`);
console.log(`written to ${path.relative(ROOT, OUT)}/ (git-ignored; private)`);
