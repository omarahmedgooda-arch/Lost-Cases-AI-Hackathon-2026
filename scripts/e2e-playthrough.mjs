// Full playthrough in a real browser: menu → intro → tomb → evidence → notebook → interrogation → board → ending.
// Usage: npm run build && npm run e2e            (uses your installed Google Chrome)
//        CHROME_PATH=/path/to/chrome npm run e2e  (any Chromium)
// Screenshots go to test-results/. Exits non-zero if any check fails.
import { spawn } from "node:child_process";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { startMockGemini } from "./mock-gemini.mjs";

const PORT = Number(process.env.E2E_PORT || 8790);
const BASE = `http://localhost:${PORT}`;
const OUT = process.env.E2E_LIVE_MOCK ? "test-results/live" : "test-results";
fs.mkdirSync(OUT, { recursive: true });

const checks = [];
const check = (name, ok, detail = "") => {
  checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
};

// E2E_LIVE_MOCK=1 runs the live AI path against a local mock of the Gemini API (no key, no network).
const LIVE = !!process.env.E2E_LIVE_MOCK;
const mock = LIVE ? await startMockGemini(Number(process.env.E2E_MOCK_PORT || 8799)) : null;
const serverEnv = LIVE
  ? { ...process.env, PORT: String(PORT), AI_MODE: "auto", GEMINI_API_KEY: "mock-key", GEMINI_BASE_URL: mock.url, AI_TIMEOUT_MS: "8000" }
  : { ...process.env, PORT: String(PORT), AI_MODE: "offline", GEMINI_API_KEY: "" };
const server = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], { env: serverEnv, stdio: ["ignore", "pipe", "pipe"] });
server.stdout.on("data", (d) => process.stdout.write(`[server] ${d}`));
server.stderr.on("data", (d) => process.stdout.write(`[server] ${d}`));

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return r.json();
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("server did not start");
}

const launchOpts = {
  headless: process.env.HEADED ? false : true,
  args: ["--autoplay-policy=no-user-gesture-required", ...(process.env.SWIFTSHADER ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : [])],
};
if (process.env.CHROME_PATH) launchOpts.executablePath = process.env.CHROME_PATH;
else launchOpts.channel = "chrome";

let browser;
try {
  const health = await waitForServer();
  check("server starts", health.ok, `AI mode: ${health.ai}`);
  if (LIVE) check("live AI mode is on (mock Gemini)", health.ai === "live", health.ai);
  browser = await chromium.launch(launchOpts);
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, permissions: [] });
  await context.addInitScript((voices) => {
    localStorage.setItem("lc.settings", JSON.stringify({ quality: "low", voices, volume: 0.2, sensitivity: 1 }));
    if (!localStorage.getItem("lc.lang")) localStorage.setItem("lc.lang", "ar");
  }, LIVE);
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  page.on("pageerror", (e) => consoleErrors.push(String(e)));
  const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
  const lc = (expr, arg) => page.evaluate(expr, arg);
  const waitStage = (s, ms = 60000) => page.waitForFunction((st) => window.__LC?.stage === st, s, { timeout: ms });

  await page.goto(`${BASE}/?e2e=1`);
  await page.waitForSelector("[data-test=menu-new]", { timeout: 60000 });
  await page.waitForTimeout(1500);
  await shot("01-menu");
  check("main menu shows", await page.isVisible("[data-test=menu-new]"));

  await page.click("[data-test=menu-new]");
  await page.waitForSelector("[data-test=archive]:not(.hidden)", { timeout: 10000 });
  await page.waitForTimeout(1200);
  await shot("01b-archive");
  check("the archive shows seven cases", (await page.locator(".ar-page").count()) === 7);
  check("only the first case is open", (await page.locator(".ar-page.open").count()) === 1 && (await page.locator(".ar-page.sealed").count()) === 6);
  await page.locator(".ar-dot").nth(6).click();
  await page.waitForTimeout(1200);
  await shot("01c-archive-sealed");
  await page.locator(".ar-dot").nth(0).click();
  await page.waitForTimeout(1000);
  await page.click("[data-test=archive-open-c1]");
  await page.waitForSelector(".cinematic:not(.hidden)", { timeout: 20000 });
  await page.waitForTimeout(4500);
  await shot("02-intro");
  check("opening cinematic plays", await page.isVisible(".cinematic"));
  await page.keyboard.press("Escape");
  await waitStage("explore");
  await page.waitForTimeout(1200);
  await shot("03-forecourt");
  check("player enters the investigation", (await lc(() => window.__LC.stage)) === "explore");

  // Movement: walk forward with W and check the position changed.
  const before = await lc(() => window.__LC.position);
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(900);
  await page.keyboard.up("KeyW");
  const after = await lc(() => window.__LC.position);
  check("WASD movement works", Math.hypot(after[0] - before[0], after[2] - before[2]) > 0.3, `moved ${Math.hypot(after[0] - before[0], after[2] - before[2]).toFixed(2)} m`);

  // Mouse look (needs pointer lock, which a headless browser may refuse).
  await page.mouse.click(640, 360);
  await page.waitForTimeout(400);
  if (await lc(() => window.__LC.pointerLocked)) {
    const y0 = await lc(() => window.__LC.yaw);
    await page.mouse.move(840, 360, { steps: 8 });
    await page.waitForTimeout(200);
    const y1 = await lc(() => window.__LC.yaw);
    check("mouse look turns the camera", Math.abs(y1 - y0) > 0.1, `yaw ${y0.toFixed(2)} → ${y1.toFixed(2)}`);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    if (await page.isVisible("[data-test=pause-resume]")) await page.click("[data-test=pause-resume]");
  } else {
    console.log("SKIP  mouse look — this browser refused pointer lock (headless)");
  }

  // Walk from the forecourt through the doorway into the tomb's hall, on foot.
  await lc(() => window.__LC.walk(11, 1.6));
  await page.keyboard.down("KeyW");
  for (let i = 0; i < 60; i++) {
    await page.waitForTimeout(250);
    if ((await lc(() => window.__LC.cell)) === "hall") break;
  }
  await page.keyboard.up("KeyW");
  const cell = await lc(() => window.__LC.cell);
  check("the player walks into the tomb", cell === "hall", `standing in: ${cell}`);
  await shot("03b-inside-hall");

  const collect = async (id, n) => {
    await lc((x) => window.__LC.lookAt(x), id);
    await page.waitForTimeout(400);
    const focused = await lc(() => window.__LC.focused);
    check(`looking at ${id} focuses it`, focused === id, `focused=${focused}`);
    await page.keyboard.press("KeyE");
    await page.waitForSelector("[data-test=evidence-card]", { state: "visible", timeout: 15000 });
    if (n === 1) await shot("04-evidence-card");
    await page.waitForTimeout(400);
    await page.click("[data-test=card-close]");
    await page.waitForSelector("[data-test=evidence-card]", { state: "hidden", timeout: 5000 });
  };
  await collect("ev_inspection", 0);
  await collect("ev_breach", 1);
  await page.waitForTimeout(300);
  await shot("05-tunnel");
  await collect("ev_toolmarks", 2);
  const collected = await lc(() => window.__LC.collected);
  check("three evidence points collected", collected.length === 3, collected.join(", "));

  // Notebook + Ask Thoth (grounded answer, then an honest "unknown").
  await page.keyboard.press("Tab");
  await page.waitForSelector("[data-test=notebook]", { state: "visible" });
  await page.waitForTimeout(600);
  const items = await page.$$eval(".nb-item", (els) => els.length);
  check("evidence appears in the notebook", items === 3, `${items} items`);
  await page.fill("[data-test=thoth-input]", "مين باسر؟");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("[data-test=thoth-answer] .badge"), null, { timeout: 15000 });
  await shot("06-notebook");
  await page.fill("[data-test=thoth-input]", "مين بنى أهرامات الجيزة؟");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("[data-test=thoth-answer] .badge-unknown"), null, { timeout: 15000 });
  check("unsupported historical question gets UNKNOWN", true);
  await page.keyboard.press("Tab");
  await page.waitForSelector("[data-test=notebook]", { state: "hidden" });

  await collect("ev_coffins", 3);
  await shot("07-burial-chamber");
  await collect("ev_queen", 4);

  // Interrogation.
  await lc(() => window.__LC.lookAt("npc"));
  await page.waitForTimeout(500);
  check("the suspect can be approached", (await lc(() => window.__LC.focused)) === "npc");
  await page.keyboard.press("KeyE");
  await page.waitForSelector("[data-test=interrogation]", { state: "visible", timeout: 20000 });
  await page.waitForTimeout(2500);
  await shot("08-interrogation-start");
  const modeLive = await page.$(".iv-mode.mode-live");
  check(LIVE ? "interrogation shows LIVE AI mode" : "interrogation shows OFFLINE fallback mode", LIVE ? !!modeLive : !modeLive);

  const npcLines = async () => page.$$eval(".iv-entry.npc .iv-text", (els) => els.map((e) => e.textContent));
  const ask = async (text, evidence) => {
    const n = (await npcLines()).length;
    if (evidence) {
      await page.click("[data-test=iv-evidence]");
      await page.click(`[data-test=iv-tray] [data-id=${evidence}]`);
    }
    await page.fill("[data-test=iv-input]", text);
    await page.keyboard.press("Enter");
    await page.waitForFunction((k) => document.querySelectorAll(".iv-entry.npc .iv-text").length > k, n, { timeout: 30000 });
    await page.waitForTimeout(650);
    const lines = await npcLines();
    const strategy = await page.textContent("[data-test=iv-strategy]");
    return { line: lines[lines.length - 1], strategy };
  };
  const a1 = await ask("انت مين وبتشتغل إيه؟");
  const a2 = await ask("إزاي دخلتوا المقبرة؟");
  check("different questions get different answers", a1.line !== a2.line, `${a1.line?.slice(0, 40)} / ${a2.line?.slice(0, 40)}`);
  const a3 = await ask("إزاي دخلتوا المقبرة؟");
  check("a repeated question gets no confession", !/اعتراف/.test(a3.strategy ?? ""), a3.strategy);
  const a4 = await ask("انت الحرامي");
  check("an accusation without evidence is pushed back", /اعتراض|Pushback/.test(a4.strategy ?? ""), a4.strategy);
  const a5 = await ask("والنفق ده؟", "ev_breach");
  const revealed = await page.$$eval(".iv-revealed", (els) => els.length);
  check("evidence changes his answer (partial confession)", revealed >= 1, a5.strategy);
  await shot("09-interrogation-admission");
  const a5b = await ask("إزاي دخلتوا المقبرة تاني؟");
  check("he remembers what he already admitted", /تعاون جزئي|Partial cooperation/.test(a5b.strategy ?? "") && (LIVE || /نب آمون/.test(a5b.line ?? "")), `${a5b.strategy} — ${a5b.line?.slice(0, 50)}`);
  if (LIVE) {
    // Simulate an AI outage for one turn: the game must answer anyway, from its offline lines, and say so.
    mock.state.failDialogue = 10;
    const down = await ask("طب كنتوا كام واحد؟");
    mock.state.failDialogue = 0;
    const flagged = await page.$$eval(".iv-entry.npc .iv-fallback", (els) => els.length);
    check("an AI outage does not break the interrogation (labelled fallback)", !!down.line && flagged > 0, down.line?.slice(0, 40));
  }
  const a6 = await ask("مين بنى أهرامات الجيزة؟");
  check("out-of-scope question gets an uncertain answer", /لا يعرف|Does not know/.test(a6.strategy ?? ""), a6.strategy);
  await ask("والتوابيت المحروقة دي؟", "ev_coffins");
  await ask("ومدفن الملكة؟", "ev_queen");
  await ask("قول الحقيقة كلها", "ev_toolmarks");
  const sources = await page.$$eval(".iv-claims .sources li", (els) => els.length);
  check("historical claims show source references", sources > 0, `${sources} source lines`);

  // Microphone with no permission: the game must stay playable by keyboard.
  await page.dispatchEvent("[data-test=iv-mic]", "pointerdown");
  await page.waitForTimeout(800);
  await page.dispatchEvent("[data-test=iv-mic]", "pointerup");
  await page.waitForTimeout(1500);
  const after2 = await ask("ليه حد يعمل كده؟");
  check("still playable by keyboard after a denied microphone", !!after2.line);
  await shot("10-interrogation-late");

  await page.waitForSelector("[data-test=iv-end]:not([disabled])", { timeout: 10000 });
  await page.click("[data-test=iv-end]");
  await page.waitForSelector("[data-test=board]", { state: "visible" });
  await page.waitForSelector(".board-row", { timeout: 15000 });
  await page.waitForTimeout(600);
  await shot("11-board");
  const answers = { b_inspection: "DOCUMENTED", b_tunnel: "DOCUMENTED", b_fire: "DOCUMENTED", b_queen: "DOCUMENTED", b_bribe: "DOCUMENTED", b_beating: "DOCUMENTED", b_skill: "INFERRED", b_hunger: "INFERRED", b_perspective: "INFERRED", b_paweraa: "DOCUMENTED", b_site: "DISPUTED", b_fate: "UNKNOWN", b_reliable: "UNKNOWN" };
  const rows = await page.$$eval(".board-row[data-id]", (els) => els.map((e) => e.getAttribute("data-id")));
  for (const id of rows) {
    await page.click(`.board-row[data-id=${id}] button[data-cls=${answers[id]}]`);
  }
  await page.click("[data-test=board-submit]");
  await page.waitForSelector("[data-test=board-continue]", { timeout: 15000 });
  await page.waitForTimeout(500);
  await shot("12-report");
  const bad = await page.$$eval(".board-row.result.bad", (els) => els.map((e) => e.getAttribute("data-id")));
  check("the report marks a disputed claim placed as documented", bad.includes("b_paweraa"), bad.join(","));
  await page.click("[data-test=board-continue]");
  await page.waitForSelector(".cinematic:not(.hidden)", { timeout: 10000 });
  await page.waitForTimeout(3000);
  await shot("13-ending");
  await page.keyboard.press("Escape");
  await page.waitForSelector("[data-test=end]", { state: "visible", timeout: 15000 });
  await page.waitForTimeout(800);
  await shot("14-end");
  check("the player can finish the episode", await page.isVisible("[data-test=end]"));

  const js = await page.evaluate(() => [...document.scripts].map((s) => s.textContent ?? "").join("\n"));
  const bundle = await (await fetch(`${BASE}/`)).text();
  check("no API key in the page", !/AIza[0-9A-Za-z_-]{20,}/.test(js + bundle));
  const relevant = consoleErrors.filter((e) => !/favicon|Failed to load resource.*(404|409)|SpeechRecognition|speech/i.test(e));
  check("no critical console errors", relevant.length === 0, relevant.slice(0, 3).join(" | "));
} catch (e) {
  check("playthrough completed", false, String(e?.stack || e));
} finally {
  await browser?.close();
  server.kill();
  if (mock) {
    check("the game called the AI for analysis and dialogue", mock.calls.length > 5, `${mock.calls.length} calls`);
    mock.server.close();
  }
}

const failed = checks.filter((c) => !c.ok);
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(checks, null, 2));
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
process.exit(failed.length ? 1 : 0);
