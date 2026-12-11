import { z } from "zod";
import { CLASSIFICATIONS, TOPICS } from "../shared/types.js";
import type { EvidenceDef, KnowledgeItem, Source, Text, Topic, Classification } from "../shared/types.js";
import sourcesJson from "../data/episode1/sources.json" with { type: "json" };
import knowledgeJson from "../data/episode1/knowledge.json" with { type: "json" };
import episodeJson from "../data/episode1/episode.json" with { type: "json" };
import npcJson from "../data/episode1/npc.amenpanefer.json" with { type: "json" };
import boardJson from "../data/episode1/board.json" with { type: "json" };

/** Loads and validates Episode 1 content at startup. A broken data file stops the server with a clear error. */

const text = z.object({ ar: z.string().min(1), en: z.string().min(1) });
const textAllowEmpty = z.object({ ar: z.string(), en: z.string() });
const topic = z.enum(TOPICS as [Topic, ...Topic[]]);
const classification = z.enum(CLASSIFICATIONS as [Classification, ...Classification[]]);

const sourceSchema = z.object({
  id: z.string(),
  title: z.string(),
  institution: z.string().optional(),
  reference: z.string().optional(),
  date: z.string().optional(),
  url: z.string().url().optional(),
  note: z.string().optional(),
});

const knowledgeSchema = z.object({
  id: z.string(),
  classification,
  text,
  tags: z.array(z.string()),
  topics: z.array(topic),
  sourceIds: z.array(z.string()).min(1),
  npcKnows: z.boolean(),
  caveat: text.optional(),
});

const evidenceSchema = z.object({
  id: z.string(),
  title: text,
  short: text,
  description: text,
  historicalContext: text,
  relevance: text,
  category: z.enum(["physical", "document"]),
  reconstruction: text,
  knowledgeIds: z.array(z.string()).min(1),
  topics: z.array(topic).min(1),
  connections: z.array(z.string()),
  contradicts: z.array(z.string()),
});

const scriptLine = z.object({ speaker: z.enum(["caption", "narrator", "saleem", "thoth"]), text, knowledgeId: z.string().optional(), image: z.string().optional(), voice: z.string().optional() });

const episodeSchema = z.object({
  id: z.string(),
  title: text,
  subtitle: text,
  minEvidenceForInterrogation: z.number().int().min(1),
  minTurnsToEnd: z.number().int().min(1),
  evidence: z.array(evidenceSchema).min(3).max(5),
  script: z.object({
    intro: z.array(scriptLine),
    briefing: z.array(scriptLine),
    evidenceHints: z.record(text),
    suspectArrives: z.array(scriptLine),
    interrogationIntro: z.array(scriptLine),
    boardIntro: z.array(scriptLine),
    conclusion: z.array(scriptLine),
  }),
  suggestedQuestions: z.array(z.object({ topic, text })),
});

const lineWithKnowledge = text.extend({ knowledgeIds: z.array(z.string()) });

const secretSchema = z.object({
  id: z.string(),
  title: text,
  topics: z.array(topic).min(1),
  requiresEvidence: z.array(z.string()),
  requiresSecrets: z.array(z.string()),
  minSecrets: z.number().int().optional(),
  minTrust: z.number().optional(),
  orMinFear: z.number().optional(),
  knowledgeIds: z.array(z.string()).min(1),
  markers: z.array(z.string()),
  text,
  /** How he refers back to this admission when asked about it again. */
  recall: text,
});

const npcSchema = z.object({
  id: z.string(),
  name: text,
  role: text,
  persona: text,
  initialState: z.object({
    fear: z.number(),
    trust: z.number(),
    resolve: z.number(),
    suspicion: z.number(),
    cooperation: z.number(),
  }),
  statements: z.array(z.object({ id: z.string(), text, topics: z.array(topic) })),
  secrets: z.array(secretSchema),
  fullAdmission: z.object({
    minDistinctEvidence: z.number().int(),
    minSecrets: z.number().int(),
    maxResolve: z.number(),
    knowledgeIds: z.array(z.string()),
    text,
  }),
  lines: z.object({
    denial: z.array(text).min(1),
    deflection: z.array(text).min(1),
    plea: z.array(text).min(1),
    contradiction: z.array(text).min(1),
    repetition: z.array(text).min(1),
    uncertain: z.array(text).min(1),
    cooperation: z.record(lineWithKnowledge),
    recall: text,
    /** A first denial for particular questions, used once. */
    denialByTopic: z.record(text).optional(),
  }),
});

const boardSchema = z.array(
  z.object({
    id: z.string(),
    text,
    requires: z.object({ evidence: z.array(z.string()).optional(), secrets: z.array(z.string()).optional() }),
    hint: textAllowEmpty,
    correct: classification,
    explanation: text,
    sourceIds: z.array(z.string()).min(1),
  }),
);

export type Episode = z.infer<typeof episodeSchema>;
export type Npc = z.infer<typeof npcSchema>;
export type Secret = z.infer<typeof secretSchema>;
export type BoardClaim = z.infer<typeof boardSchema>[number];
export type ScriptLine = z.infer<typeof scriptLine>;

function load() {
  // Imported statically so every bundler (and serverless deploys) ships the case files with the server.
  const sources = z.array(sourceSchema).parse(sourcesJson) as Source[];
  const knowledge = z.array(knowledgeSchema).parse(knowledgeJson) as KnowledgeItem[];
  const episode = episodeSchema.parse(episodeJson);
  const npc = npcSchema.parse(npcJson);
  const board = boardSchema.parse(boardJson);

  // Cross-reference checks: every id used anywhere must exist.
  const sourceIds = new Set(sources.map((s) => s.id));
  const knowledgeIds = new Set(knowledge.map((k) => k.id));
  const evidenceIds = new Set(episode.evidence.map((e) => e.id));
  const secretIds = new Set(npc.secrets.map((s) => s.id));
  const statementIds = new Set(npc.statements.map((s) => s.id));
  const problems: string[] = [];
  for (const k of knowledge) for (const s of k.sourceIds) if (!sourceIds.has(s)) problems.push(`knowledge ${k.id}: unknown source ${s}`);
  for (const e of episode.evidence) {
    for (const k of e.knowledgeIds) if (!knowledgeIds.has(k)) problems.push(`evidence ${e.id}: unknown knowledge ${k}`);
    for (const c of e.connections) if (!evidenceIds.has(c)) problems.push(`evidence ${e.id}: unknown connection ${c}`);
    for (const c of e.contradicts) if (!statementIds.has(c)) problems.push(`evidence ${e.id}: unknown statement ${c}`);
  }
  for (const s of npc.secrets) {
    for (const k of s.knowledgeIds) if (!knowledgeIds.has(k)) problems.push(`secret ${s.id}: unknown knowledge ${k}`);
    for (const e of s.requiresEvidence) if (!evidenceIds.has(e)) problems.push(`secret ${s.id}: unknown evidence ${e}`);
    for (const r of s.requiresSecrets) if (!secretIds.has(r)) problems.push(`secret ${s.id}: unknown secret ${r}`);
  }
  for (const k of npc.fullAdmission.knowledgeIds) if (!knowledgeIds.has(k)) problems.push(`fullAdmission: unknown knowledge ${k}`);
  for (const line of Object.values(npc.lines.cooperation)) for (const k of line.knowledgeIds) if (!knowledgeIds.has(k)) problems.push(`cooperation line: unknown knowledge ${k}`);
  for (const b of board) {
    for (const s of b.sourceIds) if (!sourceIds.has(s)) problems.push(`board ${b.id}: unknown source ${s}`);
    for (const e of b.requires.evidence ?? []) if (!evidenceIds.has(e)) problems.push(`board ${b.id}: unknown evidence ${e}`);
    for (const s of b.requires.secrets ?? []) if (!secretIds.has(s)) problems.push(`board ${b.id}: unknown secret ${s}`);
  }
  for (const part of Object.values(episode.script)) {
    if (Array.isArray(part)) for (const l of part) if (l.knowledgeId && !knowledgeIds.has(l.knowledgeId)) problems.push(`script: unknown knowledge ${l.knowledgeId}`);
  }
  if (problems.length) throw new Error("Episode data is inconsistent:\n  " + problems.join("\n  "));

  const sourceById = new Map(sources.map((s) => [s.id, s]));
  const knowledgeById = new Map(knowledge.map((k) => [k.id, k]));
  const evidenceById = new Map<string, EvidenceDef>(episode.evidence.map((e) => [e.id, e as EvidenceDef]));
  const secretById = new Map(npc.secrets.map((s) => [s.id, s]));
  return { sources, knowledge, episode, npc, board, sourceById, knowledgeById, evidenceById, secretById };
}

export const content = load();

export function pick(t: Text, lang: "ar" | "en"): string {
  return t[lang] || t.en;
}
