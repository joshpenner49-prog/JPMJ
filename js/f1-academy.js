/* F1 Academy pages: the days-to-go line and the driver-file filter.
   Both are extras: without JavaScript the pages show the dates and every file. */
(function () {
  "use strict";

  // ---- days to go (dates only: session times are not published yet)
  function ymd(s) { var p = s.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  var today = new Date(); today = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  document.querySelectorAll("[data-countdown]").forEach(function (el) {
    var start = ymd(el.getAttribute("data-countdown")), end = ymd(el.getAttribute("data-end"));
    var days = Math.round((start - today) / 864e5), out;
    if (today > end) out = "This round is over.";
    else if (today >= start) out = "Race weekend: on now.";
    else if (days === 1) out = "Starts tomorrow.";
    else out = days + " days to go.";
    el.querySelector("[data-days]").textContent = out;
  });

  // ---- filter driver files by F1 partner
  var chips = document.querySelector("[data-chips]"), list = document.querySelector("[data-files]");
  if (!chips || !list) return;
  chips.hidden = false;
  var msg = document.querySelector("[data-filter-msg]");
  chips.addEventListener("click", function (e) {
    var b = e.target.closest("[data-filter]"); if (!b) return;
    var f = b.getAttribute("data-filter"), shown = 0;
    chips.querySelectorAll("[data-filter]").forEach(function (c) { c.setAttribute("aria-pressed", c === b ? "true" : "false"); });
    list.querySelectorAll(".fa-file").forEach(function (li) {
      var on = !f || li.getAttribute("data-partner") === f;
      li.hidden = !on; if (on) shown++;
    });
    if (msg) msg.textContent = (f ? b.textContent + ": " : "All drivers: ") + shown + (shown === 1 ? " driver" : " drivers") + " shown.";
  });
})();
