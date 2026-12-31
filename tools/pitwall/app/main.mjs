// JP Pit Wall: the replay command centre (private).
// The controller owns the replay clock and nothing else. Each frame it asks the replay engine
// (src/replay.mjs) for the authoritative snapshot at that moment and gives the same snapshot to every
// view (map, timing tower, header, timeline, panels), so they always show one and the same moment.
// Views only present what the snapshot says; nothing here computes timing, positions or locations.
import { ReplaySource, httpLoader } from "/pitwall/src/replay.mjs";
import { CircuitMap } from "./view/map.mjs";
import { TimingTower } from "./view/tower.mjs";
import { Timeline } from "./view/timeline.mjs";
import { fmtClock, fmtUtc, FLAG_WORDS, KEY, KEY_NO_LOCATION } from "./view/states.mjs";

const q = new URLSearchParams(location.search);
const SESSION = (q.get("session") || "11326").replace(/[^\w-]/g, "");
const $ = (sel) => document.querySelector(`[data-bind="${sel}"]`);
const root = document.querySelector(".pw");

const TYPE_WORDS = { RACE: "Race", SPRINT: "Sprint", Q: "Qualifying", SQ: "Sprint qualifying", FP1: "Practice 1", FP2: "Practice 2", FP3: "Practice 3" };
const FRESH_ROWS = [["session", "Session"], ["timing", "Timing"], ["positions", "Positions"], ["race_control", "Race control"], ["weather", "Weather"], ["telemetry", "Telemetry"]];
const SPEEDS = [1, 2, 4, 8, 16, 32];

const state = { T: 0, playing: false, rate: 1, selected: null, hover: null, lastFrame: 0, panelKey: "", ready: false, scrubbing: false, frames: 0 };
let src, map, tower, timeline;

boot().catch((e) => fail(`Could not open session ${SESSION}: ${e.message}`));

async function boot() {
  src = await ReplaySource.open(httpLoader(`/pitwall/data/pack/${SESSION}/`));
  const m = src.manifest.session;
  const [trackmap, geometry] = await Promise.all([
    fetch(`/site/data/trackmap/${m.circuit_id}.json`).then((r) => { if (!r.ok) throw new Error(`no circuit trace for ${m.circuit_id}`); return r.json(); }),
    src.geometry().catch(() => null),
  ]);

  // header (from the manifest: fixed facts about the session)
  $("event").textContent = m.event.replace(/^Formula 1 /, "").replace(/ \d{4}$/, "") + ` ${m.season}`;
  const day = new Date(m.scheduled_start).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  $("meta").textContent = [m.circuit_name, TYPE_WORDS[m.type] || m.type, day, m.laps_scheduled ? `${m.laps_scheduled} laps` : null].filter(Boolean).join(" · ");
  $("clock-k").textContent = m.format === "timed" ? "Remaining" : "Race time";
  $("lap-k").textContent = m.format === "timed" ? "Segment" : "Lap";
  document.title = `JP Pit Wall · ${m.circuit_name} ${TYPE_WORDS[m.type] || m.type}`;

  map = new CircuitMap($("map"), {
    trackmap,
    pitLane: geometry ? geometry.pit_lane : null,
    onSelect: (d) => select(d === state.selected ? null : d),
    onHover: (d) => { state.hover = d; },
  });
  tower = new TimingTower($("tower"), { onSelect: (d) => select(d === state.selected ? null : d) });
  timeline = new Timeline($("timeline"), {
    span: src.span,
    scheduledStart: m.scheduled_start,
    onScrub: (T) => { state.scrubbing = true; jumpTo(T); },
    onScrubEnd: () => { state.scrubbing = false; },
  });
  drawKey(!!geometry);
  buildSpeeds();

  const tq = q.get("t");
  const startT = tq ? (/^\d+$/.test(tq) ? Number(tq) : Date.parse(tq)) : null;
  state.T = clampT(startT && !isNaN(startT) ? startT : m.scheduled_start ?? src.span.from);
  setRate(Number(q.get("rate")) || 1);
  if (q.get("view") === "pit") setView("pit");
  if (q.get("sel")) select(Number(q.get("sel")));
  if (q.get("labels") === "0") toggleLabels();
  if (q.get("info") === "1") toggleInfo(true);
  wire();
  root.dataset.state = "ready";
  await src.seek(state.T);
  if (q.get("play") === "1") setPlaying(true);
  requestAnimationFrame(frame);
}

function clampT(T) { return Math.min(src.span.to - 1, Math.max(src.span.from, Math.round(T))); }

function frame(now) {
  const dt = state.lastFrame ? Math.min(0.25, (now - state.lastFrame) / 1000) : 0;
  state.lastFrame = now;
  if (state.playing && !state.scrubbing) {
    // advance only into a moment that is loaded: playback holds on the current moment while the next
    // is fetched or ingested, so no frame ever shows a gap or skips ahead
    const next = clampT(state.T + dt * 1000 * state.rate);
    const st = src.status(next);
    if (st.core === "ready" && st.positions !== "loading") state.T = next;
    else src.seek(next);
    if (state.T >= src.span.to - 1) setPlaying(false);
    src.prefetch(state.T, state.rate);
  }
  if (!src.worker) src.seek(state.T); // cheap when loaded; loads, compacts or rebuilds when not
  draw();
  requestAnimationFrame(frame);
}

/** Draw every view from the one authoritative snapshot at state.T. */
function draw() {
  const T = state.T;
  const { status, snapshot } = src.snapshot(T);
  state.frames++;
  root.dataset.core = status.core;
  root.dataset.positions = status.positions;
  const loading = status.core === "loading" || status.positions === "loading";
  $("time").textContent = `${fmtUtc(T)} UTC`;
  $("loading").hidden = !loading;

  if (!snapshot) {
    // nothing known for this moment yet: no cars, no tower values, never the last moment's
    map.render([], T);
    tower.loading(status.core === "error" ? "Session data failed to load" : `Loading ${fmtUtc(T)} UTC`);
    timeline.render(T, { loaded: src.loadedRanges(), facts: state.facts, loading: true });
    setMapStatus(status.core === "error" ? "error" : "loading", status.core === "error" ? "Session data failed to load" : `Loading ${fmtUtc(T)} UTC…`);
    setBanner(status.core === "error" ? "error" : null, status.core === "error" ? status.errors.join(" · ") : "");
    $("progress").textContent = "Loading…";
    state.ready = false;
    window.__pw.last = { T, status, views: new Map(), snapshot: null };
    return;
  }
  state.ready = status.positions === "ready" || status.positions === "unavailable";
  const s = snapshot.session;

  // map and tower from the same snapshot
  const views = map.render(snapshot.tower, T);
  tower.loading(null);
  tower.render(snapshot);
  setMapStatus(
    status.positions === "loading" ? "loading" : status.positions === "error" ? "error" : status.positions === "unavailable" ? "info" : null,
    status.positions === "loading" ? "Loading positions…" : status.positions === "error" ? "Positions failed to load" : "No positions for this session",
  );

  // timeline: facts known by T only (no future marks)
  const segs = s.segments || [];
  state.facts = {
    started_t: s.clock ? s.clock.started_t : null,
    suspensions: segs.flatMap((g) => g.suspensions || []),
    finished_t: s.complete ? segs.reduce((a, g) => Math.max(a, g.finished_t || 0), 0) || null : null,
  };
  timeline.render(T, { loaded: src.loadedRanges(), facts: state.facts, loading });

  // header: session and track status
  root.dataset.suspended = s.suspended ? "1" : "0";
  setBanner(s.suspended ? "red" : null, s.suspended ? "Red flag · session suspended" : "");
  // the store's suspended state wins: a red flag can arrive as a session suspension without a red track status
  const finished = s.status === "finished" || s.status === "ended" || s.complete;
  const flag = s.suspended ? "red" : finished ? "chequered" : s.status === "started" ? s.track_status || "green" : null;
  const fl = $("flag");
  fl.dataset.flag = flag || "none";
  fl.textContent = flag ? FLAG_WORDS[flag] || flag : s.status === "aborted" ? "Aborted" : "Not started";
  const sectors = Object.entries(s.sector_flags || {}).filter(([, v]) => v && v !== "clear");
  $("flag-sub").textContent = !finished && sectors.length ? sectors.map(([k, v]) => `${v === "double_yellow" ? "DY" : "Y"} S${k}`).join(" · ") : "";
  $("flag-sub").title = sectors.map(([k, v]) => `${v.replace("_", " ")} in track sector ${k}`).join("; ");
  const mode = snapshot.freshness.session && snapshot.freshness.session.label;
  const md = $("mode");
  md.dataset.mode = mode === "HISTORICAL" ? "historical" : mode === "SIMULATED" ? "simulated" : "live";
  md.textContent = mode === "HISTORICAL" ? "Historical replay" : mode === "SIMULATED" ? "Simulated" : mode || "–";
  const timed = src.manifest.session.format === "timed";
  $("lap").textContent = timed ? (s.segment && s.segment.name ? s.segment.name : "–") : s.lap && s.lap.current ? `${s.lap.current}${s.lap.total ? " / " + s.lap.total : ""}` : "–";
  const c = s.clock || {};
  $("clock").textContent = c.remaining_s !== null && c.remaining_s !== undefined ? fmtClock(c.remaining_s) : fmtClock(c.elapsed_s);
  $("progress").textContent = progressText(s, timed);

  // side panels: redraw only when what they show changes
  const key = snapshot.tower.map((r) => `${r.driver}:${views.get(r.driver).draw}:${views.get(r.driver).why}`).join("|") + `|${snapshot.race_control.length}|${status.positions}`;
  if (key !== state.panelKey) {
    state.panelKey = key;
    drawOffmap(snapshot.tower, views);
    drawRc(snapshot.race_control);
  }
  drawFresh(snapshot.freshness, status);
  drawTip(snapshot);
  window.__pw.last = { T, status, views, snapshot };
}

/** Session progress in words, from the snapshot. */
function progressText(s, timed) {
  const c = s.clock || {};
  if (s.status === undefined || s.status === null || (!c.started_t && !s.complete)) return "Before the start";
  if (s.complete || s.status === "finished" || s.status === "ended") return timed ? "Session complete" : `Finished · ${s.lap && s.lap.current ? `${s.lap.current} laps` : ""}`.replace(/ · $/, "");
  const parts = [];
  if (timed) { if (s.segment && s.segment.name) parts.push(`${s.segment.name}${s.segment.of ? ` of ${s.segment.of}` : ""}`); }
  else if (s.lap && s.lap.current) parts.push(`Lap ${s.lap.current}${s.lap.total ? ` of ${s.lap.total}` : ""}`);
  if (c.elapsed_s !== null && c.elapsed_s !== undefined) parts.push(`${fmtClock(c.elapsed_s)} since start`);
  if (s.suspended) parts.push("suspended");
  return parts.join(" · ");
}

/* ---------------- panels ---------------- */

function drawOffmap(rows, views) {
  const ul = $("offmap");
  const off = rows.filter((r) => !views.get(r.driver).draw);
  $("offmap-n").textContent = off.length ? String(off.length) : "";
  if (!off.length) { ul.innerHTML = `<li><span class="none">Every car has a current position.</span></li>`; return; }
  ul.replaceChildren(...off.map((r) => {
    const v = views.get(r.driver);
    const li = document.createElement("li");
    li.innerHTML = `<span class="sw" style="background:${r.colour || "#888"}"></span><span>${r.code}</span><span class="why">${v.label}${v.detail.length ? " · " + v.detail.join(" · ") : ""}</span>`;
    return li;
  }));
}

function drawRc(list) {
  const ul = $("rc");
  const last = list.slice(-6).reverse();
  if (!last.length) { ul.innerHTML = `<li class="pw-soon">No messages yet.</li>`; return; }
  ul.replaceChildren(...last.map((m) => {
    const li = document.createElement("li");
    if (m.flag) li.dataset.flag = String(m.flag).toLowerCase();
    const t = document.createElement("span"); t.className = "t"; t.textContent = fmtUtc(m.t);
    li.append(t, document.createTextNode(m.message));
    return li;
  }));
}

let freshKey = "";
function drawFresh(fr, status) {
  const loc = src.manifest.streams.locations;
  const rows = FRESH_ROWS.map(([k, name]) => {
    const f = fr[k] || {};
    let val = f.label ? f.label.charAt(0) + f.label.slice(1).toLowerCase() : "–";
    if (k === "positions" && status.positions !== "ready") val = { loading: "Loading", error: "Error", unavailable: "Unavailable", outside: "Outside" }[status.positions] || val;
    return [name, val, f.label || "", f.gap ? "1" : "0", f.note || ""];
  });
  rows.splice(3, 0, ["Locations", loc && loc.available ? "Derived" : "Withheld", loc && loc.available ? "" : "UNAVAILABLE", "0", loc ? loc.note : ""]);
  const key = JSON.stringify(rows);
  if (key === freshKey) return;
  freshKey = key;
  $("fresh").replaceChildren(...rows.flatMap(([n, v, l, g, note]) => {
    const dt = document.createElement("dt"); dt.textContent = n;
    const dd = document.createElement("dd"); dd.textContent = v; dd.dataset.l = l; dd.dataset.gap = g; if (note) dd.title = note;
    return [dt, dd];
  }));
}

function drawKey(hasPit) {
  const swatch = (kind) => {
    const sq = kind === "pit_stop" || kind === "stopped_on_track";
    const ring = kind === "on_track" ? "" : sq ? `<rect x="2" y="2" width="16" height="16" rx="1.5" fill="none" stroke-width="2" stroke="${kind === "pit_stop" ? "var(--gold)" : "var(--red-light)"}"/>`
      : `<circle cx="10" cy="10" r="8" fill="none" stroke-width="2" stroke="${kind === "pit_lane" ? "var(--gold)" : kind === "off_track" ? "var(--amber)" : "var(--c-muted)"}" ${kind === "off_track" || kind === "delayed" ? 'stroke-dasharray="2 2"' : ""}/>`;
    return `<svg width="20" height="20" viewBox="0 0 20 20" ${kind === "delayed" ? 'opacity=".5"' : ""}>${ring}<circle cx="10" cy="10" r="5" fill="var(--c-text)" stroke="var(--c-deep)" stroke-width="1.5"/></svg>`;
  };
  const loc = src.manifest.streams.locations;
  const keys = loc && loc.available ? KEY : [...KEY.filter(([k]) => k === "delayed" || k === "on_track").map(([k, w]) => [k, k === "on_track" ? "Position (no derived state)" : w]), KEY_NO_LOCATION];
  const items = keys.map(([k, w]) => `<li>${swatch(k)}<span>${w}</span></li>`);
  items.push(`<li><svg width="20" height="20" viewBox="0 0 20 20"><path d="M1 10H19" stroke="var(--gold)" stroke-width="3" opacity=".6"/></svg><span>${hasPit ? "Pit lane (learnt from positions, derived)" : "No pit lane for this session"}</span></li>`);
  items.push(`<li><span class="cmp" data-c="soft" style="width:18px;height:18px;border-radius:50%;border:2px solid;display:inline-grid;place-items:center;font:600 9px var(--mono)">S</span><span>Tyre compound and age in laps</span></li>`);
  items.push(`<li><span style="font:600 11px var(--mono);color:#B58CE8;width:20px">1:3</span><span>Session best (purple), personal best (green)</span></li>`);
  $("key").innerHTML = items.join("");
}

function drawTip(snapshot) {
  const tip = $("tip");
  const d = state.hover;
  if (d === null || d === undefined || !map) { tip.hidden = true; return; }
  const v = map.lastViews.get(d);
  const at = map.screenOf(d);
  if (!v || !at) { tip.hidden = true; return; }
  const row = snapshot ? snapshot.tower.find((r) => r.driver === d) : null;
  const host = $("map").getBoundingClientRect();
  tip.hidden = false;
  tip.innerHTML = `<b>${row ? `${row.position ?? "–"} · ${row.code}` : d}</b> ${row ? row.name : ""}<div>${v.label}</div>${v.detail.map((x) => `<div class="m">${x}</div>`).join("")}`;
  const x = at.x - host.left + 16, y = at.y - host.top + 16;
  tip.style.left = Math.min(x, host.width - 220) + "px";
  tip.style.top = Math.min(y, host.height - 110) + "px";
}

/* ---------------- status lines ---------------- */

function setMapStatus(kind, text) {
  const e = $("map-status");
  if (!kind) { e.hidden = true; return; }
  e.hidden = false; e.dataset.kind = kind; e.textContent = text;
}

function setBanner(kind, text) {
  const e = $("banner");
  if (!kind) { e.hidden = true; return; }
  e.hidden = false; e.dataset.kind = kind; e.textContent = text;
}

function fail(msg) {
  root.dataset.state = "error";
  setBanner("error", msg);
}

/* ---------------- controls ---------------- */

function buildSpeeds() {
  const box = $("speeds");
  box.replaceChildren(...SPEEDS.map((r) => {
    const b = document.createElement("button");
    b.type = "button"; b.dataset.rate = r; b.setAttribute("role", "radio"); b.textContent = `${r}×`;
    b.title = r === 1 ? "Real time" : `${r} times real time`;
    b.addEventListener("click", () => setRate(r));
    return b;
  }));
}

function setRate(r) {
  state.rate = SPEEDS.includes(r) ? r : 1;
  for (const b of $("speeds").children) b.setAttribute("aria-checked", Number(b.dataset.rate) === state.rate ? "true" : "false");
}

function setPlaying(on) {
  state.playing = on;
  const b = document.querySelector('[data-act="play"]');
  b.classList.toggle("is-on", on);
  b.setAttribute("aria-label", on ? "Pause" : "Play");
}

function select(d) {
  state.selected = d;
  map.select(d);
  tower.select(d);
}

function setView(v) {
  map.fit(v);
  for (const b of document.querySelectorAll("[data-view]")) b.classList.toggle("is-on", b.dataset.view === v);
}

function toggleLabels() {
  map.setLabels(!map.labels);
  document.querySelector("[data-labels]").classList.toggle("is-on", map.labels);
}

function toggleInfo(force) {
  const rail = $("rail");
  const on = force ?? !rail.classList.contains("is-open");
  rail.classList.toggle("is-open", on);
  document.querySelector('[data-act="info"]').setAttribute("aria-expanded", on ? "true" : "false");
}

function wire() {
  document.querySelector('[data-act="play"]').addEventListener("click", () => setPlaying(!state.playing));
  for (const b of document.querySelectorAll("[data-jump]")) b.addEventListener("click", () => jumpTo(state.T + Number(b.dataset.jump) * 1000));
  for (const b of document.querySelectorAll("[data-view]")) b.addEventListener("click", () => setView(b.dataset.view));
  document.querySelector("[data-labels]").classList.toggle("is-on", map.labels);
  document.querySelector("[data-labels]").addEventListener("click", toggleLabels);
  document.querySelector('[data-act="info"]').addEventListener("click", () => toggleInfo());
  addEventListener("keydown", (e) => {
    if (e.target.closest("input, select, textarea")) return;
    if (e.key === " ") { e.preventDefault(); setPlaying(!state.playing); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); jumpTo(state.T - (e.shiftKey ? 60000 : 10000)); }
    else if (e.key === "ArrowRight") { e.preventDefault(); jumpTo(state.T + (e.shiftKey ? 60000 : 10000)); }
    else if (e.key === "[" || e.key === "-") setRate(SPEEDS[Math.max(0, SPEEDS.indexOf(state.rate) - 1)]);
    else if (e.key === "]" || e.key === "+" || e.key === "=") setRate(SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(state.rate) + 1)]);
    else if (e.key === "Escape") select(null);
  });
}

function jumpTo(T) {
  state.T = clampT(T);
  src.seek(state.T);
}

/* ---------------- test hook (private tool; read-only views of what is on screen) ---------------- */

window.__pw = {
  get T() { return state.T; },
  get ready() { return state.ready && !src.worker && src.status(state.T).core === "ready"; },
  get playing() { return state.playing; },
  get rate() { return state.rate; },
  play(rate) { if (rate) setRate(rate); setPlaying(true); },
  pause() { setPlaying(false); },
  jump(T) { jumpTo(T); },
  view: (v) => setView(v),
  select: (d) => select(d),
  info: (on) => toggleInfo(on),
  span: () => src.span,
  stats: () => ({ ...src.stats }),
  drawn() {
    const out = {};
    for (const [d, v] of map.lastViews) {
      const c = map.cars.get(d);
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
