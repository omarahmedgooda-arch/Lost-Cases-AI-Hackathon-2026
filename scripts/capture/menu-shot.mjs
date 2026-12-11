// Opens the title screen in a headless browser, clicks once (to start the theme), toggles the music
// button twice and takes a screenshot after the backdrop has changed. Usage: node scripts/capture/menu-shot.mjs
import { startServer } from "./lib.mjs";
import { chromium } from "playwright-core";
const { server, base } = await startServer({ port: 8822 });
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--hide-scrollbars", "--force-color-profile=srgb", "--autoplay-policy=no-user-gesture-required"] });
try {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { localStorage.setItem("lc.lang", "ar"); });
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  await page.goto(base + "/", { waitUntil: "load" });
  await page.waitForSelector("[data-test=menu-new]", { timeout: 60000 });
  await page.mouse.click(300, 900);
  await page.waitForTimeout(2500);
  const theme = await page.evaluate(async () => { const r = await fetch("/media/music/menu_theme.mp3"); return r.status + " " + (await r.arrayBuffer()).byteLength; });
  await page.click("[data-test=menu-music]");
  await page.waitForTimeout(500);
  const musicSetting = await page.evaluate(() => JSON.parse(localStorage.getItem("lc.settings") || "{}").music);
  await page.click("[data-test=menu-music]");
  await page.waitForTimeout(11500);
  await page.screenshot({ path: "/tmp/menu_ar2.jpg", quality: 85, type: "jpeg" });
  console.log("theme", theme, "music after one toggle:", musicSetting, "errors:", JSON.stringify(errs));
} finally {
  await browser.close();
  server.kill();
}
