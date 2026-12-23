/* =====================================================================
   Curvana & Co — the dashboard's notification helper (a "service worker")
   Registered by Settings → Notifications → Turn on notifications, for
   /admin/ only. It shows the notifications the "notify" Edge Function
   sends (a new order) and opens the order when one is tapped.
   It doesn't store or change anything else: no offline copy, no caching.
   ===================================================================== */
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (er) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Curvana & Co", {
    body: d.body || "",
    tag: d.tag || undefined,
    renotify: !!d.tag,
    icon: "/apple-touch-icon.png",
    badge: "/favicon-32.png",
    data: { url: d.url || "/admin/" }
  }));
});

/* only addresses in the dashboard, on this site */
function dashboardUrl(u) {
  try {
    var url = new URL(u || "/admin/", self.location.origin);
    if (url.origin === self.location.origin && /^\/admin(\/|$)/.test(url.pathname)) return url.href;
  } catch (e) { /* not an address */ }
  return new URL("/admin/", self.location.origin).href;
}

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var target = dashboardUrl(e.notification.data && e.notification.data.url);
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    var open = list.filter(function (c) { return c.url.indexOf(self.location.origin + "/admin") === 0; })[0];
    if (open && open.navigate) {
      return open.navigate(target).then(function (c) { return (c || open).focus(); }).catch(function () { return self.clients.openWindow(target); });
    }
    return self.clients.openWindow(target);
  }));
});
