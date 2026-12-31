// JP Pit Wall view layer: the replay timeline.
// Shows where the selected moment sits in the recording, what is already downloaded, and session
// facts known by that moment (race start, red-flag periods, the finish): nothing later is marked,
// so the timeline never gives away what happens next. Scrubbing reports times; the controller seeks.
const fmt = (t) => new Date(t).toISOString().slice(11, 19);

export class Timeline {
  constructor(host, { span, scheduledStart, onScrub, onScrubEnd }) {
    this.span = span;
    this.onScrub = onScrub;
    this.onScrubEnd = onScrubEnd || (() => {});
    host.innerHTML = "";
    const d = (cls, parent = this.track) => { const e = document.createElement("div"); e.className = cls; parent.appendChild(e); return e; };
    this.track = document.createElement("div");
    this.track.className = "tl-track";
    this.track.setAttribute("role", "slider");
    this.track.setAttribute("aria-label", "Replay time");
    this.track.tabIndex = 0;
    host.appendChild(this.track);
    this.loaded = d("tl-loaded");
    this.marks = d("tl-marks");
    this.fill = d("tl-fill");
    this.thumb = d("tl-thumb");
    this.hover = d("tl-hover", host);
    this.hover.hidden = true;
    this.ends = d("tl-ends", host);
    this.ends.innerHTML = `<span>${fmt(span.from)}</span><span>${fmt(span.to)} UTC</span>`;
    this.sched = scheduledStart && scheduledStart > span.from && scheduledStart < span.to ? scheduledStart : null;
    this._wire();
    this._loadedKey = "";
    this._marksKey = "";
  }

  x(t) { return ((t - this.span.from) / (this.span.to - this.span.from)) * 100; }

  /**
   * @param T            the moment shown
   * @param o.loaded     [[from,to]] downloaded ranges
   * @param o.facts      { started_t, suspensions: [[from,to|null]], finished_t } known at T (from the snapshot)
   * @param o.loading    true while the moment shown is not loaded yet
   */
  render(T, o = {}) {
    const p = this.x(T);
    this.fill.style.width = p + "%";
    this.thumb.style.left = p + "%";
    this.track.classList.toggle("is-loading", !!o.loading);
    this.track.setAttribute("aria-valuetext", `${fmt(T)} UTC`);
    const lk = JSON.stringify(o.loaded || []);
    if (lk !== this._loadedKey) {
      this._loadedKey = lk;
      this.loaded.innerHTML = (o.loaded || []).map(([a, b]) => `<i style="left:${this.x(a)}%;width:${Math.max(0.15, this.x(b) - this.x(a))}%"></i>`).join("");
    }
    const f = o.facts || {};
    const mk = JSON.stringify([f.started_t, f.suspensions, f.finished_t, this.sched]);
    if (mk !== this._marksKey) {
      this._marksKey = mk;
      const out = [];
      if (this.sched && !f.started_t) out.push(`<b class="m-sched" style="left:${this.x(this.sched)}%" title="Scheduled start ${fmt(this.sched)} UTC"></b>`);
      if (f.started_t) out.push(`<b class="m-start" style="left:${this.x(f.started_t)}%" title="Started ${fmt(f.started_t)} UTC"></b>`);
      for (const [a, b] of f.suspensions || []) out.push(`<i class="m-red" style="left:${this.x(a)}%;width:${Math.max(0.25, this.x(b ?? T) - this.x(a))}%" title="Red flag from ${fmt(a)} UTC"></i>`);
      if (f.finished_t) out.push(`<b class="m-fin" style="left:${this.x(f.finished_t)}%" title="Finished ${fmt(f.finished_t)} UTC"></b>`);
      this.marks.innerHTML = out.join("");
    }
  }

  _wire() {
    const t = this.track;
    const at = (cx) => {
      const r = t.getBoundingClientRect();
      const f = Math.min(1, Math.max(0, (cx - r.left) / r.width));
      return Math.round(this.span.from + f * (this.span.to - this.span.from - 1));
    };
    let drag = false;
    t.addEventListener("pointerdown", (e) => { drag = true; t.setPointerCapture(e.pointerId); t.classList.add("is-drag"); this.onScrub(at(e.clientX)); });
    t.addEventListener("pointermove", (e) => {
      const r = t.getBoundingClientRect();
      this.hover.hidden = false;
      this.hover.style.left = Math.min(r.width - 30, Math.max(30, e.clientX - r.left)) + "px";
      this.hover.textContent = fmt(at(e.clientX));
      if (drag) this.onScrub(at(e.clientX));
    });
    t.addEventListener("pointerleave", () => { if (!drag) this.hover.hidden = true; });
    const end = () => { if (!drag) return; drag = false; t.classList.remove("is-drag"); this.hover.hidden = true; this.onScrubEnd(); };
    t.addEventListener("pointerup", end);
    t.addEventListener("pointercancel", end);
  }
}
