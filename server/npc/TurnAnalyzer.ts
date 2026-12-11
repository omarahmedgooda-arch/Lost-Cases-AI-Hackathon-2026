import { content } from "../content.js";
import { mentionsOutOfScope, normalize, tokens, variants } from "../knowledge/HistoricalRetrievalService.js";
import type { NpcMemory } from "../sessions.js";
import type { Intent, Topic, TurnAnalysis, TurnFlags } from "../../shared/types.js";

/**
 * Turns the player's words (and any evidence shown) into structured facts the NPC brain can use.
 * Works fully offline with keyword rules; when live AI is available its classification is merged in.
 */

const TOPIC_WORDS: Record<Topic, string[]> = {
  entry: ["دخل", "دخلت", "دخلتوا", "دخلتو", "دخلتم", "دخول", "نفق", "حفر", "حفرت", "حفرتوا", "حفرتم", "فتحه", "طريق", "وصلتوا", "وصلتم", "enter", "entered", "get in", "got in", "tunnel", "dig", "dug", "breach", "way in", "inside"],
  tools: ["اداه", "ادوات", "ادواتكم", "ازميل", "ازاميل", "نحاس", "شاكوش", "قطع", "قطعت", "الحجر", "tool", "tools", "chisel", "copper", "cut", "cuts", "stone"],
  gold: ["دهب", "الدهب", "ذهب", "الذهب", "كنز", "مجوهرات", "تمايم", "تمائم", "حلي", "فضه", "gold", "treasure", "jewel", "jewels", "amulet", "amulets", "silver", "bronze", "loot"],
  mummy: ["مومياء", "موميا", "المومياء", "جثه", "mummy", "body"],
  coffins: ["تابوت", "التابوت", "توابيت", "التوابيت", "نار", "النار", "حرق", "حرقت", "ولعت", "ولعتوا", "ولع", "محروق", "coffin", "coffins", "fire", "burn", "burned", "burnt", "sarcophagus"],
  queen: ["ملكه", "الملكه", "زوجه", "زوجته", "مراته", "مرات", "نوب", "خعس", "queen", "wife", "nubkhaes"],
  division: ["قسم", "قسمتوا", "قسمتم", "قسمته", "نصيب", "نصيبك", "وزن", "وزنتوا", "كام", "قد ايه", "divide", "divided", "share", "split", "how much", "weigh"],
  accomplices: ["مين معاك", "مين كان معاك", "شركاء", "شريك", "شركاءك", "عصابه", "العصابه", "رجاله", "تمانيه", "ثمانيه", "حابي", "who else", "with you", "accomplice", "accomplices", "gang", "others", "partner", "hapiwer", "eight"],
  bribe: ["اتقبض", "قبض", "اتمسكت", "مسكوك", "حبس", "حبسوك", "سجن", "رشوه", "رشيت", "خع", "سابوك", "قبل كده", "قبل كدا", "before", "arrest", "arrested", "prison", "bribe", "bribed", "released"],
  officials: ["باورعا", "باسر", "عمده", "العمده", "الحراس", "حراس", "شرطه", "المدجاي", "الكبار", "مسؤول", "paweraa", "pawero", "paser", "mayor", "guard", "guards", "police", "medjay", "official", "officials"],
  hunger: ["جوع", "جعان", "جعانين", "قمح", "القمح", "اكل", "فقر", "عيال", "ليه حد", "لماذا", "why would", "hunger", "hungry", "grain", "food", "poor", "children"],
  self: ["انت مين", "اسمك", "شغلك", "بتشتغل", "صنعتك", "who are you", "your name", "your work", "what do you do", "job"],
  punishment: ["عقاب", "عقوبه", "خازوق", "الخازوق", "اعدام", "العصا", "عصايه", "ضرب", "punish", "punishment", "stake", "impale", "execute", "stick"],
  fate: ["هيحصل", "مصير", "مصيرك", "هيعملوا", "fate", "happen to you", "verdict", "sentence"],
  inspection: ["لجنه", "اللجنه", "تفتيش", "المفتشين", "التقرير", "commission", "inspection", "inspector", "inspectors", "report"],
};

/** Arabic stems matched inside words, so verb forms like "تدخلوا" or "حفرتوها" still count. */
const TOPIC_STEMS: Partial<Record<Topic, string[]>> = {
  entry: ["دخل", "نفق", "حفر", "اقتحم"],
  tools: ["ازميل", "ازاميل", "ادوات", "نحاس", "قطع"],
  gold: ["دهب", "ذهب", "مجوهر", "تمايم", "تمائم", "كنوز"],
  mummy: ["موميا", "جثه"],
  coffins: ["تابوت", "توابيت", "حرق", "ولع", "محروق"],
  queen: ["ملكه", "نوب خعس", "خعس"],
  division: ["قسمت", "قسمو", "نصيب", "وزنت"],
  accomplices: ["شريك", "شركا", "عصاب", "حابي"],
  bribe: ["اتقبض", "قبضو", "رشو", "حبسو", "اتحبس", "اتسجن"],
  officials: ["باورعا", "باسر", "عمده", "حراس", "شرطه", "مدجاي"],
  hunger: ["جوع", "جعان", "قمح", "فقر"],
  punishment: ["عقاب", "عقوب", "خازوق", "اعدام", "عصايه"],
  fate: ["مصير", "هيحصل"],
  inspection: ["تفتيش", "لجنه", "مفتش"],
};
const STEMS_N = Object.fromEntries(Object.entries(TOPIC_STEMS).map(([k, v]) => [k, (v ?? []).map(normalize)])) as Partial<Record<Topic, string[]>>;

const ACCUSATION = ["قول الحقيقه", "الحقيقه كلها", "tell the truth", "the whole truth", "انت سرقت", "انت اللي", "انت الحرامي", "حرامي", "اعترف", "كداب", "بتكدب", "بتكذب", "سارق", "انتو سرقتوا", "انتم سرقتم", "انت عملت", "انت دخلت", "you stole", "you robbed", "you did it", "confess", "liar", "lying", "thief", "admit it", "you broke"];
const THREAT = ["هضربك", "هنضربك", "هتضرب", "هتتعذب", "تعذيب", "هعدمك", "هنعلقك", "هموتك", "هتموت", "هوديك", "هجيب العصا", "beat you", "torture", "kill you", "impale you", "you will die", "or else", "i will hurt"];
const EMPATHY = ["متخافش", "ما تخافش", "اطمن", "عيالك", "ولادك", "فاهمك", "عارف انك", "مش هاذيك", "هساعدك", "صدقني", "بالراحه", "اهدي", "don't be afraid", "dont be afraid", "i understand", "your family", "your children", "i will help", "help you", "trust me", "calm down", "i know it's hard"];
const GREETING = ["السلام عليكم", "سلام", "ازيك", "صباح الخير", "مساء الخير", "hello", "hi", "greetings"];
const QUESTION_WORDS = ["ازاي", "ليه", "مين", "فين", "امتي", "ايه", "هل", "كام", "كيف", "لماذا", "من", "اين", "متي", "how", "why", "who", "where", "when", "what", "did", "do", "were", "have", "is", "are", "can"];

const norm = (list: string[]) => list.map(normalize);
const TOPIC_N = Object.fromEntries(Object.entries(TOPIC_WORDS).map(([k, v]) => [k, norm(v)])) as Record<Topic, string[]>;
const ACC_N = norm(ACCUSATION);
const THREAT_N = norm(THREAT);
const EMP_N = norm(EMPATHY);
const GREET_N = norm(GREETING);

function hasAny(q: string, words: string[]): boolean {
  const padded = ` ${q} `;
  const toks = new Set(q.split(" ").flatMap(variants));
  return words.some((w) => (w.includes(" ") ? padded.includes(` ${w} `) || padded.includes(` ${w}`) : toks.has(w)));
}

export function detectTopics(text: string): Topic[] {
  const q = normalize(text);
  const toks = q.split(" ");
  return (Object.keys(TOPIC_N) as Topic[]).filter(
    (t) => hasAny(q, TOPIC_N[t]) || (STEMS_N[t] ?? []).some((stem) => (stem.includes(" ") ? q.includes(stem) : toks.some((w) => w.includes(stem)))),
  );
}

export function detectIntent(text: string): Intent {
  const q = normalize(text);
  if (!q) return "other";
  if (hasAny(q, THREAT_N)) return "threat";
  if (hasAny(q, ACC_N)) return "accusation";
  if (hasAny(q, EMP_N)) return "empathy";
  const isQuestion = /[?؟]/.test(text) || QUESTION_WORDS.includes(q.split(" ")[0]);
  if (isQuestion) return "question";
  if (hasAny(q, GREET_N) && q.split(" ").length <= 4) return "greeting";
  return q.split(" ").length >= 2 ? "question" : "other";
}

function similarity(a: string, b: string): number {
  const A = new Set(tokens(a));
  const B = new Set(tokens(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

export interface AIAnalysis {
  intent?: Intent;
  topics?: Topic[];
  tone?: TurnAnalysis["tone"];
  outOfScope?: boolean;
}

export function analyzeTurn(args: {
  text: string;
  presentEvidenceId?: string;
  memory: NpcMemory;
  collected: Set<string>;
  ai?: AIAnalysis;
}): TurnAnalysis {
  const { text, memory, collected, ai } = args;
  const heurIntent = detectIntent(text);
  const heurTopics = detectTopics(text);

  // Merge with the AI classification. Safety-relevant heuristics (threats, accusations) always win.
  let intent: Intent = heurIntent;
  if (ai?.intent && heurIntent !== "threat" && heurIntent !== "accusation") intent = ai.intent;
  const topics = [...new Set([...heurTopics, ...(ai?.topics ?? [])])];

  const flags: TurnFlags = {
    contradiction: false,
    unsupportedAccusation: false,
    supportedAccusation: false,
    repetition: false,
    irrelevantEvidence: false,
    outOfScope: false,
    evidenceAlreadyShown: false,
  };

  // Evidence shown this turn.
  let evidenceStrength: TurnAnalysis["evidenceStrength"] = "none";
  let presented: string | undefined;
  const ev = args.presentEvidenceId ? content.evidenceById.get(args.presentEvidenceId) : undefined;
  if (ev && collected.has(ev.id)) {
    presented = ev.id;
    if (!text.trim()) intent = "evidence";
    const overlaps = topics.length === 0 || ev.topics.some((t) => topics.includes(t));
    if ((memory.presentedCount[ev.id] ?? 0) > 0) {
      evidenceStrength = "weak";
      flags.evidenceAlreadyShown = true;
    } else if (overlaps) {
      evidenceStrength = "strong";
    } else {
      evidenceStrength = "irrelevant";
      flags.irrelevantEvidence = true;
    }
    // Contradiction: the evidence goes against something he said himself.
    const exposed = ev.contradicts.filter((st) => memory.statementsMade.includes(st) && !memory.contradictionsExposed.includes(st));
    if (exposed.length && evidenceStrength !== "irrelevant") flags.contradiction = true;
  }

  if (intent === "accusation") {
    const backedNow = evidenceStrength === "strong";
    const backedBefore = memory.presented.some((id) => {
      const e = content.evidenceById.get(id);
      return e && (topics.length === 0 || e.topics.some((t) => topics.includes(t)));
    });
    if (backedNow || backedBefore) flags.supportedAccusation = true;
    else flags.unsupportedAccusation = true;
  }

  // Repetition: the same words again, or the same topic three times in a row without anything new.
  const recent = memory.history.slice(-5).map((h) => h.player);
  if (text.trim() && recent.some((p) => similarity(p, text) >= 0.7) && evidenceStrength !== "strong") flags.repetition = true;
  if (topics.length && evidenceStrength === "none") {
    const lastThree = memory.history.slice(-2);
    if (lastThree.length === 2 && lastThree.every((h) => detectTopics(h.player).some((t) => topics.includes(t)) && !h.presented)) {
      flags.repetition = true;
    }
  }

  flags.outOfScope = !!ai?.outOfScope || mentionsOutOfScope(text);
  if (flags.outOfScope && (evidenceStrength === "strong" || intent === "threat" || intent === "accusation")) flags.outOfScope = false;

  const tone: TurnAnalysis["tone"] =
    ai?.tone ?? (intent === "threat" ? "threatening" : intent === "accusation" ? "angry" : intent === "empathy" ? "empathetic" : "calm");

  return { intent, topics, tone, flags, presentedEvidence: presented, evidenceStrength };
}
