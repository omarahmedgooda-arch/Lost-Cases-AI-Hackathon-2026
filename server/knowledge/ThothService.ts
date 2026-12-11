import { content, pick } from "../content.js";
import { config, liveAIEnabled } from "../config.js";
import { retrieve, mentionsOutOfScope } from "./HistoricalRetrievalService.js";
import { generateJSON } from "../ai/GeminiClient.js";
import { THOTH_SCHEMA, thothSystem } from "../ai/prompts.js";
import { validateThoth } from "../ai/AIResponseValidator.js";
import { claimViews } from "../npc/InterrogationService.js";
import type { Session } from "../sessions.js";
import type { Classification, ClaimView, Lang } from "../../shared/types.js";

/** "Ask Thoth": context questions answered only from the knowledge base, with honest uncertainty. */

const SECRET_KNOWLEDGE = new Set([...content.npc.secrets.flatMap((s) => s.knowledgeIds), ...content.npc.fullAdmission.knowledgeIds]);

export async function askThoth(session: Session, question: string, lang: Lang): Promise<{ answer: string; classification: Classification; claims: ClaimView[]; mode: "live" | "offline" }> {
  const q = question.trim().slice(0, 400);
  const unknown = {
    en: "The records I keep do not answer that. When the record is silent, an honest archivist writes: unknown.",
    ar: "السجلات التي أحفظها لا تجيب عن هذا. وحين يصمت السجل، يكتب حافظ الأرشيف الأمين: غير معروف.",
  };
  if (!q || mentionsOutOfScope(q)) return { answer: pick(unknown, lang), classification: "UNKNOWN", claims: [], mode: "offline" };

  // Thoth will not spoil what the suspect has not yet admitted, unless the player found the evidence for it.
  const evidenceKnowledge = new Set([...session.collected].flatMap((id) => content.evidenceById.get(id)?.knowledgeIds ?? []));
  const revealed = new Set(content.npc.secrets.filter((s) => session.npc.revealed.includes(s.id)).flatMap((s) => s.knowledgeIds));
  const { results, maxScore } = retrieve(q, { audience: "all", k: 4 });
  const facts = results
    .filter((r) => r.score >= 2)
    .map((r) => r.item)
    .filter((k) => !SECRET_KNOWLEDGE.has(k.id) || revealed.has(k.id) || evidenceKnowledge.has(k.id));

  if (!facts.length || maxScore < 2) return { answer: pick(unknown, lang), classification: "UNKNOWN", claims: [], mode: "offline" };

  if (liveAIEnabled()) {
    try {
      const { data } = await generateJSON({
        models: config.dialogueModels,
        system: thothSystem(lang, facts),
        contents: [{ role: "user", parts: [{ text: q }] }],
        schema: THOTH_SCHEMA,
        temperature: 0.4,
      });
      const v = validateThoth(data, facts, lang);
      if (v) return { answer: v.answer, classification: v.classification, claims: claimViews(v.factIds, lang), mode: "live" };
    } catch {
      /* fall through to the offline answer */
    }
  }
  const top = facts[0];
  return { answer: pick(top.text, lang), classification: top.classification, claims: claimViews([top.id], lang), mode: "offline" };
}
