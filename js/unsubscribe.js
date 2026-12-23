/* =====================================================================
   Curvana & Co — the unsubscribe page (unsubscribe.html)
   /unsubscribe?e=<the address, coded>&t=<a check code>
   The button asks the "notify" function (Supabase) to stop all emails to
   the address. It checks the code, so only the real link works.
   ===================================================================== */
(function () {
  "use strict";
  var CFG = window.CURVANA_SUPABASE || {};
  var box = document.querySelector("[data-unsub]");
  if (!box) return;
  var text = box.querySelector("[data-unsub-text]"), go = box.querySelector("[data-unsub-go]"), msg = box.querySelector("[data-unsub-msg]");
  var q = new URLSearchParams(location.search), e = q.get("e") || "", t = q.get("t") || "";

  function decode(s) {
    try {
      s = s.replace(/-/g, "+").replace(/_/g, "/");
      var bin = atob(s + "===".slice((s.length + 3) % 4)), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder().decode(bytes).trim().toLowerCase();
    } catch (er) { return ""; }
  }
  var email = /^[A-Za-z0-9_-]{4,400}$/.test(e) && /^[A-Za-z0-9_-]{10,60}$/.test(t) ? decode(e) : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    text.textContent = "This unsubscribe link isn’t complete. Please use the link at the bottom of our email again, or message us on WhatsApp and we’ll take you off our list.";
    return;
  }
  text.textContent = "";
  text.append("Stop all emails from Curvana & Co to ");
  var b = document.createElement("strong"); b.textContent = email; text.append(b, "?");
  go.hidden = false;

  go.addEventListener("click", async function () {
    go.disabled = true;
    msg.textContent = "Unsubscribing…";
    var ok = false, bad = false;
    try {
      var r = await fetch(String(CFG.url || "").replace(/\/+$/, "") + "/functions/v1/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: CFG.publishableKey || "" },
        body: JSON.stringify({ action: "unsubscribe", e: e, t: t })
      });
      ok = r.ok;
      bad = r.status === 400;
    } catch (er) { /* no connection */ }
    if (ok) {
      go.hidden = true;
      msg.textContent = "";
      text.textContent = "";
      text.append("Done. ");
      var s = document.createElement("strong"); s.textContent = email;
      text.append(s, " won’t get any more emails from us, and any back-in-stock requests for it are cancelled. Changed your mind? Ask for a back-in-stock email on any product again.");
      var h = document.querySelector("[data-unsub-title]");
      if (h) { h.textContent = "You’re unsubscribed"; h.focus(); }
      var lead = document.querySelector("[data-unsub-lead]"); if (lead) lead.hidden = true;
      return;
    }
    go.disabled = false;
    msg.textContent = bad ? "This link didn’t work (it may have been changed). Please use the link in our email again, or message us on WhatsApp."
      : "That didn’t go through: please check your connection and try again.";
  });
})();
