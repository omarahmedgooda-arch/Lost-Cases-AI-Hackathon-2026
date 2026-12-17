import express, { type NextFunction, type Request, type Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { config, liveAIEnabled } from "./config.js";
import { probeModels } from "./ai/GeminiClient.js";
import { content } from "./content.js";
import { createSession, encodeSession, getSession, type Session } from "./sessions.js";
import { interrogationTurn, startInterrogation, TurnError, claimViews } from "./npc/InterrogationService.js";
import { boardFor, evaluate } from "./report/ReportService.js";
import { askThoth } from "./knowledge/ThothService.js";
import { speak } from "./voice/SpeechService.js";
import { aiRateLimit } from "./rateLimit.js";
import type { EvidenceView, Lang } from "../shared/types.js";

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "8mb" }));
app.use(["/api/interrogation/turn", "/api/thoth", "/api/tts"], aiRateLimit());
app.use("/api/diag", aiRateLimit(6, 10 * 60_000));

const lang = z.enum(["ar", "en"]).default("ar");

function requireSession(id: unknown): Session {
  const s = getSession(id);
  if (!s) throw new TurnError("Session expired. Start a new investigation or continue from your saved progress.", 404);
  return s;
}

function evidenceView(id: string, l: Lang): EvidenceView {
  const e = content.evidenceById.get(id)!;
  return { ...e, claims: claimViews(e.knowledgeIds, l), sources: [...new Set(e.knowledgeIds.flatMap((k) => content.knowledgeById.get(k)!.sourceIds))].map((s) => content.sourceById.get(s)!) };
}

const wrap = (fn: (req: Request, res: Response) => unknown) => (req: Request, res: Response, next: NextFunction) =>
  Promise.resolve(fn(req, res)).catch(next);

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, ai: liveAIEnabled() ? "live" : "offline", model: liveAIEnabled() ? config.dialogueModels[0] : null });
});

// Which Gemini models answer from here, and how fast (rate-limited; returns no secrets).
app.get(
  "/api/diag",
  wrap(async (req, res) => {
    if (!liveAIEnabled()) return res.json({ ai: "offline" });
    const list = String(req.query.models || "").split(",").map((x) => x.trim()).filter((x) => /^gemini-[\w.-]+$/.test(x)).slice(0, 4);
    res.json({ results: await probeModels(list.length ? list : ["gemini-3.5-flash-lite", "gemini-3.5-flash"]) });
  }),
);

app.get("/api/episode", (_req, res) => {
  const ep = content.episode;
  res.json({
    id: ep.id,
    title: ep.title,
    subtitle: ep.subtitle,
    minEvidenceForInterrogation: ep.minEvidenceForInterrogation,
    minTurnsToEnd: ep.minTurnsToEnd,
    evidence: ep.evidence.map((e) => ({ id: e.id, title: e.title, short: e.short })),
    script: ep.script,
    suggestedQuestions: ep.suggestedQuestions,
    npc: { name: content.npc.name, role: content.npc.role },
  });
});

app.post(
  "/api/session",
  wrap((req, res) => {
    const body = z.object({ lang, restore: z.object({ collected: z.array(z.string()).max(10) }).optional() }).parse(req.body ?? {});
    const s = createSession(body.lang, body.restore);
    res.json({ sessionId: encodeSession(s), aiMode: liveAIEnabled() ? "live" : "offline", collected: [...s.collected] });
  }),
);

app.post(
  "/api/evidence/collect",
  wrap((req, res) => {
    const body = z.object({ sessionId: z.string(), evidenceId: z.string(), lang }).parse(req.body);
    const s = requireSession(body.sessionId);
    if (!content.evidenceById.has(body.evidenceId)) throw new TurnError("Unknown evidence.", 400);
    s.collected.add(body.evidenceId);
    res.json({
      sessionId: encodeSession(s),
      evidence: evidenceView(body.evidenceId, body.lang),
      collected: [...s.collected],
      canInterrogate: s.collected.size >= content.episode.minEvidenceForInterrogation,
    });
  }),
);

app.post(
  "/api/evidence",
  wrap((req, res) => {
    const body = z.object({ sessionId: z.string(), lang }).parse(req.body);
    const s = requireSession(body.sessionId);
    res.json({ evidence: [...s.collected].map((id) => evidenceView(id, body.lang)) });
  }),
);

app.post(
  "/api/interrogation/start",
  wrap((req, res) => {
    const body = z.object({ sessionId: z.string(), lang }).parse(req.body);
    const s = requireSession(body.sessionId);
    const r = startInterrogation(s, body.lang);
    res.json({ ...r, sessionId: encodeSession(s) });
  }),
);

app.post(
  "/api/interrogation/turn",
  wrap(async (req, res) => {
    const body = z
      .object({
        sessionId: z.string(),
        text: z.string().max(600).optional(),
        audioBase64: z.string().max(7_000_000).optional(),
        audioMime: z.enum(["audio/wav", "audio/x-wav"]).optional(),
        presentEvidenceId: z.string().optional(),
        lang,
      })
      .parse(req.body);
    const s = requireSession(body.sessionId);
    const r = await interrogationTurn(s, body);
    res.json({ ...r, sessionId: encodeSession(s) });
  }),
);

app.post(
  "/api/board",
  wrap((req, res) => {
    const s = requireSession(z.object({ sessionId: z.string() }).parse(req.body).sessionId);
    res.json({
      claims: boardFor(s),
      admissions: content.npc.secrets.filter((x) => s.npc.revealed.includes(x.id)).map((x) => ({ id: x.id, title: x.title, text: x.text })),
      fullAdmission: s.npc.fullAdmission ? content.npc.fullAdmission.text : null,
      contradictions: content.npc.statements.filter((st) => s.npc.contradictionsExposed.includes(st.id)).map((st) => ({ id: st.id, text: st.text })),
      evidence: [...s.collected],
    });
  }),
);

app.post(
  "/api/report",
  wrap((req, res) => {
    const body = z.object({ sessionId: z.string(), placements: z.record(z.string()), lang }).parse(req.body);
    const s = requireSession(body.sessionId);
    const r = evaluate(s, body.placements, body.lang);
    res.json({ ...r, sessionId: encodeSession(s) });
  }),
);

app.post(
  "/api/thoth",
  wrap(async (req, res) => {
    const body = z.object({ sessionId: z.string(), question: z.string().min(1).max(400), lang }).parse(req.body);
    const s = requireSession(body.sessionId);
    res.json(await askThoth(s, body.question, body.lang));
  }),
);

app.post(
  "/api/tts",
  wrap(async (req, res) => {
    const body = z.object({ speaker: z.enum(["thoth", "saleem", "amenpanefer"]), text: z.string().min(1).max(600), emotion: z.string().max(20).optional() }).parse(req.body);
    try {
      const audio = await speak(body.speaker, body.text, body.emotion);
      res.json(audio ?? { error: "unavailable" });
    } catch {
      res.json({ error: "failed" });
    }
  }),
);

// Serve the built game (npm start). In development, Vite serves the client and proxies /api here.
const dist = path.resolve("dist");
if (fs.existsSync(path.join(dist, "index.html"))) {
  app.use(express.static(dist));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof z.ZodError) return res.status(400).json({ error: "Invalid request", details: err.issues.map((i) => i.message) });
  if (err instanceof TurnError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: "Server error" });
});

export { app };

if (process.env.LC_NO_LISTEN !== "1" && !process.env.VERCEL) {
  app.listen(config.port, () => {
    console.log(`\n  LOST CASES server on http://localhost:${config.port}`);
    console.log(liveAIEnabled() ? `  AI: LIVE (${config.dialogueModels.join(" → ")})` : "  AI: OFFLINE fallback (add GEMINI_API_KEY to .env for live AI)");
    if (fs.existsSync(path.join(dist, "index.html"))) console.log(`  Game: http://localhost:${config.port}\n`);
    else console.log("  Game (dev): http://localhost:5173\n");
  });
}
