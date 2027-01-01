// JP Pit Wall view layer: the timing tower.
// Renders the store's tower rows (via tower-cells.mjs) in the store's order. Keyed rows; a cell is
// touched only when its text or class changes, so playback stays cheap. No values are computed.
import { towerCells, gapHeads } from "./tower-cells.mjs";
import { safeColour } from "./states.mjs";
import { TOWER_COLUMNS, TOWER_TEMPLATE, headText } from "./tower-columns.mjs";

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

export class TimingTower {
  constructor(host, { onSelect }) {
    this.host = host;
    this.onSelect = onSelect || (() => {});
    this.rows = new Map();
    this.order = "";
    this.selected = null;
    this.head = h("div", "tw-head");
    this.body = h("div", "tw-body");
    this.mask = h("div", "tw-mask");
    this.mask.hidden = true;
    host.append(this.head, this.body, this.mask);
    // one grid template for the header and every row, built from the column list (tower-columns.mjs);
    // pitwall.css sets each column's width per layout
    host.style.setProperty("--tw-template", TOWER_TEMPLATE);
    this.heads = null;
  }

  _header(heads) {
    const key = heads.join("|");
    if (this.heads === key) return;
    this.heads = key;
    // "timed" (qualifying, practice: BEST and GAP) or "race" (INT and GAP): the compact layout keeps BEST
    this.host.dataset.kind = heads[0] === "BEST" ? "timed" : "race";
    this.head.replaceChildren(...TOWER_COLUMNS.map((col) => h("span", col.cls, headText(col, heads))));
  }

  /** Mark the tower as waiting for the moment selected: values hidden, never last moment's. */
  loading(text) {
    this.host.classList.toggle("is-loading", !!text);
    this.mask.hidden = !text;
    if (text) this.mask.textContent = text;
  }

  select(d) {
    this.selected = d;
    for (const [k, r] of this.rows) r.el.classList.toggle("is-sel", k === d);
  }

  render(snapshot) {
    const session = { ...snapshot.session, format: snapshot.session.format };
    this._header(gapHeads(session));
    const seen = new Set();
    const els = [];
    for (const row of snapshot.tower) {
      const c = towerCells(row, session);
      let r = this.rows.get(row.driver);
      if (!r) r = this._make(row);
      seen.add(row.driver);
      this._update(r, c);
      els.push(r.el);
    }
    for (const [d, r] of this.rows) if (!seen.has(d)) { r.el.remove(); this.rows.delete(d); }
    const order = snapshot.tower.map((r) => r.driver).join(",");
    if (order !== this.order) { this.order = order; this.body.append(...els); }
  }

  _make(row) {
    const el = h("div", "tw-row");
    el.dataset.driver = row.driver;
    el.tabIndex = 0;
    const r = { el, last: {}, s: [] };
    // one cell per column, in the column list's order
    for (const col of TOWER_COLUMNS) {
      const e = h("span", col.cls);
      el.appendChild(e);
      if (col.key === "drv") { r.bar = h("i", "bar"); r.code = h("b", "code"); r.team = h("em", "team"); e.append(r.bar, r.code, r.team); }
      else if (col.key === "ty") { r.ty = e; r.tyB = h("i", "cmp"); r.tyA = h("span", "age"); e.append(r.tyB, r.tyA); }
      else if (col.key === "last") r.lastLap = e;
      else if (/^s[123]$/.test(col.key)) r.s.push(e);
      else r[col.key] = e;
    }
    el.addEventListener("click", () => this.onSelect(row.driver));
    el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.onSelect(row.driver); } });
    if (row.driver === this.selected) el.classList.add("is-sel");
    this.rows.set(row.driver, r);
    return r;
  }

  _update(r, c) {
    const set = (key, node, text, cls, title) => {
      const v = `${text}\u0001${cls}\u0001${title}`;
      if (r.last[key] === v) return;
      r.last[key] = v;
      node.textContent = text === null || text === undefined ? "–" : text;
      node.dataset.v = cls === "pending" ? "pending" : text === null || text === undefined ? "none" : cls || "";
      if (title !== undefined) node.title = title || "";
    };
    set("pos", r.pos, c.pos ?? "–", "", "");
    set("bar", r.bar, "", "", "");
    if (r.last.colour !== c.colour) { r.last.colour = c.colour; r.bar.style.background = safeColour(c.colour); }
    set("code", r.code, c.code, "", "");
    set("team", r.team, c.team || "", "", "");
    r.el.title = `${c.name || c.code}${c.team ? " · " + c.team : ""}`;
    set("st", r.st, c.status ? c.status.t : "", c.status ? c.status.k : "", c.status ? c.status.title : "");
    set("a", r.a, c.a.t, c.a.stale ? "stale" : "", c.a.title);
    set("b", r.b, c.b.t, c.b.stale ? "stale" : "", c.b.title);
    set("lap", r.lap, c.lap, "", c.lap ? `On lap ${c.lap}` : "");
    set("last", r.lastLap, c.last.t, c.last.cls, c.last.title);
    for (let i = 0; i < 3; i++) {
      const s = c.sectors[i] || { t: null, cls: "none", state: "none" };
      set("s" + i, r.s[i], s.t, s.cls, s.state === "pending" ? "Sector in progress" : s.state === "none" ? "No time" : "");
    }
    const key = c.tyre ? `${c.tyre.compound}|${c.tyre.age}|${c.tyre.title}` : "none";
    if (r.last.ty !== key) {
      r.last.ty = key;
      r.tyB.textContent = c.tyre ? c.tyre.t : "–";
      r.tyB.dataset.c = c.tyre ? c.tyre.compound : "none";
      r.tyA.textContent = c.tyre && c.tyre.age !== null ? String(c.tyre.age) : "";
      r.ty.title = c.tyre ? c.tyre.title : "No tyre information";
    }
    set("pit", r.pit, c.pits.t ?? "", c.pits.inPit ? "in" : "", c.pits.title);
    const cls = `${c.dim ? "1" : "0"}${c.finished ? "1" : "0"}`;
    if (r.last.cls !== cls) { r.last.cls = cls; r.el.classList.toggle("is-dim", c.dim); r.el.classList.toggle("is-fin", c.finished); }
  }
}
