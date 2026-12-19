const puppeteer = require("puppeteer-core");
(async () => {
  const end = Date.now() + 55 * 60 * 1000;
  while (Date.now() < end) {
    try {
      const b = await puppeteer.connect({ browserURL: "http://127.0.0.1:9333", defaultViewport: null });
      for (const p of await b.pages()) {
        if (!p.url().startsWith("http://127.0.0.1:5500/admin")) continue;
        const v = await p.evaluate(() => { const d = document.querySelector("[data-view=dash]"), n = document.querySelector("[data-view=denied]"); return d && !d.hidden ? "dash" : n && !n.hidden ? "denied" : ""; }).catch(() => "");
        if (v) { console.log("SIGNED IN: " + v); b.disconnect(); process.exit(0); }
      }
      b.disconnect();
    } catch (e) { /* browser not ready */ }
    await new Promise((r) => setTimeout(r, 3000));
  }
  console.log("TIMED OUT waiting for sign-in"); process.exit(2);
})();
