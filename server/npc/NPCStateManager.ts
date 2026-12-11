import { content, type Secret } from "../content.js";
import type { NpcMemory } from "../sessions.js";
import type { Behavior, Emotion, NpcState, Topic, TurnAnalysis } from "../../shared/types.js";

/**
 * The NPC's mind. Server-authoritative and deterministic:
 *  1. updateState: the player's behaviour and evidence change fear / trust / resolve / suspicion / cooperation.
 *  2. decide: a utility layer scores every response strategy and picks one.
 * Confessions are gated by evidence and prior admissions, never by how many times the player asks.
 */

export const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, Math.round(v)));

export type StateDelta = Partial<Record<keyof NpcState, number>>;

const SAFE_TOPICS: Topic[] = ["self", "hunger", "punishment", "fate", "officials"];

export function computeDelta(a: TurnAnalysis, m: NpcMemory): StateDelta {
  const d: Required<StateDelta> = { fear: 0, trust: 0, resolve: 0, suspicion: 0, cooperation: 0 };
  const diminish = (n: number) => 1 / (1 + 0.6 * n);

  switch (a.intent) {
    case "empathy": {
      const k = 1 / (1 + 0.4 * m.empathyCount);
      d.trust += 9 * k;
      d.fear -= 3 * k;
      d.resolve -= 2 * k;
      d.suspicion -= 3 * k;
      d.cooperation += 4 * k;
      break;
    }
    case "threat": {
      const k = diminish(m.threatCount);
      d.fear += 9 * k;
      d.trust -= 9;
      d.suspicion += 6;
      d.resolve += 3; // threats harden him more than they break him
      d.cooperation -= 4;
      break;
    }
    case "accusation":
      if (a.flags.supportedAccusation) {
        d.fear += 7;
        d.resolve -= 7;
      } else {
        d.resolve += 6;
        d.trust -= 5;
        d.suspicion += 5;
        d.cooperation -= 3;
      }
      break;
    case "question":
      if (!a.flags.repetition) {
        d.cooperation += 2;
        d.trust += 1;
        d.suspicion -= 1;
      }
      break;
    case "greeting":
      d.trust += 1;
      break;
    default:
      break;
  }

  switch (a.evidenceStrength) {
    case "strong":
      d.fear += 10;
      d.resolve -= 12;
      d.suspicion += 2;
      break;
    case "weak":
      d.fear += 2;
      d.resolve -= 2;
      break;
    case "irrelevant":
      d.resolve += 4;
      d.trust -= 2;
      d.suspicion += 2;
      break;
  }
  if (a.flags.contradiction) {
    // Being caught in his own lie in front of the commission hits hard.
    d.resolve -= 14;
    d.fear += 6;
  }
  if (a.flags.repetition) {
    d.resolve += 3;
    d.cooperation -= 2;
  }
  return d;
}

export function applyDelta(state: NpcState, d: StateDelta): NpcState {
  return {
    fear: clamp(state.fear + (d.fear ?? 0)),
    trust: clamp(state.trust + (d.trust ?? 0)),
    resolve: clamp(state.resolve + (d.resolve ?? 0)),
    suspicion: clamp(state.suspicion + (d.suspicion ?? 0)),
    cooperation: clamp(state.cooperation + (d.cooperation ?? 0)),
  };
}

/** Distinct pieces of evidence shown so far that were relevant when shown. */
export function strongEvidenceShown(m: NpcMemory): string[] {
  return m.presented.filter((id) => content.evidenceById.has(id));
}

export function secretEligible(s: Secret, m: NpcMemory, state: NpcState): boolean {
  if (m.revealed.includes(s.id)) return false;
  if (s.requiresEvidence.length && !s.requiresEvidence.some((e) => m.presented.includes(e))) return false;
  if (s.requiresSecrets.some((r) => !m.revealed.includes(r))) return false;
  if (s.minSecrets && m.revealed.length < s.minSecrets) return false;
  if (s.minTrust !== undefined) {
    const fearRoute = s.orMinFear !== undefined && state.fear >= s.orMinFear;
    if (state.trust < s.minTrust && !fearRoute) return false;
  }
  return true;
}

export function fullAdmissionEligible(m: NpcMemory, state: NpcState): boolean {
  const fa = content.npc.fullAdmission;
  return (
    !m.fullAdmission &&
    strongEvidenceShown(m).length >= fa.minDistinctEvidence &&
    m.revealed.length >= fa.minSecrets &&
    state.resolve <= fa.maxResolve
  );
}

export interface Decision {
  behavior: Behavior;
  emotion: Emotion;
  secret?: Secret;
  utilities: Record<string, number>;
}

/** Picks the secret that best matches what the player is asking about right now. */
function pickSecret(a: TurnAnalysis, m: NpcMemory, state: NpcState): Secret | undefined {
  const eligible = content.npc.secrets.filter((s) => secretEligible(s, m, state));
  if (!eligible.length) return undefined;
  const evTopics = a.presentedEvidence ? content.evidenceById.get(a.presentedEvidence)?.topics ?? [] : [];
  const scored = eligible
    .map((s) => {
      let score = 0;
      for (const t of s.topics) {
        if (a.topics.includes(t)) score += 3;
        if (evTopics.includes(t)) score += 2;
      }
      if (a.presentedEvidence && s.requiresEvidence.includes(a.presentedEvidence)) score += 4;
      return { s, score };
    })
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score);
  return scored[0]?.s;
}

/** The admission he has already made that this question is about, if any. */
export function revealedFor(a: TurnAnalysis, m: NpcMemory) {
  return content.npc.secrets.filter((s) => m.revealed.includes(s.id)).find((s) => s.topics.some((t) => a.topics.includes(t)));
}

export function decide(a: TurnAnalysis, m: NpcMemory, state: NpcState): Decision {
  const { fear: F, trust: T, resolve: R, suspicion: S, cooperation: C } = state;
  const pressure = Math.min(strongEvidenceShown(m).length, 5) / 5;
  const strongNow = a.evidenceStrength === "strong";
  const asksSafe = a.topics.length > 0 && a.topics.every((t) => SAFE_TOPICS.includes(t));
  const NEG = -1e9;

  const secret = pickSecret(a, m, state);
  const u: Record<Behavior, number> = {
    denial: 0.55 * R + 0.3 * S - 0.3 * F - 25 * pressure,
    deflection: 0.4 * S + 0.3 * R - 0.2 * T + (a.topics.includes("officials") ? 18 : 0) + (a.evidenceStrength === "weak" ? 10 : 0),
    partial_cooperation: 0.5 * T + 0.4 * C - 0.3 * S + (asksSafe ? 30 : 0) + (a.intent === "greeting" ? 20 : 0),
    plea: 0.6 * F - 0.2 * R + (a.intent === "threat" ? 25 : 0) + (a.topics.includes("punishment") ? 15 : 0),
    contradiction: (a.flags.unsupportedAccusation ? 55 : 0) + (a.flags.irrelevantEvidence ? 50 : 0) + 0.25 * R,
    // An admission needs a matching secret whose evidence has been shown, and his resolve must already be cracking.
    partial_confession:
      secret && R <= 60
        ? 45 + 0.5 * F + 0.3 * T - 0.45 * R + (a.flags.contradiction ? 30 : 0) + (strongNow ? 25 : 0) + (a.flags.supportedAccusation ? 10 : 0)
        : NEG,
    // The full story comes only under real pressure, and only when no narrower admission fits the question.
    full_admission:
      fullAdmissionEligible(m, state) && !secret && (strongNow || a.flags.contradiction || a.flags.supportedAccusation || F >= 75) ? 200 : NEG,
    uncertain: a.flags.outOfScope ? 500 : NEG,
  };
  // Pressing the same point again never forces a confession; it only annoys him.
  if (a.flags.repetition && !strongNow) {
    u.partial_confession = NEG;
    u.full_admission = NEG;
  }
  // He remembers what he has already admitted: asked about it again, he does not deny it, he repeats it.
  if (!secret && revealedFor(a, m)) {
    u.partial_cooperation += 70;
    u.denial -= 30;
    u.deflection -= 20;
  }
  // Fair play: when nothing incriminating is on the table, an honest question gets an honest (if guarded) answer.
  if (asksSafe && a.intent !== "threat" && a.intent !== "accusation") {
    u.partial_cooperation += 15;
    u.denial -= 20; // there is nothing to deny about his name, his trade or the hard times
  }
  // After the full admission he has nothing left to hide about the break-in; he answers, tired.
  if (m.fullAdmission) {
    u.partial_cooperation += 60;
    u.denial -= 40;
  }

  const order: Behavior[] = ["uncertain", "full_admission", "partial_confession", "contradiction", "plea", "partial_cooperation", "deflection", "denial"];
  let best: Behavior = "denial";
  for (const b of order) if (u[b] > u[best]) best = b;

  const utilities: Record<string, number> = {};
  for (const [k, v] of Object.entries(u)) if (v > NEG / 2) utilities[k] = Math.round(v);

  return { behavior: best, emotion: emotionFor(best, a, state, m.fullAdmission), secret: best === "partial_confession" ? secret : undefined, utilities };
}

export function emotionFor(b: Behavior, a: TurnAnalysis, s: NpcState, afterAdmission = false): Emotion {
  if (b === "full_admission") return "broken";
  if (afterAdmission && b === "partial_cooperation") return "relieved";
  if (b === "plea") return "pleading";
  if (a.intent === "threat" || a.flags.unsupportedAccusation) return "angry";
  if (b === "partial_confession") return s.fear >= 60 ? "afraid" : "guarded";
  if (s.fear >= 70) return "afraid";
  if (b === "contradiction" || (s.resolve >= 65 && s.suspicion >= 55)) return "defensive";
  if (s.trust >= 60 && s.fear < 50) return "calm";
  if (b === "partial_cooperation" && s.trust >= 45) return "relieved";
  return "guarded";
}
