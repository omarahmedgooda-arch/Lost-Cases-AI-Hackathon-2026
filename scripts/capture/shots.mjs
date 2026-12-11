// Films the gameplay shots for the trailer. Usage: node scripts/capture/shots.mjs <shot> [<shot> ...]
// Needs a fresh `npm run build`. Output: capture/<shot>.mp4 (1920x1080, 30 fps).
import fs from "node:fs";
import path from "node:path";
import { Film, ROOT, enterCase, openGame, startServer, step, until } from "./lib.mjs";

const OUT = path.join(ROOT, "capture");
const film = (page, cdp, name, opts) => new Film(page, cdp, path.join(OUT, `${name}.mp4`), opts);
const lc = (page, fn, ...args) => page.evaluate(([f, a]) => window.__LC[f](...a), [fn, args]);

/**
 * Serves a recorded live AI session (capture/live_session.json) in place of the server's API, call by call.
 * Interrogation turns are held until the shot releases them, so the "thinking" moment can be filmed.
 */
async function replaySession(context, file) {
  const rec = JSON.parse(fs.readFileSync(file, "utf8"));
  const queues = {};
  for (const c of rec.calls) (queues[c.path] ||= []).push(c);
  const held = [];
  const used = [];
  await context.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    if (p === "/api/health") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(rec.health) });
    if (p === "/api/episode") return route.continue();
    const q = queues[p];
    if (p === "/api/evidence" && (!q || !q.length)) {
      // The notebook's list is exactly the evidence collected so far, as the collect calls returned it.
      const views = rec.calls.filter((c) => c.path === "/api/evidence/collect" && c.status === 200).map((c) => (typeof c.res === "string" ? JSON.parse(c.res) : c.res).evidence);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ evidence: views }) });
    }
    if (!q || !q.length) {
      console.log(`[replay] no recorded response for ${p}`);
      return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "not recorded" }) });
    }
    const c = q.shift();
    used.push(p);
    const fulfill = () => route.fulfill({ status: c.status, contentType: "application/json", body: c.res });
    if (p === "/api/interrogation/turn") held.push(fulfill);
    else await fulfill();
  });
  return {
    async release() {
      for (let i = 0; i < 50 && !held.length; i++) await new Promise((r) => setTimeout(r, 100));
      const f = held.shift();
      if (f) await f();
      else console.log("[replay] nothing to release");
    },
    used,
  };
}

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

  /** SCENE 05, two shots again (the tomb still, then his arrival with a slower push-in), without any subtitle
   *  on screen: the evidence is found first, exactly as in the full run, because he only enters after that. */
  async s05_extra({ page, cdp }) {
    await enterCase(page);
    await lc(page, "hud", false);
    await lc(page, "render", false);
    for (const id of ["ev_inspection", "ev_breach", "ev_toolmarks"]) {
      await lc(page, "lookAt", id);
      await step(page, 4);
      await page.keyboard.press("KeyE");
      await until(page, () => !!document.querySelector("[data-test=evidence-card]:not(.hidden)"), null);
      await step(page, 10);
      await page.click("[data-test=card-close]");
      await step(page, 10);
    }
    await lc(page, "subs", false);
    // Thoth's remark about the tool marks, the "interrogate" prompt and the objective toast would sit over
    // these two cinematic shots (the teaser adds its own titles), so hide them.
    await page.addStyleTag({ content: ".hud-remark, .hud-prompt, .hud-toasts { visibility: hidden !important; }" });
    await step(page, 30);
    await lc(page, "render", true);
    await lc(page, "aim", 13.6, 12.6, 10.0, 1.2, 9.0);
    await step(page, 6);
    let f = film(page, cdp, "s05_tomb");
    await f.rec(3.8);
    await f.close();
    await lc(page, "aim", 11.0, 11.6, 11.0, 1.15, 8.4);
    await step(page, 4);
    f = film(page, cdp, "s05_arrive");
    await lc(page, "materialize");
    await f.recWhile(lc(page, "path", [[11.0, 11.6], [11.0, 10.5]], 6.0, [[11.0, 1.15, 8.4]]), 0.3);
    await f.close();
  },

  /** SCENE 05 — the live AI interrogation, replayed exactly from a recorded session on the deployed game. */
  interrogation: {
    options: {
      args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
      permissions: ["microphone"],
    },
    async before(context) {
      this.replay = await replaySession(context, path.join(OUT, "live_session.json"));
    },
    async run({ page, cdp }) {
      const replay = this.replay;
      await enterCase(page);
      await lc(page, "hud", false);
      await lc(page, "render", false);
      for (const id of ["ev_inspection", "ev_breach", "ev_toolmarks"]) {
        await lc(page, "lookAt", id);
        await step(page, 4);
        await page.keyboard.press("KeyE");
        await until(page, () => !!document.querySelector("[data-test=evidence-card]:not(.hidden)"), null);
        await step(page, 10);
        await page.click("[data-test=card-close]");
        await step(page, 10);
      }
      await lc(page, "render", true);
      // 0a. The investigation notebook with the three pieces of evidence (for the cuts under the narrator).
      await page.keyboard.press("Tab");
      await step(page, 14);
      let f = film(page, cdp, "s05_journal");
      await f.rec(3.0);
      await f.close();
      await page.keyboard.press("Tab");
      await step(page, 14);
      // 1. He appears in the tomb and walks up (filmed cleanly, without captions, by the s05_extra shot; here the
      // same moves only bring the game to the same point, unrendered).
      await lc(page, "render", false);
      await lc(page, "aim", 11.0, 11.4, 11.0, 1.15, 8.4);
      await step(page, 4);
      await lc(page, "materialize");
      {
        let done = false;
        lc(page, "path", [[11.0, 11.4], [11.0, 10.6]], 3.2, [[11.0, 1.15, 8.4]]).then(() => (done = true), () => (done = true));
        for (let i = 0; i < 30 * 10 && !done; i++) await step(page, 1);
      }
      await step(page, 6);
      await lc(page, "render", true);
      // 2. The interrogation opens.
      await lc(page, "lookAt", "npc");
      await step(page, 4);
      f = film(page, cdp, "s05_open");
      await f.rec(0.3);
      await page.keyboard.press("KeyE");
      await f.rec(3.2);
      await f.close();
      // The interrogation room is opaque: the 3D tomb behind it does not need rendering any more.
      await lc(page, "render", false);
      // 3. First question, by voice (Saleem's recorded question was the audio of the live turn).
      f = film(page, cdp, "s05_q1");
      await f.rec(0.4);
      const mic = await page.$("[data-test=iv-mic]");
      const box = await mic.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      // held while Saleem asks (his recorded question is 2.9 s long)
      await f.rec(3.1);
      await page.mouse.up();
      await f.rec(1.3);
      await replay.release();
      await f.rec(4.2);
      await f.close();
      // 3b. Close-ups for the cuts under the narrator: the record of this first exchange, and his face.
      const lb = await page.evaluate(() => {
        const es = [...document.querySelectorAll(".iv-side .iv-entry")];
        const a = es[es.length - 2].getBoundingClientRect();
        const b = es[es.length - 1].getBoundingClientRect();
        const side = document.querySelector(".iv-side").getBoundingClientRect();
        return { top: a.top, bottom: b.bottom, left: side.left, right: side.right };
      });
      const kl = [5, 4, 3.75, 3, 2.5, 2].find((x) => 1080 / x >= lb.bottom - lb.top + 40) ?? 2;
      const logClip = { x: Math.max(0, Math.round((lb.left + lb.right) / 2 - 960 / kl)), y: Math.max(0, Math.round((lb.top + lb.bottom) / 2 - 540 / kl)), width: 1920 / kl, height: 1080 / kl, scale: kl };
      console.log("log close-up", JSON.stringify(lb), JSON.stringify(logClip));
      f = film(page, cdp, "s05_hold");
      f.addClip(path.join(OUT, "s05_log.mp4"), logClip);
      f.addClip(path.join(OUT, "s05_face.mp4"), { x: 1004, y: 40, width: 512, height: 288, scale: 3.75 });
      await f.rec(3.5);
      await f.close();
      // 4. Show the tunnel evidence and ask again.
      f = film(page, cdp, "s05_q2");
      // A sharp close-up of his name and state meters, filmed alongside. It stops above his "strategy" line,
      // which would name the admission that follows (the teaser stops before any confession).
      const m = await page.evaluate(() => {
        const r = (sel) => document.querySelector(sel).getBoundingClientRect();
        const side = r(".iv-side");
        return { left: side.left, right: side.right, headTop: r(".iv-side-head").top, stratTop: r(".iv-strategy").top };
      });
      const bottom = Math.floor(m.stratTop - 4);
      const k = [6, 5, 4, 3.75, 3].find((x) => bottom - 1080 / x <= m.headTop - 10) ?? 3;
      const clip = { x: Math.max(0, Math.round((m.left + m.right) / 2 - 960 / k)), y: bottom - 1080 / k, width: 1920 / k, height: 1080 / k, scale: k };
      console.log("meters close-up", JSON.stringify(m), JSON.stringify(clip));
      f.addClip(path.join(OUT, "s05_meters.mp4"), clip);
      await f.rec(0.4);
      await page.click("[data-test=iv-evidence]");
      await f.rec(0.8);
      await page.click("[data-test=iv-tray] [data-id=ev_breach]");
      await f.rec(0.7);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      // held while Saleem asks (1.3 s)
      await f.rec(1.7);
      await page.mouse.up();
      await f.rec(1.3);
      await replay.release();
      await f.rec(5.0);
      await f.close();
      console.log("replayed:", replay.used.join(", "));
    },
  },

  /** SCENE 07 — Thoth at the end of the case, alone in the dark. */
  async ending2({ page, cdp }) {
    await enterCase(page);
    await lc(page, "hud", false);
    await lc(page, "subs", false);
    await lc(page, "aim", 11.0, 12.2, 11.0, 1.6, 6.0);
    await step(page, 6);
    const f = film(page, cdp, "s07_thoth");
    await f.rec(0.2);
    lc(page, "ending").catch(() => {});
    await f.rec(8.0);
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
    const shot = SHOTS[name];
    const run = typeof shot === "function" ? shot : shot.run.bind(shot);
    const g = await openGame(base, { ...(shot.options || {}), setup: shot.before ? (ctx) => shot.before(ctx) : undefined });
    try {
      await run(g);
    } finally {
      await g.browser.close();
    }
    console.log(`── ${name} done in ${((Date.now() - t0) / 60000).toFixed(1)} min`);
  }
} finally {
  server.kill();
}
