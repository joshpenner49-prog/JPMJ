// JP Pit Wall view layer: the side panels (driver, race control, session).
// Renders the plain-data models (driver-model, rc-model, session-model) into the side column. A pane
// is rewritten only when its text changes. Nothing is computed here.
import { RC_FILTERS } from "./rc-model.mjs";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
const kv = (rows, cls = "ps-kv") => `<dl class="${cls}">${rows.map((r) => `<dt>${esc(r.k)}</dt><dd${r.cls ? ` data-v="${esc(r.cls)}"` : ""}${r.note || r.title ? ` title="${esc(r.note || r.title)}"` : ""}>${esc(r.v ?? r.t)}${r.note && r.showNote ? `<small>${esc(r.note)}</small>` : ""}</dd>`).join("")}</dl>`;
const carChip = (c) => `<button type="button" class="ps-car" data-car="${c.driver}" data-src="${esc(c.source)}" title="${c.source === "provider" ? "Car tagged by race control" : "Car named in the message text (link added by JP Pit Wall)"}"><i style="background:${esc(c.colour)}"></i>${esc(c.code)}</button>`;

export function renderDriver(m, roster) {
  if (!m) {
    return `<div class="ps-empty"><p>Select a car on the map or in the timing tower, or choose one here.</p><div class="ps-roster">${roster.map((d) => `<button type="button" class="ps-car" data-car="${d.driver}" data-src="provider"><i style="background:${esc(d.colour)}"></i>${esc(d.code)}</button>`).join("")}</div></div>`;
  }
  const t = m.tyre;
  return `<div class="pd" data-driver="${m.driver}">
  <header class="pd-head" style="--team:${esc(m.colour)}">
    <div class="pd-id"><span class="pd-no" data-k="number">${esc(m.number)}</span><div><div class="pd-name" data-k="name">${esc(m.name)}</div><div class="pd-team"><span data-k="code">${esc(m.code)}</span> · <span data-k="team">${esc(m.team)}</span></div></div></div>
    <div class="pd-pos"><span data-k="pos">${esc(m.pos)}</span><small data-k="pos_note">${esc(m.pos_note)}</small></div>
    <button type="button" class="pd-x" data-act="deselect" aria-label="Close driver panel" title="Close (Esc)">×</button>
  </header>
  <div class="pd-state"><span class="pd-status" data-k="status" data-v="${esc(m.status_k)}">${esc(m.status)}</span><span data-k="location">${esc(m.location)}</span><small data-k="location_detail">${esc(m.location_detail)}</small></div>
  <section class="ps-sec"><h3>Timing</h3><dl class="pd-grid">${m.timing.map((r) => `<div data-k="t:${esc(r.k)}" title="${esc(r.title)}"><dt>${esc(r.k)}</dt><dd data-v="${esc(r.cls)}">${esc(r.t)}</dd></div>`).join("")}</dl>
    <div class="pd-sectors" title="Sector times of the lap shown, as revealed by this moment"><span class="pd-sl" data-k="sector_lap">${m.sector_lap ? `Lap ${m.sector_lap}` : "Sectors"}</span>${m.sectors.map((s) => `<span data-k="s:${s.k}" data-v="${esc(s.cls)}"><small>${s.k}</small>${esc(s.t)}</span>`).join("")}</div></section>
  <section class="ps-sec"><h3>Tyres</h3>${t.none ? `<p class="ps-note" data-k="tyre">${esc(t.none)}</p>` : `<div class="pd-tyre" data-k="tyre"><span class="cmp cmp-lg" data-c="${esc(t.compound)}">${esc(t.letter)}</span><div><b>${esc(t.word)}</b> · ${esc(t.age)}${t.derived ? ` <span class="ps-derived" title="Tyre age is derived from stints and laps">derived</span>` : ""}<small>${esc(t.stint)}${t.this_stint ? " · " + esc(t.this_stint) : ""}</small></div></div>`}
    ${m.stints.length ? `<ol class="pd-stints" data-k="stints">${m.stints.map((s) => `<li${s.current ? ' class="is-now"' : ""}><span class="cmp" data-c="${esc(s.compound)}">${esc(s.letter)}</span>${esc(s.laps)}${s.used ? `<small>${esc(s.used)}</small>` : ""}</li>`).join("")}</ol>` : ""}</section>
  <section class="ps-sec"><h3>Pit stops</h3>${m.pits_note ? `<p class="ps-note" data-k="pits_note">${esc(m.pits_note)}</p>` : ""}
    ${m.pits.length ? `<table class="pd-pits" data-k="pits"><thead><tr><th>#</th><th>Lap</th><th title="Time the car left the pit lane (UTC, published)">Out</th><th title="Time in the pit lane (published)">Lane</th><th title="Stationary time (provider; may have been added after the session)">Stop*</th></tr></thead><tbody>${m.pits.map((p) => `<tr><td>${p.n}</td><td>${esc(p.lap)}</td><td>${esc(p.exit)}</td><td>${esc(p.lane)}</td><td>${esc(p.stop)}</td></tr>`).join("")}</tbody></table><p class="ps-foot">* Stationary time as the provider has it; it may have been added after the session.</p>` : ""}</section>
  ${m.result ? `<section class="ps-sec"><h3>Result</h3>${kv([{ k: "Position", v: m.result.pos }, { k: "Status", v: m.result.status }, { k: "Gap", v: m.result.gap }, { k: "Laps", v: m.result.laps }, ...(m.result.points !== null ? [{ k: "Points", v: m.result.points }] : [])], "ps-kv pd-result")}</section>` : ""}
  ${m.segments.length ? `<section class="ps-sec"><h3>Qualifying</h3><dl class="ps-kv" data-k="segments">${m.segments.map((s) => `<dt>${esc(s.seg)}</dt><dd${s.out ? ' data-v="out"' : ""}>${esc(s.t)}${s.out ? " · eliminated" : ""}</dd>`).join("")}</dl></section>` : ""}
  <section class="ps-sec"><h3>Race control about ${esc(m.code)} <span class="ps-n" data-k="rc_n">${m.rc.length}</span></h3>${m.rc.length ? `<ul class="rc-list rc-list--mini" data-k="rc">${m.rc.map((r) => `<li data-id="${esc(r.id)}"><div class="rc-meta"><span class="rc-t">${esc(r.time)}</span>${r.lap !== null ? `<span>L${esc(r.lap)}</span>` : ""}${r.source === "message" ? `<span class="ps-derived" title="This car is named in the message text; the link is added by JP Pit Wall">named in text</span>` : ""}</div><p class="rc-msg">${esc(r.message)}</p></li>`).join("")}</ul>` : `<p class="ps-note">No messages about this car by this moment.</p>`}</section>
</div>`;
}

export function renderRc(model, filter, selectedCode, available) {
  const chips = [...RC_FILTERS.map(([k, label]) => [k, label]), ...(selectedCode ? [["car", selectedCode]] : [])]
    .map(([k, label]) => `<button type="button" class="rc-f${k === filter ? " is-on" : ""}" data-filter="${k}" aria-pressed="${k === filter}">${esc(label)} <span>${model.counts[k] ?? 0}</span></button>`).join("");
  let body;
  if (!available) body = `<p class="ps-note" data-k="rc-empty">Race-control messages are not available for this session.</p>`;
  else if (!model.total) body = `<p class="ps-note" data-k="rc-empty">No messages published by this moment.</p>`;
  else if (!model.items.length) body = `<p class="ps-note" data-k="rc-empty">No messages of this type by this moment.</p>`;
  else body = `<ul class="rc-list" data-k="rc">${model.items.map((r) => `<li data-id="${esc(r.id)}" data-kind="${esc(r.kind)}"${r.about ? ' class="is-about"' : ""}>
<div class="rc-meta"><span class="rc-t">${esc(fmt(r.t))}</span>${r.lap ? `<span class="rc-lap">${esc(r.lap)}</span>` : ""}<span class="rc-type" data-src="${r.type_source}" title="${esc(r.type_title)}">${esc(r.type)}</span>${r.scope ? `<span class="rc-scope">${esc(r.scope)}</span>` : ""}</div>
<p class="rc-msg">${esc(r.message)}</p>${r.cars.length ? `<div class="rc-cars">${r.cars.map(carChip).join("")}</div>` : ""}</li>`).join("")}</ul>`;
  return `<div class="rc-filters" role="group" aria-label="Filter messages">${chips}</div>${body}
<p class="ps-legend"><b>Published by race control:</b> message text, time (UTC), lap, flag. <b>Added by JP Pit Wall</b> (dashed outline): type labels for messages without a flag, and cars named in the text.</p>`;
}
const fmt = (t) => new Date(t).toISOString().slice(11, 19);

export function renderSession(m) {
  const streams = `<dl class="ps-kv ps-streams">${m.streams.map((r) => `<dt>${esc(r.k)}</dt><dd data-v="${esc(r.cls)}">${esc(r.v)}${r.note ? `<small>${esc(r.note)}</small>` : ""}</dd>`).join("")}</dl>`;
  const p = m.positions;
  return `<section class="ps-sec"><h3>Session</h3>${kv(m.session.map((r) => ({ ...r, showNote: !!r.note })))}</section>
<section class="ps-sec"><h3>Data at this moment</h3>${streams}</section>
<section class="ps-sec"><h3>Positions</h3><div class="ps-counts" data-k="pos-counts"><span><b>${p.current}</b> current</span><span${p.delayed ? ' data-v="warn"' : ""}><b>${p.delayed}</b> delayed</span><span${p.none ? ' data-v="warn"' : ""}><b>${p.none}</b> not on the map</span></div>
${p.off.length ? `<ul class="ps-off" data-k="off">${p.off.map((o) => `<li><button type="button" class="ps-car" data-car="${o.driver}" data-src="provider"><i style="background:${esc(o.colour)}"></i>${esc(o.code)}</button><span>${esc(o.why)}</span></li>`).join("")}</ul>` : `<p class="ps-note">Every car has a current position.</p>`}</section>
${m.weather ? `<section class="ps-sec"><h3>Weather</h3>${kv(m.weather, "ps-kv ps-kv--2")}</section>` : `<section class="ps-sec"><h3>Weather</h3><p class="ps-note">No weather reading by this moment.</p></section>`}
<section class="ps-sec"><h3>Source</h3>${kv(m.source)}</section>
<section class="ps-sec"><h3>Limitations</h3><ul class="ps-limits" data-k="limits">${m.limits.map((x) => `<li>${esc(x)}</li>`).join("")}${m.standing.map((x) => `<li class="is-std">${esc(x)}</li>`).join("")}</ul></section>`;
}
