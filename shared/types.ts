// Shared data models used by both the game client and the server.

export type Lang = "ar" | "en";
export type Text = { ar: string; en: string };

/** How strongly the historical record supports a claim. */
export type Classification = "DOCUMENTED" | "INFERRED" | "DISPUTED" | "UNKNOWN";
export const CLASSIFICATIONS: Classification[] = ["DOCUMENTED", "INFERRED", "DISPUTED", "UNKNOWN"];

/** Response strategies the NPC decision layer can choose. */
export type Behavior =
  | "denial"
  | "deflection"
  | "partial_cooperation"
  | "plea"
  | "contradiction"
  | "partial_confession"
  | "full_admission"
  | "uncertain";
export const BEHAVIORS: Behavior[] = [
  "denial",
  "deflection",
  "partial_cooperation",
  "plea",
  "contradiction",
  "partial_confession",
  "full_admission",
  "uncertain",
];

export type Emotion = "calm" | "guarded" | "defensive" | "afraid" | "angry" | "pleading" | "broken" | "relieved";
export const EMOTIONS: Emotion[] = ["calm", "guarded", "defensive", "afraid", "angry", "pleading", "broken", "relieved"];

export type Intent =
  | "question"
  | "accusation"
  | "threat"
  | "empathy"
  | "evidence"
  | "greeting"
  | "other";
export const INTENTS: Intent[] = ["question", "accusation", "threat", "empathy", "evidence", "greeting", "other"];

export type Topic =
  | "entry"
  | "tools"
  | "gold"
  | "mummy"
  | "coffins"
  | "queen"
  | "division"
  | "accomplices"
  | "bribe"
  | "officials"
  | "hunger"
  | "self"
  | "punishment"
  | "fate"
  | "inspection";
export const TOPICS: Topic[] = [
  "entry",
  "tools",
  "gold",
  "mummy",
  "coffins",
  "queen",
  "division",
  "accomplices",
  "bribe",
  "officials",
  "hunger",
  "self",
  "punishment",
  "fate",
  "inspection",
];

export interface Source {
  id: string;
  title: string;
  institution?: string;
  reference?: string;
  date?: string;
  url?: string;
  note?: string;
}

/** One verified statement in the knowledge base. */
export interface KnowledgeItem {
  id: string;
  classification: Classification;
  text: Text;
  tags: string[];
  topics: Topic[];
  sourceIds: string[];
  /** Whether Amenpanefer could plausibly know this himself. */
  npcKnows: boolean;
  /** Extra caution shown next to the claim (e.g. coerced testimony). */
  caveat?: Text;
}

export interface Claim {
  text: string;
  classification: Classification;
  sourceIds: string[];
  caveat?: string;
}

export interface EvidenceDef {
  id: string;
  title: Text;
  short: Text;
  description: Text;
  historicalContext: Text;
  relevance: Text;
  category: "physical" | "document";
  reconstruction: Text;
  knowledgeIds: string[];
  topics: Topic[];
  connections: string[];
  /** NPC statements this evidence contradicts. */
  contradicts: string[];
}

/** Evidence as the client sees it once collected. */
export interface EvidenceView extends EvidenceDef {
  claims: (Claim & { id: string })[];
  sources: Source[];
}

export interface NpcState {
  fear: number;
  trust: number;
  resolve: number;
  suspicion: number;
  cooperation: number;
}

export interface TurnFlags {
  contradiction: boolean;
  unsupportedAccusation: boolean;
  supportedAccusation: boolean;
  repetition: boolean;
  irrelevantEvidence: boolean;
  outOfScope: boolean;
  evidenceAlreadyShown: boolean;
}

export interface TurnAnalysis {
  intent: Intent;
  topics: Topic[];
  tone: "calm" | "angry" | "empathetic" | "hesitant" | "threatening";
  flags: TurnFlags;
  presentedEvidence?: string;
  evidenceStrength: "none" | "strong" | "weak" | "irrelevant";
}

export interface ClaimView extends Claim {
  id: string;
  sources: Source[];
}

export interface TurnResponse {
  turn: number;
  /** live: written by the AI this turn; recorded: a recorded line from the record; offline: written fallback. */
  mode: "live" | "offline" | "recorded";
  notice?: string;
  heard: string;
  analysis: TurnAnalysis;
  npc: { dialogue: string; emotion: Emotion; behavior: Behavior; voice?: string };
  state: NpcState;
  utilities: Record<string, number>;
  claims: ClaimView[];
  confidence: "low" | "medium" | "high";
  revealed: string[];
  newlyRevealed?: { id: string; title: Text };
  statement?: { id: string; text: Text };
  canEnd: boolean;
}

export interface BoardClaimView {
  id: string;
  text: Text;
  unlocked: boolean;
  hint: Text;
}

export interface ReportItemResult {
  claimId: string;
  placed: Classification | null;
  correct: Classification;
  isCorrect: boolean;
  explanation: Text;
  sources: Source[];
}

export interface ReportResult {
  items: ReportItemResult[];
  correctCount: number;
  total: number;
  thoth: Text[];
}

export interface SessionSnapshot {
  sessionId: string;
  collected: string[];
  revealed: string[];
  presented: string[];
  turns: number;
  aiMode: "live" | "offline";
}
