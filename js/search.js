/* ============================================================
   SITE SEARCH (search.html)
   Loads data/search-index.json (tools/build_search_index.py) and searches it
   in the browser: every word must match (accents and case ignored), title
   hits rank first, and the snippet shows the passage around the first hit.
   ============================================================ */
(function () {
  const form = document.querySelector("[data-search-form]");
  const input = document.querySelector("[data-search-input]");
  const list = document.querySelector("[data-search-results]");
  const status = document.querySelector("[data-search-status]");
  if (!form || !input || !list) return;

  const fold = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  let docs = null;

  function load() {
    if (docs) return Promise.resolve(docs);
    return fetch("data/search-index.json").then((r) => r.json()).then((j) => {
      docs = j.docs.map((d) => ({ ...d, ft: fold(d.t), fp: fold(d.p), fx: fold(d.x) }));
      return docs;
    });
  }

  function snippet(text, words) {
    const f = fold(text);
    let at = -1;
    for (const w of words) { const i = f.indexOf(w); if (i >= 0 && (at < 0 || i < at)) at = i; }
    const start = Math.max(0, at - 70);
    let s = text.slice(start, start + 220);
    if (start > 0) s = "…" + s.replace(/^\S*\s/, "");
    if (start + 220 < text.length) s = s.replace(/\s\S*$/, "") + "…";
    return s;
  }

  function mark(el, text, words) {
    // highlight matches without ever inserting text as HTML
    const f = fold(text);
    const hits = [];
    for (const w of words) { let i = f.indexOf(w); while (i >= 0) { hits.push([i, i + w.length]); i = f.indexOf(w, i + w.length); } }
    hits.sort((a, b) => a[0] - b[0]);
    let pos = 0;
    for (const [a, b] of hits) {
      if (a < pos) continue;
      el.append(text.slice(pos, a));
      const m = document.createElement("mark"); m.textContent = text.slice(a, b); el.append(m);
      pos = b;
    }
    el.append(text.slice(pos));
  }

  function run(q) {
    const words = fold(q).split(/[^a-z0-9]+/).filter((w) => w.length > 1 || /\d/.test(w));
    list.innerHTML = "";
    if (!words.length) { status.textContent = "Search races, verdicts, drivers and the 2027 calendar."; return; }
    const hits = [];
    for (const d of docs) {
      let score = 0, ok = true;
      for (const w of words) {
        const inT = d.ft.includes(w), inX = d.fx.includes(w), inP = d.fp.includes(w);
        if (!inT && !inX && !inP) { ok = false; break; }
        score += (inT ? 10 : 0) + (inP ? 3 : 0) + (inX ? 1 : 0) + (d.fx.split(w).length - 1) * 0.2;
      }
      if (ok) hits.push({ d, score: score + (d.u.includes("#") ? 0.5 : 0) });
    }
    hits.sort((a, b) => b.score - a.score);
    status.textContent = hits.length ? `${hits.length} result${hits.length === 1 ? "" : "s"} for “${q}”` : `Nothing found for “${q}”. Try a driver, a circuit or a race.`;
    for (const { d } of hits.slice(0, 40)) {
      const li = document.createElement("li"); li.className = "sr-item";
      const a = document.createElement("a"); a.href = d.u; a.className = "sr-link";
      const p = document.createElement("span"); p.className = "sr-page meta-mono"; p.textContent = d.p;
      const t = document.createElement("span"); t.className = "sr-title"; mark(t, d.t, words);
      a.append(p, t);
      const s = document.createElement("p"); s.className = "sr-snip"; mark(s, snippet(d.x, words), words);
      li.append(a, s); list.append(li);
    }
  }

  function go(push) {
    const q = input.value.trim();
    if (push) {
      const u = new URL(location.href);
      if (q) u.searchParams.set("q", q); else u.searchParams.delete("q");
      history.replaceState(null, "", u);
    }
    load().then(() => run(q)).catch(() => { status.textContent = "Search could not load. Try reloading the page."; });
  }

  let timer;
  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => go(true), 120); });
  form.addEventListener("submit", (e) => { e.preventDefault(); go(true); });
  const q0 = new URLSearchParams(location.search).get("q");
  if (q0) { input.value = q0; go(false); } else { status.textContent = "Search races, verdicts, drivers and the 2027 calendar."; }
  input.focus();
})();
