/* =====================================================================
   Curvana & Co — Supabase connection.
   The website reads its products and site settings from this project.

   publishableKey: Supabase → Project Settings → API Keys → "Publishable
   key" (starts with sb_publishable_…). It is meant to be public: the
   database's security rules decide what visitors can see.

   NEVER put the secret / service_role key here (or anywhere on the site).
   It skips every security rule.

   siteUrl: the website's public address, without a / at the end. Links
   in WhatsApp order messages use it (product pages, the order in /admin).
   If the address ever changes, change it here and every message follows
   (and see README → Website address for the other places).
   ===================================================================== */
window.CURVANA_SUPABASE = {
  url: "https://tiiwkceozoyyauiozzky.supabase.co",
  publishableKey: "sb_publishable_4tcnmMTT3Qd0l-x9_EnD8g_txsi2zQi",
  photoBucket: "product-photos",
  siteUrl: "https://curvanaco.lk"
};
