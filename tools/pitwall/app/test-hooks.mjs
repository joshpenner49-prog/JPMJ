// JP Pit Wall: test hooks (moved unchanged from app/main.mjs in Phase 2.0).
//
// window.__pw gives the browser checks (test/browser/) read-only views of what is on screen, and a
// few controls (play, pause, jump, select, tab). It changes nothing the views show. It ships in the
// release build too, because the release checks drive the release build through it. Whether a hosted
// build should carry it is a Phase 2I question (PHASE2-PLAN.md).
//
// `ctx` is main.mjs's context: live getters for the replay source and the map (assigned at boot), the
// controller state, the root element, and the controller's functions.

export function installTestHooks(ctx) {
  window.__pw = {
    get T() { return ctx.state.T; },
    get ready() { return ctx.state.ready && !ctx.src.worker && ctx.src.status(ctx.state.T).core === "ready"; },
    get playing() { return ctx.state.playing; },
    get rate() { return ctx.state.rate; },
    get span() { return ctx.src.span; },
    /** What the replay source holds: cached files by kind, and running totals. */
    cache() { const k = {}; for (const v of ctx.src.cache.values()) k[v.kind] = (k[v.kind] || 0) + 1; return { ...k, rebuilds: ctx.src.stats.rebuilds, compacted: ctx.src.stats.compacted, fetched: ctx.src.stats.files }; },
    play(rate) { if (rate) ctx.setRate(rate); ctx.setPlaying(true); },
    pause() { ctx.setPlaying(false); },
    jump(T) { ctx.jumpTo(T); },
    view: (v) => ctx.setView(v),
    select: (d) => ctx.select(d),
    info: (on) => ctx.toggleInfo(on),
    tab: (t) => ctx.setTab(t),
    rcFilter: (f) => { ctx.state.rcFilter = f; ctx.state.rcKey = ""; ctx.redraw(); },
    get selected() { return ctx.state.selected; },
    /** The side column exactly as on screen. */
    side() {
      const pane = document.querySelector(`[data-pane="${ctx.state.tab}"]`);
      const txt = (sel) => { const e = pane && pane.querySelector(sel); return e ? e.textContent.trim() : null; };
      const out = { tab: ctx.state.tab, open: ctx.state.side, loading: ctx.root.dataset.sideLoading === "1", visible: !!(pane && pane.offsetParent) };
      if (ctx.state.tab === "driver") {
        const d = pane.querySelector(".pd");
        out.driver = d ? {
          driver: Number(d.dataset.driver),
          fields: Object.fromEntries([...d.querySelectorAll("[data-k]")].filter((e) => !["stints", "pits", "rc", "segments"].includes(e.dataset.k)).map((e) => [e.dataset.k, e.dataset.k.startsWith("t:") ? e.querySelector("dd").textContent : e.dataset.k.startsWith("s:") ? e.lastChild.textContent : e.textContent.trim()])),
          cls: Object.fromEntries([...d.querySelectorAll('[data-k^="t:"] dd, [data-k^="s:"]')].map((e) => [(e.closest("[data-k]")).dataset.k, e.dataset.v || ""])),
          stints: [...d.querySelectorAll(".pd-stints li")].map((li) => li.textContent.trim()),
          pits: [...d.querySelectorAll(".pd-pits tbody tr")].map((tr) => [...tr.children].map((td) => td.textContent)),
          rc: [...d.querySelectorAll('[data-k="rc"] li')].map((li) => li.dataset.id),
        } : null;
      } else if (ctx.state.tab === "rc") {
        out.rc = [...pane.querySelectorAll('.rc-list li')].map((li) => ({ id: li.dataset.id, t: li.querySelector(".rc-t").textContent, lap: (li.querySelector(".rc-lap") || {}).textContent || "", type: li.querySelector(".rc-type").textContent, src: li.querySelector(".rc-type").dataset.src, msg: li.querySelector(".rc-msg").textContent, cars: [...li.querySelectorAll(".ps-car")].map((b) => [Number(b.dataset.car), b.dataset.src]) }));
        out.empty = txt('[data-k="rc-empty"]');
        out.filter = (pane.querySelector(".rc-f.is-on") || {}).dataset?.filter;
      } else if (ctx.state.tab === "session") {
        out.session = [...pane.querySelectorAll(".ps-sec")].map((sec) => [sec.querySelector("h3").textContent, [...sec.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling.firstChild ? dt.nextElementSibling.firstChild.textContent : ""])]);
        out.counts = txt('[data-k="pos-counts"]');
        out.limits = [...pane.querySelectorAll('[data-k="limits"] li')].map((li) => li.textContent);
      }
      return out;
    },
    span: () => ctx.src.span,
    stats: () => ({ ...ctx.src.stats }),
    drawn() {
      const out = {};
      for (const [d, v] of ctx.map.lastViews) {
        const c = ctx.map.cars.get(d);
        out[d] = { draw: v.draw, x: v.x, y: v.y, kind: v.kind, delayed: v.delayed, label: v.label, shown: !!(c && c.shown), transform: c ? c.g.getAttribute("transform") : null, dataKind: c ? c.g.dataset.kind : null };
      }
      return out;
    },
    /** The tower exactly as on screen: one entry per row, in screen order, with each cell's text. */
    tower() {
      return [...document.querySelectorAll(".tw-body .tw-row")].map((r) => {
        const t = (c) => { const e = r.querySelector(".c-" + c); return e ? e.textContent : null; };
        const v = (c) => { const e = r.querySelector(".c-" + c); return e ? e.dataset.v : null; };
        return { driver: Number(r.dataset.driver), pos: t("pos"), code: r.querySelector(".code").textContent, st: t("st"), a: t("a"), b: t("b"), av: v("a"), bv: v("b"), lap: t("lap"), last: t("last"), lastv: v("last"), s: [t("s1"), t("s2"), t("s3")], sv: [v("s1"), v("s2"), v("s3")], ty: r.querySelector(".cmp").textContent, age: r.querySelector(".age").textContent, pit: t("pit") };
      });
    },
    last: null,
  };
}
