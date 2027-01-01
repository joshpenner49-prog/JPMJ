/* ============================================================
   JP'S DRIVER RATINGS (ratings-2027.html)
   Renders data/ratings-2027.json: a season-average bar per driver and a
   driver-by-round grid of scores. One blue ramp (validated: monotone,
   visible steps, light end 2.1:1 on the paper); the score is always
   printed in the cell, so colour is never the only cue.
   ============================================================ */
(function () {
  const root = document.querySelector("[data-ratings]");
  if (!root) return;
  const BINS = [ // [from, colour, ink]
    [9, "#0e3d7e", "#fff"], [8, "#1757ac", "#fff"], [6.5, "#2370cd", "#fff"], [5, "#338ced", "#191A1C"], [1, "#6aabf1", "#191A1C"],
  ];
  const bin = (v) => BINS.find((b) => v >= b[0]);
  const fmt = (v) => (Math.round(v * 10) / 10).toFixed(1);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  const tip = el("div", "rt-tip"); tip.setAttribute("role", "presentation"); tip.hidden = true; document.body.append(tip);
  function showTip(e, lines) {
    tip.innerHTML = "";
    lines.forEach((l, i) => tip.append(el(i ? "div" : "strong", null, l)));
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    let x = e.clientX + 14, y = e.clientY + 14;
    if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14;
    if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14;
    tip.style.left = x + "px"; tip.style.top = y + "px";
  }
  const hideTip = () => { tip.hidden = true; };

  fetch(root.dataset.ratings).then((r) => r.json()).then((d) => {
    const rated = d.rounds.filter((r) => Object.keys(r.ratings).length);
    const stats = d.drivers.map((x) => {
      const got = rated.filter((r) => x.id in r.ratings).map((r) => ({ r, v: r.ratings[x.id] }));
      const avg = got.length ? got.reduce((a, b) => a + b.v, 0) / got.length : null;
      const best = got.reduce((a, b) => (!a || b.v > a.v ? b : a), null);
      return { ...x, got, avg, best };
    });
    const order = [...stats].sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1) || a.name.localeCompare(b.name));

    const status = root.querySelector("[data-ratings-status]");
    if (!rated.length) {
      const first = d.rounds[0];
      status.textContent = `No ratings yet. JP scores every driver out of 10 after each race, starting with the ${first.event}.`;
    } else {
      const last = rated[rated.length - 1];
      status.textContent = `After round ${last.round}, the ${last.event}: ${rated.length} of ${d.rounds.length} races rated.`;
    }

    // ---- season average: one bar per driver ----
    const bars = root.querySelector("[data-ratings-bars]");
    if (rated.length) {
      order.forEach((x) => {
        const li = el("li", "rt-bar");
        const name = el("a", "rt-name", x.name); name.href = x.page;
        const track = el("span", "rt-track");
        const fill = el("span", "rt-fill");
        fill.style.width = x.avg == null ? "0" : `${((x.avg - 0) / d.scale[1]) * 100}%`;
        track.append(fill);
        const val = el("span", "rt-val", x.avg == null ? "–" : fmt(x.avg));
        li.append(name, el("span", "rt-team", x.team), track, val);
        li.setAttribute("aria-label", x.avg == null ? `${x.name}: not rated` : `${x.name}: average ${fmt(x.avg)} from ${x.got.length} races`);
        const lines = x.avg == null ? [x.name, "Not rated yet"] : [x.name, `Average ${fmt(x.avg)} from ${x.got.length} race${x.got.length === 1 ? "" : "s"}`, `Best: ${fmt(x.best.v)} in ${x.best.r.short}`];
        li.addEventListener("pointermove", (e) => showTip(e, lines));
        li.addEventListener("pointerleave", hideTip);
        bars.append(li);
      });
    } else {
      bars.closest("section").hidden = true;
    }

    // ---- driver x round grid (a real table: it is also the table view) ----
    const table = root.querySelector("[data-ratings-grid]");
    const thead = el("thead"), hr = el("tr");
    hr.append(el("th", "rt-corner", "Driver"));
    d.rounds.forEach((r) => {
      const th = el("th", "rt-rh"); th.scope = "col";
      th.append(el("span", null, String(r.round)));
      th.title = `Round ${r.round}: ${r.event}`;
      th.setAttribute("aria-label", `Round ${r.round}, ${r.short}`);
      hr.append(th);
    });
    hr.append(el("th", "rt-avg-h", "Avg"));
    thead.append(hr); table.append(thead);
    const tb = el("tbody");
    order.forEach((x) => {
      const tr = el("tr");
      const th = el("th", "rt-driver"); th.scope = "row";
      const a = el("a", null, x.name); a.href = x.page; a.title = x.team; th.append(a);
      tr.append(th);
      d.rounds.forEach((r) => {
        const v = r.ratings[x.id];
        const td = el("td", "rt-cell");
        if (v == null) {
          td.textContent = Object.keys(r.ratings).length ? "–" : "";
          td.classList.add("rt-cell--empty");
          if (Object.keys(r.ratings).length) td.setAttribute("aria-label", `${x.name}, ${r.short}: did not race or not rated`);
        } else {
          const [, bg, ink] = bin(v);
          td.textContent = v % 1 ? v.toFixed(1) : String(v);
          td.style.background = bg; td.style.color = ink;
          td.addEventListener("pointermove", (e) => showTip(e, [`${x.name} · ${r.short}`, `JP's rating: ${fmt(v)} / 10`, `Round ${r.round}: ${r.event}`]));
          td.addEventListener("pointerleave", hideTip);
        }
        tr.append(td);
      });
      tr.append(el("td", "rt-avg", x.avg == null ? "" : fmt(x.avg)));
      tb.append(tr);
    });
    table.append(tb);
  }).catch(() => {
    const s = root.querySelector("[data-ratings-status]");
    if (s) s.textContent = "The ratings could not load. Try reloading the page.";
  });
})();
