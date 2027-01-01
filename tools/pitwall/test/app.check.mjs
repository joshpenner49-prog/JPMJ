// JP Pit Wall browser checks: the original entry point, kept so existing commands keep working.
//   node tools/pitwall/serve.mjs &      (private, 127.0.0.1)
//   node --max-old-space-size=8000 tools/pitwall/test/app.check.mjs [outdir] [--only 03,s17] [--list]
// Since Phase 2.0 the checks live in test/browser/ (shared library, one module per check section,
// a runner with per-module reports). This file only starts that runner. See test/browser/README.md.
await import("./browser/run.mjs");
