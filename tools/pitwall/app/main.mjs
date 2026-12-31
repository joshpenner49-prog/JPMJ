// JP Pit Wall: the replay command centre (private).
// The controller: owns the replay clock, asks the replay engine (src/replay.mjs, unchanged from
// 1A) for the authoritative state at that moment, and hands it to the views. Views only present
// what the snapshot says; nothing here computes timing, positions or locations.
import { ReplaySource, httpLoader } from "/pitwall/src/replay.mjs";
import { CircuitMap } from "./view/map.mjs";
import { fmtClock, fmtUtc, FLAG_WORDS, KEY, KEY_NO_LOCATION } from "./view/states.mjs";

const q = new URLSearchParams(location.search);
const SESSION = (q.get("session") || "11326").replace(/[^\w-]/g, "");
const $ = (sel) => document.querySelector(`[data-bind="${sel}"]`);
const root = document.querySelector(".pw");

const TYPE_WORDS = { RACE: "Race", SPRINT: "Sprint", Q: "Qualifying", SQ: "Sprint qualifying", FP1: "Practice 1", FP2: "Practice 2", FP3: "Practice 3" };
const FRESH_ROWS = [["session", "Session"], ["timing", "Timing"], ["positions", "Positions"], ["race_control", "Race control"], ["weather", "Weather"], ["telemetry", "Telemetry"]];

const state = { T: 0, playing: false, rate: 4, selected: null, hover: null, lastFrame: 0, lastKey: "", ready: false };
let src, map;

boot().catch((e) => fail(`Could not open session ${SESSION}: ${e.message}`));

async function boot() {
  src = await ReplaySource.open(httpLoader(`/pitwall/data/pack/${SESSION}/`));
  const m = src.manifest.session;
  const [trackmap, geometry] = await Promise.all([
    fetch(`/site/data/trackmap/${m.circuit_id}.json`).then((r) => { if (!r.ok) throw new Error(`no circuit trace for ${m.circuit_id}`); return r.json(); }),
    src.geometry().catch(() => null),
  ]);

  // header
  $("event").textContent = m.event.replace(/^Formula 1 /, "").replace(/ \d{4}$/, "") + ` ${m.season}`;
  const day = new Date(m.scheduled_start).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  $("meta").textContent = [m.circuit_name, TYPE_WORDS[m.type] || m.type, day, m.laps_scheduled ? `${m.laps_scheduled} laps` : null].filter(Boolean).join(" · ");
  $("clock-k").textContent = m.format === "timed" ? "Remaining" : "Race time";
  document.title = `JP Pit Wall · ${m.circuit_name} ${TYPE_WORDS[m.type] || m.type}`;

  map = new CircuitMap($("map"), {
    trackmap,
    pitLane: geometry ? geometry.pit_lane : null,
    onSelect: (d) => select(d === state.selected ? null : d),
    onHover: (d) => { state.hover = d; drawTip(); },
  });
  drawKey(!!geometry);

  // where to start: ?t= (ISO or ms), else the start of the session
  const span = src.span;
  const tq = q.get("t");
  const startT = tq ? (/^\d+$/.test(tq) ? Number(tq) : Date.parse(tq)) : null;
  state.T = clampT(startT && !isNaN(startT) ? startT : firstStart() ?? span.from);
  state.rate = Number(q.get("rate")) || 4;
  document.querySelector('[data-act="speed"]').value = String(state.rate);
  if (q.get("view") === "pit") setView("pit");
  if (q.get("sel")) select(Number(q.get("sel")));
  if (q.get("labels") === "0") toggleLabels();
  wire();
  root.dataset.state = "ready";
  await src.seek(state.T);
  if (q.get("play") === "1") setPlaying(true);
  requestAnimationFrame(frame);
}

/** Default start: the scheduled start of the session (from the manifest). */
function firstStart() {
  return src.manifest.session.scheduled_start ?? null;
}

function clampT(T) { return Math.min(src.span.to - 1, Math.max(src.span.from, T)); }

function frame(now) {
  const dt = state.lastFrame ? Math.min(0.25, (now - state.lastFrame) / 1000) : 0;
  state.lastFrame = now;
  if (state.playing) {
    state.T = clampT(state.T + dt * 1000 * state.rate);
    if (state.T >= src.span.to - 1) setPlaying(false);
    src.prefetch(state.T, state.rate);
  }
  if (!src.worker) src.seek(state.T); // cheap when loaded; loads, compacts or rebuilds when not
  draw();
  requestAnimationFrame(frame);
}

/** Draw the authoritative state at state.T. */
function draw() {
  const T = state.T;
  const { status, snapshot } = src.snapshot(T);
  root.dataset.core = status.core;
  root.dataset.positions = status.positions;
  drawTransport(T);
  if (!snapshot) {
    // nothing known for this moment yet: show no cars rather than the last moment's
    map.render([], T);
    setMapStatus(status.core === "error" ? "error" : "loading", status.core === "error" ? "Session data failed to load" : `Loading ${fmtUtc(T)} UTC…`);
    setBanner(status.core === "error" ? "error" : null, status.core === "error" ? status.errors.join(" · ") : "");
    state.ready = false;
    return;
  }
  state.ready = status.positions === "ready" || status.positions === "unavailable";
  const s = snapshot.session;
  const views = map.render(snapshot.tower, T);
  setMapStatus(
    status.positions === "loading" ? "loading" : status.positions === "error" ? "error" : status.positions === "unavailable" ? "info" : null,
    status.positions === "loading" ? "Loading positions…" : status.positions === "error" ? "Positions failed to load" : "No positions for this session",
  );
  root.dataset.suspended = s.suspended ? "1" : "0";
  setBanner(s.suspended ? "red" : null, s.suspended ? `Red flag · session suspended${s.clock && s.clock.suspended_s ? "" : ""}` : "");

  // header
  // the store's suspended state wins: a red flag can arrive as a session suspension without a red track status
  const flag = s.suspended ? "red" : s.status === "finished" || s.status === "ended" ? "chequered" : s.track_status || (s.status === "started" ? "green" : null);
  const fl = $("flag");
  fl.dataset.flag = flag || "none";
  fl.textContent = flag ? FLAG_WORDS[flag] || flag : s.status === "not_started" || !s.status ? "Not started" : s.status;
  const mode = snapshot.freshness.session && snapshot.freshness.session.label;
  const md = $("mode");
  md.dataset.mode = mode === "HISTORICAL" ? "historical" : mode === "SIMULATED" ? "simulated" : "live";
  md.textContent = mode === "HISTORICAL" ? "Historical replay" : mode === "SIMULATED" ? "Simulated" : mode || "–";
  $("lap").textContent = s.lap && s.lap.current ? `${s.lap.current}${s.lap.total ? " / " + s.lap.total : ""}` : "–";
  const c = s.clock || {};
  $("clock").textContent = c.remaining_s !== null && c.remaining_s !== undefined ? fmtClock(c.remaining_s) : fmtClock(c.elapsed_s);

  // panels: redraw only when what they show changes (cheap check)
  const key = snapshot.tower.map((r) => `${r.driver}:${r.position}:${views.get(r.driver).short}:${views.get(r.driver).draw}:${views.get(r.driver).why}`).join("|") + `|${snapshot.race_control.length}|${status.positions}`;
  if (key !== state.lastKey) {
    state.lastKey = key;
    drawOrder(snapshot.tower, views);
    drawOffmap(snapshot.tower, views);
    drawRc(snapshot.race_control);
  }
  drawFresh(snapshot.freshness, status);
  drawTip(snapshot);
  window.__pw.last = { T, status, views };
}

/* ---------------- panels ---------------- */

function drawOrder(rows, views) {
  const ol = $("order");
  ol.replaceChildren(...rows.map((r) => {
    const v = views.get(r.driver);
    const li = document.createElement("li");
    li.dataset.driver = r.driver;
    if (r.driver === state.selected) li.classList.add("is-sel");
    const st = v.short;
    li.innerHTML = `<span class="p">${r.position ?? "–"}</span><span class="sw" style="background:${r.colour || "#888"}"></span><span class="c">${r.code}</span><span class="st" data-k="${!v.draw ? "none" : v.kind.includes("pit") ? "pit" : v.kind.startsWith("stopped") ? "stop" : ""}">${st}</span>`;
    li.addEventListener("click", () => select(r.driver === state.selected ? null : r.driver));
    return li;
  }));
}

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

/* ---------------- temporary transport (the full controls are milestone 1D) ---------------- */

function drawTransport(T) {
  const span = src.span;
  const r = document.querySelector('[data-act="scrub"]');
  if (!state.scrubbing) r.value = String(Math.round(((T - span.from) / (span.to - span.from)) * 1000));
  $("time").textContent = `${fmtUtc(T)} UTC`;
}

function setPlaying(on) {
  state.playing = on;
  const b = document.querySelector('[data-act="play"]');
  b.textContent = on ? "❚❚" : "▶";
  b.setAttribute("aria-label", on ? "Pause" : "Play");
}

function select(d) {
  state.selected = d;
  map.select(d);
  for (const li of $("order").children) li.classList.toggle("is-sel", Number(li.dataset.driver) === d);
}

function setView(v) {
  map.fit(v);
  for (const b of document.querySelectorAll("[data-view]")) b.classList.toggle("is-on", b.dataset.view === v);
}

function toggleLabels() {
  map.setLabels(!map.labels);
  document.querySelector("[data-labels]").classList.toggle("is-on", map.labels);
}

function wire() {
  document.querySelector('[data-act="play"]').addEventListener("click", () => setPlaying(!state.playing));
  document.querySelector('[data-act="speed"]').addEventListener("change", (e) => { state.rate = Number(e.target.value); });
  for (const b of document.querySelectorAll("[data-jump]")) b.addEventListener("click", () => jumpTo(state.T + Number(b.dataset.jump) * 1000));
  const r = document.querySelector('[data-act="scrub"]');
  r.addEventListener("input", () => { state.scrubbing = true; const span = src.span; jumpTo(span.from + (Number(r.value) / 1000) * (span.to - span.from)); });
  r.addEventListener("change", () => { state.scrubbing = false; });
  for (const b of document.querySelectorAll("[data-view]")) b.addEventListener("click", () => setView(b.dataset.view));
  document.querySelector("[data-labels]").classList.toggle("is-on", map.labels);
  document.querySelector("[data-labels]").addEventListener("click", toggleLabels);
  addEventListener("keydown", (e) => {
    if (e.target.closest("input, select")) return;
    if (e.key === " ") { e.preventDefault(); setPlaying(!state.playing); }
    else if (e.key === "ArrowLeft") jumpTo(state.T - (e.shiftKey ? 60000 : 10000));
    else if (e.key === "ArrowRight") jumpTo(state.T + (e.shiftKey ? 60000 : 10000));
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
  play(rate) { if (rate) state.rate = rate; setPlaying(true); },
  pause() { setPlaying(false); },
  jump(T) { jumpTo(T); },
  view: (v) => setView(v),
  select: (d) => select(d),
  span: () => src.span,
  drawn() {
    const out = {};
    for (const [d, v] of map.lastViews) {
      const c = map.cars.get(d);
      out[d] = { draw: v.draw, x: v.x, y: v.y, kind: v.kind, delayed: v.delayed, label: v.label, shown: !!(c && c.shown), transform: c ? c.g.getAttribute("transform") : null, dataKind: c ? c.g.dataset.kind : null };
    }
    return out;
  },
  last: null,
};
