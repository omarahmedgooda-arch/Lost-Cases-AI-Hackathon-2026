import type { Classification } from "../../shared/types";

/** Progress for the current play session (survives a page reload, not a closed tab). */

export type Stage = "menu" | "intro" | "explore" | "interrogation" | "board" | "conclusion";

export interface TranscriptEntry {
  who: "player" | "npc" | "thoth" | "system";
  text: string;
  meta?: Record<string, unknown>;
}

export interface Progress {
  sessionId: string | null;
  stage: Stage;
  collected: string[];
  interrogationStarted: boolean;
  transcript: TranscriptEntry[];
  placements: Record<string, Classification>;
  suspectArrived: boolean;
}

const KEY = "lc.progress.v1";

export function blankProgress(): Progress {
  return { sessionId: null, stage: "menu", collected: [], interrogationStarted: false, transcript: [], placements: {}, suspectArrived: false };
}

export function loadProgress(): Progress | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Progress;
    return p && Array.isArray(p.collected) ? { ...blankProgress(), ...p } : null;
  } catch {
    return null;
  }
}

export function saveProgress(p: Progress) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage may be unavailable; the game still works */
  }
}

export function clearProgress() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
