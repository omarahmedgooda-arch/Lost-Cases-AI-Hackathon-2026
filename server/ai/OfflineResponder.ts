import { content, pick } from "../content";
import type { Decision } from "../npc/NPCStateManager";
import type { NpcMemory } from "../sessions";
import type { Lang, Topic, TurnAnalysis } from "../../shared/types";

/**
 * Deliberate offline fallback. Used when no API key is set or the live AI fails.
 * The strategy is still chosen by the same NPC brain; only the wording comes from written lines.
 * The client labels these replies "Offline fallback".
 */

export interface OfflineReply {
  dialogue: string;
  knowledgeIds: string[];
  statementId?: string;
}

const COOP_TOPICS: Topic[] = ["self", "hunger", "punishment", "fate", "officials"];

export function offlineReply(d: Decision, a: TurnAnalysis, m: NpcMemory, lang: Lang, turn: number, seed: number): OfflineReply {
  const L = content.npc.lines;
  const idx = (n: number) => (turn + (seed % 7)) % n;

  switch (d.behavior) {
    case "uncertain":
      return { dialogue: pick(L.uncertain[idx(L.uncertain.length)], lang), knowledgeIds: [] };
    case "full_admission":
      return { dialogue: pick(content.npc.fullAdmission.text, lang), knowledgeIds: content.npc.fullAdmission.knowledgeIds };
    case "partial_confession":
      if (d.secret) return { dialogue: pick(d.secret.text, lang), knowledgeIds: d.secret.knowledgeIds };
      break;
    case "partial_cooperation": {
      const revealedTopic = content.npc.secrets.some((s) => m.revealed.includes(s.id) && s.topics.some((t) => a.topics.includes(t)));
      if (revealedTopic) return { dialogue: pick(L.recall, lang), knowledgeIds: [] };
      const topic = COOP_TOPICS.find((t) => a.topics.includes(t));
      const line = (topic && L.cooperation[topic]) || L.cooperation.general;
      return { dialogue: pick(line, lang), knowledgeIds: line.knowledgeIds };
    }
    case "plea":
      return { dialogue: pick(L.plea[idx(L.plea.length)], lang), knowledgeIds: [] };
    case "contradiction": {
      const line = a.flags.irrelevantEvidence ? L.contradiction[2] : a.flags.unsupportedAccusation ? L.contradiction[1] : L.contradiction[0];
      return { dialogue: pick(line ?? L.contradiction[0], lang), knowledgeIds: [] };
    }
    case "deflection":
      if (a.flags.repetition) return { dialogue: pick(L.repetition[0], lang), knowledgeIds: [] };
      return { dialogue: pick(L.deflection[idx(L.deflection.length)], lang), knowledgeIds: [] };
    case "denial":
    default:
      break;
  }
  // Denial: use one of his cover statements when it fits the topic and has not been said yet.
  if (a.flags.repetition) return { dialogue: pick(L.repetition[0], lang), knowledgeIds: [] };
  const statement = content.npc.statements.find(
    (s) => !m.statementsMade.includes(s.id) && s.topics.some((t) => a.topics.includes(t)),
  );
  if (statement) return { dialogue: pick(statement.text, lang), knowledgeIds: [], statementId: statement.id };
  return { dialogue: pick(L.denial[idx(L.denial.length)], lang), knowledgeIds: [] };
}
