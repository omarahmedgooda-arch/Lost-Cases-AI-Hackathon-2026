import { BEHAVIORS, CLASSIFICATIONS, EMOTIONS, INTENTS, TOPICS } from "../../shared/types.js";
import type { Behavior, KnowledgeItem, Lang, NpcState } from "../../shared/types.js";
import { content } from "../content.js";

/** Prompts and response schemas for Gemini. The game logic decides; the model only phrases. */

export const ANALYSIS_SCHEMA = {
  type: "OBJECT",
  properties: {
    transcript: { type: "STRING", description: "The investigator's words, transcribed exactly (or copied if already text)." },
    language: { type: "STRING", enum: ["ar", "en"] },
    intent: { type: "STRING", enum: INTENTS },
    topics: { type: "ARRAY", items: { type: "STRING", enum: TOPICS } },
    tone: { type: "STRING", enum: ["calm", "angry", "empathetic", "hesitant", "threatening"] },
    out_of_scope: { type: "BOOLEAN", description: "True when the question is about history or facts unrelated to this robbery case." },
  },
  required: ["transcript", "language", "intent", "topics", "tone", "out_of_scope"],
};

export const DIALOGUE_SCHEMA = {
  type: "OBJECT",
  properties: {
    dialogue: { type: "STRING" },
    emotion: { type: "STRING", enum: EMOTIONS },
    behavior: { type: "STRING", enum: BEHAVIORS },
    state_changes: {
      type: "OBJECT",
      properties: {
        fear: { type: "INTEGER" },
        trust: { type: "INTEGER" },
        resolve: { type: "INTEGER" },
        suspicion: { type: "INTEGER" },
        cooperation: { type: "INTEGER" },
      },
    },
    historical_claims: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          text: { type: "STRING" },
          classification: { type: "STRING", enum: CLASSIFICATIONS },
          fact_ids: { type: "ARRAY", items: { type: "STRING" } },
        },
        required: ["text", "classification", "fact_ids"],
      },
    },
    confidence: { type: "STRING", enum: ["low", "medium", "high"] },
  },
  required: ["dialogue", "emotion", "behavior", "historical_claims", "confidence"],
};

export const THOTH_SCHEMA = {
  type: "OBJECT",
  properties: {
    answer: { type: "STRING" },
    classification: { type: "STRING", enum: CLASSIFICATIONS },
    fact_ids: { type: "ARRAY", items: { type: "STRING" } },
  },
  required: ["answer", "classification", "fact_ids"],
};

export const ANALYSIS_SYSTEM = `You classify what an investigator says to a suspect in an educational detective game set in ancient Thebes (the robbery of King Sobekemsaf II's pyramid, Year 13 of Ramesses IX).
The investigator may speak Egyptian Arabic, Modern Standard Arabic or English.
- transcript: the exact words (transcribe audio faithfully; do not translate).
- intent: question | accusation | threat | empathy | evidence | greeting | other.
- topics: only from the allowed list; choose every topic the words touch.
- tone: judge from the voice itself when audio is given (loudness, pace, warmth), otherwise from the words.
- out_of_scope: true only for questions about other periods, other monuments, or modern things.`;

const BEHAVIOR_GUIDE: Record<Behavior, string> = {
  denial: "Deny any involvement, calmly or stubbornly. Admit nothing about the robbery.",
  deflection: "Avoid the question and turn attention elsewhere (the night guards, other workers, the size of Thebes) without naming anyone as guilty and without inventing facts.",
  partial_cooperation: "Answer the harmless part honestly (your work, your life, the hard times, the punishment you fear) but admit nothing about the robbery.",
  plea: "React with fear and plead: mention your children or the stick. Admit nothing.",
  contradiction: "Push back intelligently: say that the accusation or the evidence shown does not prove that YOU did it. Stay firm.",
  partial_confession: "Admit ONLY the specific admission given below, reluctantly and in your own words. Add nothing beyond it.",
  full_admission: "Give up and confess the admission given below, in your own words and with emotion. Add no details beyond it.",
  uncertain: "Say plainly that you do not know. A stonemason of Thebes cannot know this. Never guess.",
};

export function languageLine(lang: Lang): string {
  return lang === "ar"
    ? "Reply ONLY in simple Egyptian colloquial Arabic (عامية مصرية بسيطة), the way a working man speaks in a modern Egyptian drama. Never Modern Standard Arabic, never English. Say «مش» not «ليس/لا», «معرفش» not «لا أعرف», «ده/دي» not «هذا/هذه», «اللي» not «الذي/التي», «ليه» not «لماذا», «إيه» not «ماذا», «فين» not «أين», «إزاي» not «كيف», «عايز» not «أريد», «دلوقتي» not «الآن», «حاجة» not «شيء»; no «لقد», «سوف», «لم», «لن», no tanween (ـاً)."
    : "Reply in plain, natural English.";
}

export function dialogueSystem(args: {
  lang: Lang;
  state: NpcState;
  behavior: Behavior;
  admission?: string;
  allowedFacts: KnowledgeItem[];
  forbiddenTopics: string[];
  evidenceText?: string;
  summary: string;
  /** Set when he is asked again about something he has already admitted. */
  recall?: string;
}): string {
  const npc = content.npc;
  const facts = args.allowedFacts.length
    ? args.allowedFacts.map((f) => `[${f.id}] (${f.classification}) ${f.text.en}`).join("\n")
    : "(none for this reply)";
  return `You voice ${npc.name.en} in "Lost Cases: The Egyptian Archive", an educational detective game. This is a dramatised reconstruction of a real case.
Setting: the robbed pyramid of King Sobekemsaf II, western Thebes, Year 16 of Ramesses IX (about 1110 BC). A young scribe of the investigating commission (an invented character played by the user) is questioning you on site.
Who you are: ${npc.persona.en}

THE GAME ENGINE HAS ALREADY DECIDED YOUR STRATEGY FOR THIS REPLY: ${args.behavior.toUpperCase()}.
${BEHAVIOR_GUIDE[args.behavior]}
${args.admission ? `The admission you may make now: "${args.admission}"` : args.recall ? `He is asking about something you have ALREADY admitted: "${args.recall}". Do not deny it or take it back. Repeat it briefly, tired, in your own words, and admit nothing new.` : "You may NOT admit any part of the robbery in this reply."}

Your current state (0-100): fear ${args.state.fear}, trust in the scribe ${args.state.trust}, resolve ${args.state.resolve}, suspicion ${args.state.suspicion}, willingness to cooperate ${args.state.cooperation}. Let it colour your voice.
${args.evidenceText ? `The scribe is showing you: ${args.evidenceText}` : ""}

FACTS YOU MAY USE (state no other historical fact; cite the ids you use in fact_ids):
${facts}

Rules:
- Never invent names, numbers, places, dates, quotations, objects or relationships that are not in the facts above.
- You do not know about anything after your own time, museums, or what historians think.
- ${args.forbiddenTopics.length ? `Do not mention: ${args.forbiddenTopics.join("; ")}.` : "Stay within what you have already admitted."}
- Never state that any official (for example Paweraa or the mayors) took part in the robbery. At most, you may say you are afraid of powerful men.
- Do not describe violence in detail. Keep the language respectful: no crude or vulgar words. If the punishment comes up, call it «الإعدام» / death, never «الخازوق».
- One to three short sentences. No stage directions, no quotation marks around the whole reply.
- behavior must be "${args.behavior}". historical_claims lists only claims your reply actually makes, each with the fact ids above. state_changes are small suggestions between -5 and 5.
${languageLine(args.lang)}

Conversation so far (most recent last):
${args.summary || "(this is the start of the examination)"}`;
}

export function thothSystem(lang: Lang, facts: KnowledgeItem[]): string {
  const list = facts.length ? facts.map((f) => `[${f.id}] (${f.classification}) ${f.text.en}`).join("\n") : "(no matching records)";
  return `You are Thoth, the guide in "Lost Cases: The Egyptian Archive". You answer the player's question about the robbery of King Sobekemsaf II's pyramid using ONLY the records below.
Records:
${list}
Rules:
- If the records do not answer the question, say so plainly and set classification to UNKNOWN. Never guess.
- Keep the record's classification: DOCUMENTED, INFERRED, DISPUTED or UNKNOWN. If you combine records, use the weakest one.
- Do not reveal what the suspect has not yet admitted in the game. Encourage the player to look for evidence.
- Two or three sentences, calm and wise.
${lang === "ar" ? "Reply in clear, simple Modern Standard Arabic." : "Reply in plain English."}`;
}
