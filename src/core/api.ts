import type {
  BoardClaimView,
  Classification,
  ClaimView,
  EvidenceView,
  Lang,
  NpcState,
  ReportResult,
  Text,
  Topic,
  TurnResponse,
} from "../../shared/types";

/** Thin client for the game server. All AI and game rules live on the server. */

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) throw new ApiError(data?.error ?? `HTTP ${res.status}`, res.status);
  return data as T;
}

export interface ScriptLine {
  speaker: "caption" | "saleem" | "thoth";
  text: Text;
  knowledgeId?: string;
}

export interface EpisodeInfo {
  id: string;
  title: Text;
  subtitle: Text;
  minEvidenceForInterrogation: number;
  minTurnsToEnd: number;
  evidence: { id: string; title: Text; short: Text }[];
  script: {
    intro: ScriptLine[];
    briefing: ScriptLine[];
    evidenceHints: Record<string, Text>;
    suspectArrives: ScriptLine[];
    interrogationIntro: ScriptLine[];
    boardIntro: ScriptLine[];
    conclusion: ScriptLine[];
  };
  suggestedQuestions: { topic: Topic; text: Text }[];
  npc: { name: Text; role: Text };
}

export interface BoardData {
  claims: BoardClaimView[];
  admissions: { id: string; title: Text; text: Text }[];
  fullAdmission: Text | null;
  contradictions: { id: string; text: Text }[];
  evidence: string[];
}

export const api = {
  health: () => call<{ ok: boolean; ai: "live" | "offline"; model: string | null }>("/api/health"),
  episode: () => call<EpisodeInfo>("/api/episode"),
  session: (lang: Lang, collected?: string[]) =>
    call<{ sessionId: string; aiMode: "live" | "offline"; collected: string[] }>("/api/session", { lang, restore: collected ? { collected } : undefined }),
  collect: (sessionId: string, evidenceId: string, lang: Lang) =>
    call<{ evidence: EvidenceView; collected: string[]; canInterrogate: boolean }>("/api/evidence/collect", { sessionId, evidenceId, lang }),
  evidence: (sessionId: string, lang: Lang) => call<{ evidence: EvidenceView[] }>(`/api/evidence?sessionId=${encodeURIComponent(sessionId)}&lang=${lang}`),
  startInterrogation: (sessionId: string, lang: Lang) =>
    call<{ opening: string; statement: { id: string; text: Text }; state: NpcState; mode: "live" | "offline"; npc: { name: Text; role: Text } }>(
      "/api/interrogation/start",
      { sessionId, lang },
    ),
  turn: (req: { sessionId: string; text?: string; audioBase64?: string; audioMime?: string; presentEvidenceId?: string; lang: Lang }) =>
    call<TurnResponse>("/api/interrogation/turn", req),
  board: (sessionId: string) => call<BoardData>(`/api/board?sessionId=${encodeURIComponent(sessionId)}`),
  report: (sessionId: string, placements: Record<string, Classification>, lang: Lang) => call<ReportResult>("/api/report", { sessionId, placements, lang }),
  thoth: (sessionId: string, question: string, lang: Lang) =>
    call<{ answer: string; classification: Classification; claims: ClaimView[]; mode: "live" | "offline" }>("/api/thoth", { sessionId, question, lang }),
  tts: (speaker: "thoth" | "saleem" | "amenpanefer", text: string, emotion?: string) =>
    call<{ pcmBase64?: string; sampleRate?: number; error?: string }>("/api/tts", { speaker, text, emotion }),
};
