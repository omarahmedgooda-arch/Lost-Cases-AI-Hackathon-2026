import { revealedFor } from "../npc/NPCStateManager.js";
import { content, pick } from "../content.js";
import type { Decision } from "../npc/NPCStateManager.js";
import type { NpcMemory } from "../sessions.js";
import type { Lang, Topic, TurnAnalysis } from "../../shared/types.js";

/**
 * The written lines. Used when no API key is set or the live AI fails, and in live mode for the
 * moments that must sound exactly right (his cover story, every admission), which are voiced from
 * recordings. The strategy is always chosen by the same NPC brain; only the wording comes from here.
 * `voice` names the recorded file for the line (in /media/voice).
 */

export interface OfflineReply {
  dialogue: string;
  knowledgeIds: string[];
  statementId?: string;
  voice?: string;
}

const COOP_TOPICS: Topic[] = ["self", "hunger", "punishment", "fate", "officials"];

export function offlineReply(d: Decision, a: TurnAnalysis, m: NpcMemory, lang: Lang, turn: number, seed: number): OfflineReply {
  const L = content.npc.lines;
  const idx = (n: number) => (turn + (seed % 7)) % n;

  switch (d.behavior) {
    case "uncertain": {
      const i = idx(L.uncertain.length);
      return { dialogue: pick(L.uncertain[i], lang), knowledgeIds: [], voice: `npc_uncertain_${i + 1}` };
    }
    case "full_admission":
      return { dialogue: pick(content.npc.fullAdmission.text, lang), knowledgeIds: content.npc.fullAdmission.knowledgeIds, voice: "npc_full_admission" };
    case "partial_confession":
      if (d.secret) return { dialogue: pick(d.secret.text, lang), knowledgeIds: d.secret.knowledgeIds, voice: `npc_${d.secret.id}` };
      break;
    case "partial_cooperation": {
      const admitted = revealedFor(a, m);
      if (admitted) return { dialogue: pick(admitted.recall, lang), knowledgeIds: admitted.knowledgeIds, voice: `npc_${admitted.id}_recall` };
      const topic = COOP_TOPICS.find((t) => a.topics.includes(t) && L.cooperation[t]);
      const key = topic ?? "general";
      const line = L.cooperation[key] ?? L.cooperation.general;
      return { dialogue: pick(line, lang), knowledgeIds: line.knowledgeIds, voice: `npc_coop_${key}` };
    }
    case "plea": {
      const i = idx(L.plea.length);
      return { dialogue: pick(L.plea[i], lang), knowledgeIds: [], voice: `npc_plea_${i + 1}` };
    }
    case "contradiction": {
      const i = a.flags.irrelevantEvidence ? 2 : a.flags.unsupportedAccusation ? 1 : 0;
      const j = L.contradiction[i] ? i : 0;
      return { dialogue: pick(L.contradiction[j], lang), knowledgeIds: [], voice: `npc_contradiction_${j + 1}` };
    }
    case "deflection": {
      if (a.flags.repetition) return { dialogue: pick(L.repetition[0], lang), knowledgeIds: [], voice: "npc_repetition_1" };
      const i = idx(L.deflection.length);
      return { dialogue: pick(L.deflection[i], lang), knowledgeIds: [], voice: `npc_deflection_${i + 1}` };
    }
    case "denial":
    default:
      break;
  }
  // Denial: his cover story when it fits the topic and has not been told yet; a first answer to the
  // break-in question; otherwise one of his stock denials.
  if (a.flags.repetition) return { dialogue: pick(L.repetition[0], lang), knowledgeIds: [], voice: "npc_repetition_1" };
  const statement = content.npc.statements.find((s) => !m.statementsMade.includes(s.id) && s.topics.some((t) => a.topics.includes(t)));
  if (statement) return { dialogue: pick(statement.text, lang), knowledgeIds: [], statementId: statement.id, voice: `npc_${statement.id}` };
  for (const [topic, line] of Object.entries(L.denialByTopic ?? {})) {
    const used = m.history.some((h) => h.npc === line.ar || h.npc === line.en);
    if (!used && a.topics.includes(topic as Topic)) return { dialogue: pick(line, lang), knowledgeIds: [], voice: `npc_denial_${topic}` };
  }
  const i = idx(L.denial.length);
  return { dialogue: pick(L.denial[i], lang), knowledgeIds: [], voice: `npc_denial_${i + 1}` };
}
