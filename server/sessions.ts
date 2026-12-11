import crypto from "node:crypto";
import zlib from "node:zlib";
import { content } from "./content.js";
import type { Behavior, Emotion, Lang, NpcState, ReportResult, TurnFlags } from "../shared/types.js";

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

/**
 * Sessions are stateless: the whole session travels with the player as a signed, compressed token
 * (the `sessionId` the client sends back). The server keeps nothing between requests, so it runs the
 * same on one machine or on serverless functions (Vercel), and the HMAC stops anyone editing their
 * own progress (for example marking a confession as already made).
 */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const HISTORY_KEPT = 10;

const secret = crypto
  .createHash("sha256")
  .update(process.env.SESSION_SECRET || `lost-cases:${process.env.GEMINI_API_KEY || "dev"}`)
  .digest();

function seedFrom(id: string): number {
  return crypto.createHash("sha1").update(id).digest().readUInt32BE(0);
}

const b64 = (buf: Buffer) => buf.toString("base64url");

/** Serialise a session into the token the client keeps. */
export function encodeSession(s: Session): string {
  const plain = { ...s, collected: [...s.collected], npc: { ...s.npc, history: s.npc.history.slice(-HISTORY_KEPT) } };
  const body = zlib.deflateRawSync(Buffer.from(JSON.stringify(plain), "utf8"));
  const mac = crypto.createHmac("sha256", secret).update(body).digest().subarray(0, 18);
  return `${b64(body)}.${b64(mac)}`;
}

function decodeSession(token: string): Session | undefined {
  const [bodyPart, macPart] = token.split(".");
  if (!bodyPart || !macPart) return undefined;
  const body = Buffer.from(bodyPart, "base64url");
  const mac = crypto.createHmac("sha256", secret).update(body).digest().subarray(0, 18);
  const given = Buffer.from(macPart, "base64url");
  if (given.length !== mac.length || !crypto.timingSafeEqual(given, mac)) return undefined;
  try {
    const raw = JSON.parse(zlib.inflateRawSync(body).toString("utf8"));
    if (Date.now() - raw.createdAt > MAX_AGE_MS) return undefined;
    return { ...raw, collected: new Set<string>(raw.collected) } as Session;
  } catch {
    return undefined;
  }
}

export function createSession(lang: Lang, restore?: { collected?: string[] }): Session {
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
  return session;
}

/** Read a session back from its token; undefined when the token is missing, forged or too old. */
export function getSession(token: unknown): Session | undefined {
  if (typeof token !== "string" || token.length > 60_000) return undefined;
  const s = decodeSession(token);
  if (s) s.lastActive = Date.now();
  return s;
}
