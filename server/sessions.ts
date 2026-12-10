import crypto from "node:crypto";
import { content } from "./content";
import type { Behavior, Emotion, Lang, NpcState, ReportResult, TurnFlags } from "../shared/types";

export interface DialogueTurn {
  turn: number;
  player: string;
  npc: string;
  behavior: Behavior;
  emotion: Emotion;
  presented?: string;
  knowledgeIds: string[];
  flags: TurnFlags;
}

export interface NpcMemory {
  state: NpcState;
  revealed: string[];
  presented: string[];
  presentedCount: Record<string, number>;
  statementsMade: string[];
  contradictionsExposed: string[];
  topicCounts: Record<string, number>;
  empathyCount: number;
  threatCount: number;
  unsupportedCount: number;
  fullAdmission: boolean;
  history: DialogueTurn[];
}

export interface Session {
  id: string;
  createdAt: number;
  lastActive: number;
  lang: Lang;
  seed: number;
  collected: Set<string>;
  npc: NpcMemory;
  turns: number;
  lastTurnAt: number;
  report?: ReportResult;
}

const sessions = new Map<string, Session>();
const MAX_IDLE_MS = 6 * 60 * 60 * 1000;

function seedFrom(id: string): number {
  return crypto.createHash("sha1").update(id).digest().readUInt32BE(0);
}

export function createSession(lang: Lang, restore?: { collected?: string[] }): Session {
  cleanup();
  const id = crypto.randomUUID();
  const seed = seedFrom(id);
  // Small, deterministic per-session variation so two playthroughs are not identical.
  const jitter = (k: number) => ((seed >>> k) % 11) - 5;
  const base = content.npc.initialState;
  const session: Session = {
    id,
    createdAt: Date.now(),
    lastActive: Date.now(),
    lang,
    seed,
    collected: new Set((restore?.collected ?? []).filter((e) => content.evidenceById.has(e))),
    npc: {
      state: {
        fear: base.fear + jitter(1),
        trust: base.trust + jitter(5),
        resolve: base.resolve + jitter(9),
        suspicion: base.suspicion + jitter(13),
        cooperation: base.cooperation + jitter(17),
      },
      revealed: [],
      presented: [],
      presentedCount: {},
      statementsMade: [],
      contradictionsExposed: [],
      topicCounts: {},
      empathyCount: 0,
      threatCount: 0,
      unsupportedCount: 0,
      fullAdmission: false,
      history: [],
    },
    turns: 0,
    lastTurnAt: 0,
  };
  sessions.set(id, session);
  return session;
}

export function getSession(id: unknown): Session | undefined {
  if (typeof id !== "string") return undefined;
  const s = sessions.get(id);
  if (s) s.lastActive = Date.now();
  return s;
}

function cleanup() {
  const now = Date.now();
  for (const [id, s] of sessions) if (now - s.lastActive > MAX_IDLE_MS) sessions.delete(id);
}
