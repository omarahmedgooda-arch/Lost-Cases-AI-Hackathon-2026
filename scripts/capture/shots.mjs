// Films the gameplay shots for the trailer. Usage: node scripts/capture/shots.mjs <shot> [<shot> ...]
// Needs a fresh `npm run build`. Output: capture/<shot>.mp4 (1920x1080, 30 fps).
import path from "node:path";
import { Film, ROOT, enterCase, openGame, startServer, step, until } from "./lib.mjs";

const OUT = path.join(ROOT, "capture");
const film = (page, cdp, name, opts) => new Film(page, cdp, path.join(OUT, `${name}.mp4`), opts);
const lc = (page, fn, ...args) => page.evaluate(([f, a]) => window.__LC[f](...a), [fn, args]);

const SHOTS = {
  /** SCENE 03 — the crime scene: hall, tunnel + evidence card, coffins, queen, notebook. */
  async tomb({ page, cdp }) {
    await enterCase(page);
    await lc(page, "hud", false);
    // 1. The outer hall of Nebamun's tomb, walking slowly towards the robbers' breach.
    await lc(page, "aim", 10.2, 8.4, 14.0, 0.9, 13.2);
    await step(page, 6);
    let f = film(page, cdp, "s03_hall");
    await f.recWhile(lc(page, "path", [[10.2, 8.4], [11.3, 9.4], [12.5, 10.6]], 4.2, [[14.0, 0.9, 13.2], [14.0, 0.8, 13.4]]), 0.3);
    await f.close();
    // 2. Down the tunnel to the chisel marks; the evidence card opens.
    await lc(page, "aim", 14.0, 13.4, 14.1, -0.4, 19.5);
    await step(page, 6);
    f = film(page, cdp, "s03_tunnel");
    await f.recWhile(lc(page, "path", [[14.0, 13.4], [14.0, 16.2], [14.15, 19.25]], 3.6, [[14.1, -0.4, 19.5], [14.4, -0.6, 20.2], [14.75, -0.95, 20.45]]), 0.25);
    await page.keyboard.press("KeyE");
    await f.rec(2.6);
    await f.close();
    await page.click("[data-test=card-close]");
    await step(page, 12);
    // 3. The king's burial chamber: burnt coffins, a slow push in.
    await lc(page, "aim", 10.0, 22.4, 12.6, -1.35, 25);
    await step(page, 6);
    f = film(page, cdp, "s03_coffins");
    await f.recWhile(lc(page, "path", [[10.0, 22.4], [10.8, 23.1], [11.5, 23.7]], 3.6, [[12.6, -1.35, 25], [12.6, -1.4, 25]]), 0.2);
    await f.close();
    // 4. The queen's empty burial.
    await lc(page, "aim", 5.5, 22.7, 3.9, -1.05, 23.6);
    await step(page, 6);
    f = film(page, cdp, "s03_queen");
    await f.recWhile(lc(page, "path", [[5.5, 22.7], [5.35, 23.5], [5.2, 24.4]], 3.0, [[3.9, -1.05, 23.6], [3.8, -1.1, 23.7]]), 0.2);
    await f.close();
    // 5. The investigation notebook with the evidence just recorded.
    await lc(page, "lookAt", "ev_coffins");
    await step(page, 8);
    await page.keyboard.press("KeyE");
    await until(page, () => !!document.querySelector("[data-test=evidence-card]:not(.hidden)"), null);
    await step(page, 20);
    await page.click("[data-test=card-close]");
    await step(page, 15);
    await page.keyboard.press("Tab");
    f = film(page, cdp, "s03_notebook");
    await f.rec(4.0);
    await f.close();
  },

  /** SCENE 04 — the opening cinematic (study, book, Thoth), filmed at half speed. */
  async intro({ page, cdp }) {
    await enterCase(page, { watchIntro: true });
    await lc(page, "subs", false);
    await lc(page, "render", false);
    const f = film(page, cdp, "s04_intro_half", { timeScale: 0.5 });
    await f.rec(34);
    await f.close();
  },

  /** SCENE 07 — the report board (statements being classified), the report, then Thoth at the end. Offline AI. */
  async board({ page, cdp }) {
    await enterCase(page);
    await lc(page, "hud", false);
    await lc(page, "render", false);
    for (const id of ["ev_inspection", "ev_breach", "ev_toolmarks", "ev_coffins", "ev_queen"]) {
      await lc(page, "lookAt", id);
      await step(page, 4);
      await page.keyboard.press("KeyE");
      await until(page, () => !!document.querySelector("[data-test=evidence-card]:not(.hidden)"), null);
      await step(page, 10);
      await page.click("[data-test=card-close]");
      await step(page, 10);
    }
    await lc(page, "lookAt", "npc");
    await step(page, 6);
    await page.keyboard.press("KeyE");
    await until(page, () => !!document.querySelector("[data-test=interrogation]:not(.hidden)"), null, { maxSeconds: 40 });
    await step(page, 60);
    const ask = async (q, ev) => {
      const n = await page.$$eval(".iv-entry.npc .iv-text", (els) => els.length);
      if (ev) {
        await page.click("[data-test=iv-evidence]");
        await step(page, 4);
        await page.click(`[data-test=iv-tray] [data-id=${ev}]`);
      }
      await page.fill("[data-test=iv-input]", q);
      await page.keyboard.press("Enter");
      await until(page, (k) => document.querySelectorAll(".iv-entry.npc .iv-text").length > k, n, { maxSeconds: 30 });
      await step(page, 20);
    };
    await ask("انت مين وبتشتغل إيه؟");
    await ask("إزاي دخلتوا المقبرة؟");
    await ask("والنفق ده؟", "ev_breach");
    await ask("والتوابيت المحروقة دي؟", "ev_coffins");
    await ask("ومدفن الملكة؟", "ev_queen");
    await ask("قول الحقيقة كلها", "ev_toolmarks");
    await until(page, () => !document.querySelector("[data-test=iv-end]")?.disabled, null, { maxSeconds: 20 });
    await page.click("[data-test=iv-end]");
    await until(page, () => document.querySelectorAll(".board-row[data-id]").length > 0, null, { maxSeconds: 30 });
    await lc(page, "render", true);
    await step(page, 30);
    let f = film(page, cdp, "s07_board");
    await f.rec(0.8);
    const picks = [["b_inspection", "DOCUMENTED"], ["b_tunnel", "DOCUMENTED"], ["b_paweraa", "DISPUTED"], ["b_fate", "UNKNOWN"], ["b_skill", "INFERRED"]];
    for (const [id, cls] of picks) {
      const sel = `.board-row[data-id=${id}] button[data-cls=${cls}]`;
      if (await page.$(sel)) {
        await page.$eval(`.board-row[data-id=${id}]`, (el) => el.scrollIntoView({ block: "center" }));
        await page.click(sel);
      }
      await f.rec(0.75);
    }
    await f.rec(0.6);
    await f.close();
    // Fill in the rest, submit, film the report and the ending with Thoth.
    const answers = { b_inspection: "DOCUMENTED", b_tunnel: "DOCUMENTED", b_fire: "DOCUMENTED", b_queen: "DOCUMENTED", b_bribe: "DOCUMENTED", b_beating: "DOCUMENTED", b_skill: "INFERRED", b_hunger: "INFERRED", b_perspective: "INFERRED", b_paweraa: "DISPUTED", b_site: "DISPUTED", b_fate: "UNKNOWN", b_reliable: "UNKNOWN" };
    for (const id of await page.$$eval(".board-row[data-id]", (els) => els.map((e) => e.getAttribute("data-id")))) {
      const sel = `.board-row[data-id=${id}] button[data-cls=${answers[id] || "UNKNOWN"}]`;
      if (await page.$(sel)) await page.click(sel);
    }
    await page.click("[data-test=board-submit]");
    await until(page, () => !!document.querySelector("[data-test=board-continue]"), null, { maxSeconds: 30 });
    await step(page, 10);
    f = film(page, cdp, "s07_report");
    await page.$eval(".board-panel", (el) => el.scrollTo({ top: 0 }));
    await f.rec(2.5);
    await f.close();
    await page.click("[data-test=board-continue]");
    f = film(page, cdp, "s07_ending");
    await lc(page, "subs", false);
    await f.rec(7.0);
    await f.close();
  },

  /** SCENE 06 — the archive: pages of the seven cases turning. */
  async archive({ page, cdp }) {
    await until(page, () => !!document.querySelector("[data-test=menu-new]") && !!window.__LC, null, { maxSeconds: 60 });
    await lc(page, "render", false);
    await lc(page, "openArchive", 0);
    await step(page, 30);
    const f = film(page, cdp, "s06_archive");
    await f.rec(0.8);
    for (let i = 1; i < 7; i++) {
      await lc(page, "archivePage", i);
      await f.rec(i === 6 ? 1.6 : 0.85);
    }
    await f.close();
  },
};

const names = process.argv.slice(2);
if (!names.length || names.some((n) => !SHOTS[n])) {
  console.log(`shots: ${Object.keys(SHOTS).join(", ")}`);
  process.exit(1);
}
const { server, base } = await startServer();
try {
  for (const name of names) {
    const t0 = Date.now();
    console.log(`── ${name}`);
    const g = await openGame(base);
    try {
      await SHOTS[name](g);
    } finally {
      await g.browser.close();
    }
    console.log(`── ${name} done in ${((Date.now() - t0) / 60000).toFixed(1)} min`);
  }
} finally {
  server.kill();
}
