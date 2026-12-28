/* Predict 2027: sends the two picks to Netlify Forms without leaving the page,
   remembers them on this device, and locks the form at Bahrain Practice 1.
   Without JavaScript the form still posts normally (Netlify handles it). */
(function () {
  var form = document.querySelector("[data-pk-form]");
  if (!form) return;
  var KEY = "jpmj-predict-2027";
  var done = document.querySelector("[data-pk-done]");
  var closed = document.querySelector("[data-pk-closed]");
  var msg = form.querySelector("[data-pk-msg]");
  var btn = form.querySelector("[data-pk-btn]");
  var dl = document.querySelector("[data-pk-deadline]");
  var deadline = new Date(dl.getAttribute("data-pk-deadline"));

  function store() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; }
  }
  function save(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} }

  // a random id for this device, so a changed pick replaces the earlier one when counted
  var st = store();
  if (!st.entry) {
    st.entry = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
      : String(Date.now()) + Math.random().toString(36).slice(2);
    save(st);
  }
  form.querySelector("[data-pk-entry]").value = st.entry;

  // the deadline in the reader's own time zone too
  try {
    var local = deadline.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZoneName: "short" });
    dl.querySelector("[data-pk-local]").textContent = " (" + local + " where you are)";
  } catch (e) {}

  function showDone() {
    var s = store();
    done.querySelector("[data-pk-mine]").innerHTML = "<b>" + esc(s.wdc) + "</b> for the Drivers' title, <b>" + esc(s.wcc) + "</b> for the Constructors'.";
    form.hidden = true;
    done.hidden = false;
  }
  function esc(t) { var d = document.createElement("div"); d.textContent = t || ""; return d.innerHTML; }

  if (Date.now() >= deadline.getTime()) {
    form.hidden = true;
    closed.hidden = false;
    if (st.wdc) { done.hidden = false; done.querySelector("[data-pk-mine]").innerHTML = "You picked <b>" + esc(st.wdc) + "</b> and <b>" + esc(st.wcc) + "</b>."; done.querySelector("[data-pk-again]").hidden = true; done.querySelector("p:not(.pk-mine)").hidden = true; done.querySelector(".pk-kicker").textContent = "Your picks"; }
    return;
  }

  // restore earlier picks so "change my picks" starts from them
  ["wdc", "wcc"].forEach(function (k) {
    if (!st[k]) return;
    var r = form.querySelector('input[name="' + k + '"][value="' + (window.CSS && CSS.escape ? CSS.escape(st[k]) : st[k]) + '"]');
    if (r) r.checked = true;
  });
  if (st.wdc && st.wcc && st.sent) showDone();
  // arrived back from a no-JavaScript-style post
  if (/[?&]sent=1/.test(location.search) && st.wdc) showDone();

  done.querySelector("[data-pk-again]").addEventListener("click", function () {
    done.hidden = true;
    form.hidden = false;
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  form.addEventListener("submit", function (ev) {
    if (Date.now() >= deadline.getTime()) { ev.preventDefault(); msg.textContent = "Sorry, picks closed at Practice 1."; return; }
    var fd = new FormData(form);
    if (!fd.get("wdc") || !fd.get("wcc")) return; // the browser's own "required" message shows
    ev.preventDefault();
    btn.disabled = true;
    msg.textContent = "Sending…";
    var body = new URLSearchParams(fd).toString();
    fetch("/", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: body })
      .then(function (r) {
        if (!r.ok) throw new Error(r.status);
        var s = store();
        s.wdc = fd.get("wdc"); s.wcc = fd.get("wcc"); s.sent = new Date().toISOString();
        save(s);
        msg.textContent = "";
        showDone();
        done.scrollIntoView({ behavior: "smooth", block: "start" });
      })
      .catch(function () {
        msg.textContent = "That didn't go through. Check your connection and try again.";
      })
      .then(function () { btn.disabled = false; });
  });
})();
