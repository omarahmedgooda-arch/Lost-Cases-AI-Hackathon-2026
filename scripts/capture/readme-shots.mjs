// Title-screen screenshots for the README, with the AI badge as it looks on the live site (the local server runs
// without a key, so its health check is answered as live). Usage: node scripts/capture/readme-shots.mjs
// Output: docs/screenshots/menu.jpg (Arabic) and docs/screenshots/menu-en.jpg (English), 1920x1080.
import path from "node:path";
import { ROOT, startServer } from "./lib.mjs";
import { chromium } from "playwright-core";

const { server, base } = await startServer({ port: 8823 });
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--hide-scrollbars", "--force-color-profile=srgb"],
});
try {
  for (const [lang, file] of [["ar", "menu.jpg"], ["en", "menu-en.jpg"]]) {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    await ctx.route("**/api/health", (r) =>
      r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, ai: "live", model: "gemini-3.5-flash" }) }),
    );
    await ctx.addInitScript((l) => localStorage.setItem("lc.lang", l), lang);
    const page = await ctx.newPage();
    await page.goto(base + "/", { waitUntil: "load" });
    await page.waitForSelector("[data-test=menu-new]", { timeout: 60000 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(ROOT, "docs", "screenshots", file), quality: 88, type: "jpeg" });
    console.log("saved", file);
    await ctx.close();
  }
} finally {
  await browser.close();
  server.kill();
}
