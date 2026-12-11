import { z } from "zod";
import { BEHAVIORS, CLASSIFICATIONS, EMOTIONS } from "../../shared/types.js";
import type { Behavior, Classification, Emotion, KnowledgeItem, Lang, NpcState } from "../../shared/types.js";
import { normalize } from "../knowledge/HistoricalRetrievalService.js";

/**
 * Every AI reply passes through here before it can touch the game.
 * Rejected replies are retried once, then replaced by the offline fallback.
 */

const dialogueSchema = z.object({
  dialogue: z.string().min(1).max(700),
  emotion: z.enum(EMOTIONS as [Emotion, ...Emotion[]]),
  behavior: z.enum(BEHAVIORS as [Behavior, ...Behavior[]]),
  state_changes: z
    .object({
      fear: z.number().optional(),
      trust: z.number().optional(),
      resolve: z.number().optional(),
      suspicion: z.number().optional(),
      cooperation: z.number().optional(),
    })
    .partial()
    .optional(),
  historical_claims: z
    .array(
      z.object({
        text: z.string().min(1).max(400),
        classification: z.enum(CLASSIFICATIONS as [Classification, ...Classification[]]),
        fact_ids: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  confidence: z.enum(["low", "medium", "high"]).default("medium"),
});

export interface ValidDialogue {
  dialogue: string;
  emotion: Emotion;
  behavior: Behavior;
  stateChanges: Partial<NpcState>;
  claims: { text: string; classification: Classification; factIds: string[] }[];
  confidence: "low" | "medium" | "high";
  droppedClaims: number;
}

export type Validation<T> = { ok: true; value: T } | { ok: false; reason: string };

const RANK: Classification[] = ["DOCUMENTED", "INFERRED", "DISPUTED", "UNKNOWN"];
export function weakest(list: Classification[]): Classification {
  return list.reduce<Classification>((w, c) => (RANK.indexOf(c) > RANK.indexOf(w) ? c : w), "DOCUMENTED");
}

const MODERN = ["متحف", "museum", "ذكاء اصطناعي", "artificial intelligence", "chatgpt", "gemini", "historian", "مؤرخ", "بردية ابوت", "abbott", "british", "brussels", "بروكسل", "نيويورك", "new york"];
const OFFICIAL_NAMES = ["باورعا", "paweraa", "pawero", "باسر", "paser"];

export function letterShare(text: string): { arabic: number; latin: number } {
  const arabic = (text.match(/[؀-ۿ]/g) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  const total = arabic + latin || 1;
  return { arabic: arabic / total, latin: latin / total };
}

function numbersIn(text: string): string[] {
  return normalize(text).match(/\d+(?:\.\d+)?/g) ?? [];
}

export function validateDialogue(
  raw: unknown,
  ctx: { expectedBehavior: Behavior; allowedFacts: KnowledgeItem[]; forbiddenMarkers: string[]; lang: Lang },
): Validation<ValidDialogue> {
  const parsed = dialogueSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: "schema: " + parsed.error.issues.map((i) => i.path.join(".") + " " + i.message).join("; ") };
  const r = parsed.data;
  const text = r.dialogue.trim();

  if (r.behavior !== ctx.expectedBehavior) return { ok: false, reason: `behavior ${r.behavior} != decided ${ctx.expectedBehavior}` };

  const share = letterShare(text);
  if (ctx.lang === "ar" && share.arabic < 0.6) return { ok: false, reason: "reply is not in Arabic" };
  if (ctx.lang === "en" && share.latin < 0.6) return { ok: false, reason: "reply is not in English" };

  const n = ` ${normalize(text)} `;
  const leak = ctx.forbiddenMarkers.find((m) => n.includes(normalize(m)));
  if (leak) return { ok: false, reason: `reveals something not yet earned (${leak})` };
  const modern = MODERN.find((m) => n.includes(` ${normalize(m)}`));
  if (modern) return { ok: false, reason: `out-of-world reference (${modern})` };
  const official = OFFICIAL_NAMES.find((m) => n.includes(` ${normalize(m)}`));
  if (official) return { ok: false, reason: `names an official (${official})` };

  // Numbers are a common way to invent facts. Every number must appear in an allowed fact.
  const allowedNumbers = new Set(ctx.allowedFacts.flatMap((f) => [...numbersIn(f.text.en), ...numbersIn(f.text.ar)]));
  const badNumber = numbersIn(text).find((x) => !allowedNumbers.has(x));
  if (badNumber) return { ok: false, reason: `unsupported number ${badNumber}` };

  const allowed = new Map(ctx.allowedFacts.map((f) => [f.id, f]));
  let dropped = 0;
  const claims = r.historical_claims.flatMap((c) => {
    const ids = [...new Set(c.fact_ids)].filter((id) => allowed.has(id));
    if (!ids.length || ids.length !== new Set(c.fact_ids).size) {
      dropped++;
      return [];
    }
    // The knowledge base decides the classification, not the model.
    return [{ text: c.text, classification: weakest(ids.map((id) => allowed.get(id)!.classification)), factIds: ids }];
  });

  const clampAI = (v?: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(-5, Math.min(5, Math.round(v))) : 0);
  const sc = r.state_changes ?? {};
  return {
    ok: true,
    value: {
      dialogue: text,
      emotion: r.emotion,
      behavior: r.behavior,
      stateChanges: {
        fear: clampAI(sc.fear),
        trust: clampAI(sc.trust),
        resolve: clampAI(sc.resolve),
        suspicion: clampAI(sc.suspicion),
        cooperation: clampAI(sc.cooperation),
      },
      claims,
      confidence: r.confidence,
      droppedClaims: dropped,
    },
  };
}

const analysisSchema = z.object({
  transcript: z.string().max(1000).default(""),
  language: z.enum(["ar", "en"]).default("ar"),
  intent: z.string(),
  topics: z.array(z.string()).default([]),
  tone: z.string().default("calm"),
  out_of_scope: z.boolean().default(false),
});

export function validateAnalysis(raw: unknown, enums: { intents: readonly string[]; topics: readonly string[]; tones: readonly string[] }) {
  const p = analysisSchema.safeParse(raw);
  if (!p.success) return undefined;
  const v = p.data;
  return {
    transcript: v.transcript.trim(),
    language: v.language,
    intent: enums.intents.includes(v.intent) ? v.intent : undefined,
    topics: v.topics.filter((t) => enums.topics.includes(t)),
    tone: enums.tones.includes(v.tone) ? v.tone : undefined,
    outOfScope: v.out_of_scope,
  };
}

const thothSchema = z.object({
  answer: z.string().min(1).max(900),
  classification: z.enum(CLASSIFICATIONS as [Classification, ...Classification[]]),
  fact_ids: z.array(z.string()).default([]),
});

export function validateThoth(raw: unknown, allowed: KnowledgeItem[], lang: Lang) {
  const p = thothSchema.safeParse(raw);
  if (!p.success) return undefined;
  const ids = p.data.fact_ids.filter((id) => allowed.some((f) => f.id === id));
  const share = letterShare(p.data.answer);
  if (lang === "ar" && share.arabic < 0.6) return undefined;
  if (lang === "en" && share.latin < 0.6) return undefined;
  const classification: Classification = ids.length
    ? weakest(ids.map((id) => allowed.find((f) => f.id === id)!.classification))
    : "UNKNOWN";
  return { answer: p.data.answer.trim(), classification, factIds: ids };
}
