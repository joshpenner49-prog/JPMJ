/* ============================================================
   SEASON HUB
   Runs before script.js: points the countdown at the next Grand Prix
   weekend, marks finished and next rounds, and shows session times in
   the reader's own time zone (or the track's, which the page is built with).
   ============================================================ */
(function () {
  const raw = document.getElementById("sh-schedule");
  if (!raw) return;
  let events = [];
  try { events = JSON.parse(raw.textContent); } catch (e) { return; }
  const now = Date.now();
  const t = (s) => new Date(s).getTime();

  // ---- countdown: the next race weekend that is not over (testing aside) ----
  const races = events.filter((e) => !/testing/i.test(e.event));
  const next = races.find((e) => e.sessions.length && t(e.sessions[e.sessions.length - 1].end) > now);
  const clock = document.querySelector("[data-countdown]");
  if (clock && next) {
    clock.setAttribute("data-event", next.event);
    clock.setAttribute("data-countdown", next.sessions[0].start);
    clock.setAttribute("data-sessions", JSON.stringify(next.sessions.map((s) => ({
      name: s.name, start: s.start, mins: Math.round((t(s.end) - t(s.start)) / 60000),
    }))));
    const label = document.querySelector("[data-countdown-label]");
    if (label && next !== races[0]) {
      label.innerHTML = "";
      label.append("Next session: ");
      const b = document.createElement("strong"); b.textContent = next.sessions[0].name; label.append(b);
      label.append(" · " + next.event);
    }
  }

  // ---- finished and next rounds ----
  let marked = false;
  document.querySelectorAll(".sh-ev").forEach((li) => {
    const end = t(li.dataset.end), start = t(li.dataset.start);
    const tag = li.querySelector(".sh-ev-now");
    if (end && end < now) { li.classList.add("is-past"); return; }
    if (li.classList.contains("sh-ev--test")) return;
    if (!marked && tag) {
      marked = true; li.classList.add("is-next"); tag.hidden = false;
      tag.textContent = start <= now ? "Race weekend now" : "Next up";
    }
  });

  // ---- time zones ----
  const fmt = (() => {
    try {
      return new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
    } catch (e) { return null; }
  })();
  const times = [...document.querySelectorAll(".sh-s-time")];
  times.forEach((el) => { el.dataset.track = el.innerHTML; });
  const note = document.querySelector("[data-tz-note]");
  function show(mode) {
    if (!fmt) mode = "track";
    times.forEach((el) => {
      if (mode === "track") { el.innerHTML = el.dataset.track; return; }
      const parts = fmt.formatToParts(new Date(el.getAttribute("datetime")));
      const get = (k) => (parts.find((p) => p.type === k) || {}).value || "";
      const ap = get("dayPeriod");
      el.textContent = `${get("weekday")} ${get("day")} ${get("month")} · ${get("hour")}:${get("minute")}${ap ? " " + ap : ""} `;
      const z = document.createElement("small"); z.textContent = get("timeZoneName"); el.append(z);
    });
    document.querySelectorAll("[data-tz]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tz === mode)));
    if (note) note.textContent = mode === "track" ? "Times shown at the track, with its offset from UTC." : "Times shown in your time zone.";
    try { localStorage.setItem("jpmj-tz", mode); } catch (e) { /* private mode: fine */ }
  }
  let pref = "local";
  try { pref = localStorage.getItem("jpmj-tz") || "local"; } catch (e) { /* keep default */ }
  show(pref);
  document.querySelectorAll("[data-tz]").forEach((b) => b.addEventListener("click", () => show(b.dataset.tz)));
})();
