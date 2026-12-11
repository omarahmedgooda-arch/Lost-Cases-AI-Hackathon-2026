// Frame-exact filming of the game for the trailer: virtual time + one screenshot per frame, piped to ffmpeg.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

export const FPS = 30;
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function startServer({ port = 8810, env = {} } = {}) {
  const server = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), AI_MODE: "offline", GEMINI_API_KEY: "", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stderr.on("data", (d) => process.stdout.write(`[server] ${d}`));
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`http://localhost:${port}/api/health`);
      if (r.ok) return { server, base: `http://localhost:${port}` };
    } catch {
      /* not up yet */
    }
    await sleep(300);
  }
  server.kill();
  throw new Error("server did not start");
}

export async function openGame(base, { width = 1920, height = 1080, lang = "ar", query = "e2e=1", setup, args = [], permissions = [] } = {}) {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required", "--hide-scrollbars", "--force-color-profile=srgb", ...args],
  });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, permissions });
  await context.addInitScript((l) => {
    localStorage.setItem("lc.settings", JSON.stringify({ quality: "high", voices: false, volume: 0, sensitivity: 1 }));
    localStorage.setItem("lc.lang", l);
  }, lang);
  await context.addInitScript({ path: path.join(ROOT, "scripts/capture/vt.js") });
  if (setup) await setup(context);
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("[page error]", String(e)));
  page.on("console", (m) => m.type() === "error" && console.log("[console]", m.text().slice(0, 300)));
  const cdp = await context.newCDPSession(page);
  await page.goto(`${base}/?${query}`);
  return { browser, context, page, cdp };
}

/** Moves virtual time on by whole frames. */
export async function step(page, frames = 1, fps = FPS) {
  for (let i = 0; i < frames; i++) await page.evaluate((ms) => window.__vt.advance(ms), 1000 / fps);
}

/** Steps time until `fn` (run in the page) returns true. */
export async function until(page, fn, arg, { maxSeconds = 30, fps = FPS } = {}) {
  for (let i = 0; i < maxSeconds * fps; i++) {
    if (await page.evaluate(fn, arg)) return true;
    await step(page, 1, fps);
  }
  throw new Error(`timed out: ${String(fn).slice(0, 80)}`);
}

export async function still(cdp, file) {
  const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 92 });
  fs.writeFileSync(file, Buffer.from(data, "base64"));
}

/** One shot = one H.264 file. Frames are only recorded inside rec(); skip() moves time without recording. */
export class Film {
  /** timeScale < 1 films in slow motion (0.5: each recorded frame moves game time by half a frame). */
  constructor(page, cdp, out, { fps = FPS, crf = 14, timeScale = 1 } = {}) {
    this.page = page;
    this.timeScale = timeScale;
    this.cdp = cdp;
    this.out = out;
    this.fps = fps;
    this.crf = crf;
    this.count = 0;
    this.tmp = out.replace(/\.mp4$/, ".part.mp4");
    fs.mkdirSync(path.dirname(out), { recursive: true });
    this.ff = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "image2pipe", "-framerate", String(fps), "-c:v", "mjpeg", "-i", "-",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", String(crf), "-pix_fmt", "yuv420p", "-r", String(fps), this.tmp], { stdio: ["pipe", "inherit", "inherit"] });
    this.done = new Promise((res, rej) => this.ff.on("exit", (code) => (code === 0 ? res() : rej(new Error(`ffmpeg exited ${code}`)))));
  }

  /** Also film a region of the page, re-rendered at `clip.scale` (so small UI text stays sharp in a close-up). */
  addClip(out, clip) {
    const tmp = out.replace(/\.mp4$/, ".part.mp4");
    const ff = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "image2pipe", "-framerate", String(this.fps), "-c:v", "mjpeg", "-i", "-",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", String(this.crf), "-pix_fmt", "yuv420p", "-r", String(this.fps), tmp], { stdio: ["pipe", "inherit", "inherit"] });
    const done = new Promise((res, rej) => ff.on("exit", (code) => (code === 0 ? res() : rej(new Error(`ffmpeg exited ${code}`)))));
    (this.clips ??= []).push({ out, tmp, clip, ff, done });
  }

  async frame() {
    await this.page.evaluate((ms) => window.__vt.advance(ms), (1000 / this.fps) * this.timeScale);
    const { data } = await this.cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 92 });
    if (!this.ff.stdin.write(Buffer.from(data, "base64"))) await new Promise((r) => this.ff.stdin.once("drain", r));
    for (const c of this.clips ?? []) {
      const shot = await this.cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 92, clip: c.clip });
      if (!c.ff.stdin.write(Buffer.from(shot.data, "base64"))) await new Promise((r) => c.ff.stdin.once("drain", r));
    }
    this.count++;
  }

  async rec(seconds) {
    const n = Math.round(seconds * this.fps);
    const t0 = Date.now();
    for (let i = 0; i < n; i++) await this.frame();
    if (process.env.CAPTURE_VERBOSE) console.log(`  ${n} frames in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }

  /** Record while a promise (e.g. a scripted walk) is pending, plus `tail` seconds after. */
  /** Records until `promise` settles (at most `maxSeconds` of film), then `tail` seconds more. */
  async recWhile(promise, tail = 0, maxSeconds = 20) {
    let settled = false;
    promise.then(() => (settled = true), () => (settled = true));
    const limit = Math.round(maxSeconds * this.fps);
    let n = 0;
    while (!settled && n++ < limit) await this.frame();
    if (!settled) console.log(`[film] gave up waiting after ${maxSeconds} s`);
    if (tail) await this.rec(tail);
  }

  async skip(seconds) {
    await step(this.page, Math.round(seconds * this.fps), this.fps);
  }

  async close() {
    this.ff.stdin.end();
    await this.done;
    fs.renameSync(this.tmp, this.out);
    for (const c of this.clips ?? []) {
      c.ff.stdin.end();
      await c.done;
      fs.renameSync(c.tmp, c.out);
      console.log(`saved ${path.relative(ROOT, c.out)} (close-up ${c.clip.width}×${c.clip.height} at ${c.clip.scale}×)`);
    }
    console.log(`saved ${path.relative(ROOT, this.out)} — ${this.count} frames (${(this.count / this.fps).toFixed(2)} s)`);
  }
}

/** Menu → archive → open case 1 → (cinematic) → explore, all in virtual time. */
export async function enterCase(page, { watchIntro = false } = {}) {
  await until(page, () => !!document.querySelector("[data-test=menu-new]") && !!window.__LC, null, { maxSeconds: 60 });
  await page.click("[data-test=menu-new]");
  await step(page, 20);
  await page.click("[data-test=archive-open-c1]");
  await until(page, () => !!document.querySelector(".cinematic:not(.hidden)"), null);
  if (watchIntro) return;
  await page.keyboard.press("Escape");
  await until(page, () => window.__LC.stage === "explore", null, { maxSeconds: 20 });
}
