import { content, pick } from "../content.js";
import { liveAIEnabled, config } from "../config.js";
import { retrieve } from "../knowledge/HistoricalRetrievalService.js";
import { analyzeTurn, type AIAnalysis } from "./TurnAnalyzer.js";
import { applyDelta, computeDelta, decide, revealedFor, type StateDelta } from "./NPCStateManager.js";
import { generateJSON, type Content } from "../ai/GeminiClient.js";
import { ANALYSIS_SCHEMA, ANALYSIS_SYSTEM, DIALOGUE_SCHEMA, dialogueSystem } from "../ai/prompts.js";
import { validateAnalysis, validateDialogue, type ValidDialogue } from "../ai/AIResponseValidator.js";
import { offlineReply } from "../ai/OfflineResponder.js";
import type { Session } from "../sessions.js";
import { INTENTS, TOPICS } from "../../shared/types.js";
import type { ClaimView, Intent, KnowledgeItem, Lang, NpcState, Topic, TurnResponse } from "../../shared/types.js";

export class TurnError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const SECRET_KNOWLEDGE = new Set([...content.npc.secrets.flatMap((s) => s.knowledgeIds), ...content.npc.fullAdmission.knowledgeIds]);

function revealedKnowledge(session: Session): Set<string> {
  const ids = new Set<string>();
  for (const s of content.npc.secrets) if (session.npc.revealed.includes(s.id)) s.knowledgeIds.forEach((k) => ids.add(k));
  if (session.npc.fullAdmission) content.npc.fullAdmission.knowledgeIds.forEach((k) => ids.add(k));
  return ids;
}

export function claimViews(ids: string[], lang: Lang, texts?: Map<string, string>): ClaimView[] {
  return ids
    .map((id) => content.knowledgeById.get(id))
    .filter((k): k is KnowledgeItem => !!k)
    .map((k) => ({
      id: k.id,
      text: texts?.get(k.id) ?? pick(k.text, lang),
      classification: k.classification,
      sourceIds: k.sourceIds,
      caveat: k.caveat ? pick(k.caveat, lang) : undefined,
      sources: k.sourceIds.map((s) => content.sourceById.get(s)!).filter(Boolean),
    }));
}

export function startInterrogation(session: Session, lang: Lang) {
  if (session.collected.size < content.episode.minEvidenceForInterrogation) {
    throw new TurnError("Collect more evidence before the examination.", 409);
  }
  const opening = content.npc.statements[0];
  if (!session.npc.statementsMade.includes(opening.id)) session.npc.statementsMade.push(opening.id);
  return {
    opening: pick(opening.text, lang),
    openingVoice: `npc_${opening.id}`,
    statement: { id: opening.id, text: opening.text },
    state: session.npc.state,
    mode: liveAIEnabled() ? ("live" as const) : ("offline" as const),
    npc: { name: content.npc.name, role: content.npc.role },
  };
}

async function liveAnalysis(text: string, audio?: { data: string; mime: string }): Promise<(AIAnalysis & { transcript: string }) | undefined> {
  const parts: Content["parts"] = [];
  if (audio) parts.push({ inlineData: { mimeType: audio.mime, data: audio.data } });
  parts.push({ text: audio ? "Transcribe and classify the investigator's spoken words." : `Investigator said: "${text}"` });
  const { data } = await generateJSON({
    models: config.analysisModels,
    system: ANALYSIS_SYSTEM,
    contents: [{ role: "user", parts }],
    schema: ANALYSIS_SCHEMA,
    temperature: 0.1,
    timeoutMs: 15000,
  });
  const v = validateAnalysis(data, { intents: INTENTS, topics: TOPICS, tones: ["calm", "angry", "empathetic", "hesitant", "threatening"] });
  if (!v) return undefined;
  return {
    transcript: v.transcript,
    intent: v.intent as Intent | undefined,
    topics: v.topics as Topic[],
    tone: v.tone as AIAnalysis["tone"],
    outOfScope: v.outOfScope,
  };
}

function historyContents(session: Session): Content[] {
  return session.npc.history.slice(-6).flatMap((h) => [
    { role: "user" as const, parts: [{ text: h.player || "(shows evidence)" }] },
    { role: "model" as const, parts: [{ text: JSON.stringify({ dialogue: h.npc, behavior: h.behavior, emotion: h.emotion }) }] },
  ]);
}

function summary(session: Session, lang: Lang): string {
  const lines: string[] = [];
  const said = content.npc.statements.filter((s) => session.npc.statementsMade.includes(s.id)).map((s) => pick(s.text, lang));
  if (said.length) lines.push(`Your earlier cover story: ${said.join(" / ")}`);
  const admitted = content.npc.secrets.filter((s) => session.npc.revealed.includes(s.id)).map((s) => pick(s.text, lang));
  if (admitted.length) lines.push(`You have already admitted: ${admitted.join(" / ")}`);
  const shown = session.npc.presented.map((id) => pick(content.evidenceById.get(id)!.title, "en"));
  if (shown.length) lines.push(`Evidence the scribe has shown you: ${shown.join(", ")}`);
  for (const h of session.npc.history.slice(-6)) lines.push(`Scribe: ${h.player || "(shows evidence)"}\nYou (${h.behavior}): ${h.npc}`);
  return lines.join("\n");
}

export async function interrogationTurn(
  session: Session,
  req: { text?: string; audioBase64?: string; audioMime?: string; presentEvidenceId?: string; lang?: Lang },
): Promise<TurnResponse> {
  if (session.collected.size < content.episode.minEvidenceForInterrogation) throw new TurnError("Collect more evidence before the examination.", 409);
  const now = Date.now();
  if (now - session.lastTurnAt < 500) throw new TurnError("Too fast. Wait a moment.", 429);
  session.lastTurnAt = now;

  const lang: Lang = req.lang ?? session.lang;
  const m = session.npc;
  const live = liveAIEnabled();
  let mode: "live" | "offline" | "recorded" = live ? "live" : "offline";
  let notice: string | undefined;
  let heard = (req.text ?? "").trim().slice(0, 500);

  if (req.presentEvidenceId && !session.collected.has(req.presentEvidenceId)) throw new TurnError("You have not found that evidence.", 400);
  if (!heard && !req.presentEvidenceId && !req.audioBase64) throw new TurnError("Say something or show evidence.", 400);

  // 1. Hear and classify.
  let ai: AIAnalysis | undefined;
  if (req.audioBase64) {
    if (!live) throw new TurnError("Voice questions need the live AI (GEMINI_API_KEY). Type your question instead.", 409);
    try {
      const a = await liveAnalysis("", { data: req.audioBase64, mime: req.audioMime || "audio/wav" });
      if (!a?.transcript) throw new Error("empty transcript");
      heard = a.transcript.slice(0, 500);
      ai = a;
    } catch {
      throw new TurnError("Could not understand the recording. Try again or type.", 502);
    }
  } else if (live && heard) {
    try {
      ai = await liveAnalysis(heard);
    } catch (e) {
      notice = "AI classification unavailable; used keyword rules.";
    }
  }

  // 2. Analyse the turn against what has happened so far.
  const analysis = analyzeTurn({ text: heard, presentEvidenceId: req.presentEvidenceId, memory: m, collected: session.collected, ai });
  if (analysis.intent === "empathy") m.empathyCount++;
  if (analysis.intent === "threat") m.threatCount++;
  if (analysis.flags.unsupportedAccusation) m.unsupportedCount++;
  for (const t of analysis.topics) m.topicCounts[t] = (m.topicCounts[t] ?? 0) + 1;
  if (analysis.presentedEvidence) {
    m.presentedCount[analysis.presentedEvidence] = (m.presentedCount[analysis.presentedEvidence] ?? 0) + 1;
    if (analysis.evidenceStrength !== "irrelevant" && !m.presented.includes(analysis.presentedEvidence)) m.presented.push(analysis.presentedEvidence);
  }

  // 3. Update the NPC's state, then choose a strategy.
  const ruleDelta = computeDelta(analysis, m);
  let state = applyDelta(m.state, ruleDelta);
  const decision = decide(analysis, m, state);

  // 4. What he may say: retrieved facts he could know, minus anything he has not yet admitted.
  const already = revealedKnowledge(session);
  const nowRevealing = new Set<string>(
    decision.behavior === "full_admission"
      ? content.npc.fullAdmission.knowledgeIds
      : decision.secret?.knowledgeIds ?? [],
  );
  const retrieved = retrieve(heard || pick(content.evidenceById.get(analysis.presentedEvidence ?? "")?.title ?? { ar: "", en: "" }, "en"), {
    audience: "npc",
    topics: analysis.topics,
    evidenceIds: analysis.presentedEvidence ? [analysis.presentedEvidence] : [],
    k: 4,
  }).results.map((r) => r.item);
  const coopTopic = (["self", "hunger", "punishment"] as Topic[]).find((t) => analysis.topics.includes(t));
  const coopIds = coopTopic ? content.npc.lines.cooperation[coopTopic]?.knowledgeIds ?? [] : [];
  const allowedIds = new Set<string>();
  if (decision.behavior !== "uncertain") {
    for (const k of retrieved) if (!SECRET_KNOWLEDGE.has(k.id) || already.has(k.id)) allowedIds.add(k.id);
    coopIds.forEach((k) => allowedIds.add(k));
    nowRevealing.forEach((k) => allowedIds.add(k));
  }
  const allowedFacts = [...allowedIds].map((id) => content.knowledgeById.get(id)!).filter((k) => k && k.npcKnows);
  const forbiddenMarkers = content.npc.secrets
    .filter((s) => !m.revealed.includes(s.id) && s.id !== decision.secret?.id && !(decision.behavior === "full_admission" && fullAdmissionCovers(s.id)))
    .flatMap((s) => s.markers);

  // A denial on a topic with a cover story commits him to that story (used later to catch contradictions).
  let statement = undefined as undefined | { id: string; text: { ar: string; en: string } };
  if (decision.behavior === "denial") {
    const st = content.npc.statements.find((s) => !m.statementsMade.includes(s.id) && s.topics.some((t) => analysis.topics.includes(t)));
    if (st) statement = { id: st.id, text: st.text };
  }

  // 5. Phrase the reply: live AI (validated) or the offline fallback.
  let dialogue = "";
  let emotion = decision.emotion;
  let claimIds: string[] = [];
  let claimTexts = new Map<string, string>();
  let confidence: "low" | "medium" | "high" = "medium";
  let aiDelta: StateDelta = {};

  // The moments that must sound exactly right (his cover story, admissions, repeating an admission)
  // use the recorded lines even when the live AI is on: they come from the historical record and
  // play instantly. The live AI still heard and classified the question; it writes everything else.
  const recordedMoment =
    decision.behavior === "partial_confession" ||
    decision.behavior === "full_admission" ||
    (decision.behavior === "denial" && !!statement) ||
    (decision.behavior === "partial_cooperation" && !decision.secret && !!revealedFor(analysis, m));
  let voice: string | undefined;

  if (live && !recordedMoment) {
    const evidence = analysis.presentedEvidence ? content.evidenceById.get(analysis.presentedEvidence) : undefined;
    const admission =
      decision.behavior === "full_admission" ? content.npc.fullAdmission.text.en : decision.secret ? decision.secret.text.en : undefined;
    let system = dialogueSystem({
      lang,
      state,
      behavior: decision.behavior,
      admission,
      allowedFacts,
      forbiddenTopics: forbiddenMarkers.length ? content.npc.secrets.filter((s) => !m.revealed.includes(s.id) && s.id !== decision.secret?.id).map((s) => s.title.en) : [],
      evidenceText: evidence ? `${evidence.title.en}: ${evidence.description.en}` : undefined,
      summary: summary(session, lang),
      recall: decision.behavior === "partial_cooperation" && !decision.secret ? revealedFor(analysis, m)?.text.en : undefined,
    });
    if (statement) system += `\nYour cover story for this topic (say it in your own words): "${statement.text.en}"`;
    const contents: Content[] = [
      ...historyContents(session),
      { role: "user", parts: [{ text: (heard ? `Scribe: "${heard}"` : "The scribe silently shows you the evidence.") + (evidence ? ` [Shows: ${evidence.title.en}]` : "") }] },
    ];
    let result: ValidDialogue | undefined;
    let reason = "";
    for (let attempt = 0; attempt < 2 && !result; attempt++) {
      try {
        const sys = attempt === 0 ? system : `${system}\n\nYOUR PREVIOUS REPLY WAS REJECTED: ${reason}. Follow every rule exactly.`;
        const { data } = await generateJSON({ models: config.dialogueModels, system: sys, contents, schema: DIALOGUE_SCHEMA, temperature: 0.85 });
        const v = validateDialogue(data, { expectedBehavior: decision.behavior, allowedFacts, forbiddenMarkers, lang });
        if (v.ok) result = v.value;
        else reason = v.reason;
      } catch (e) {
        reason = (e as Error).message;
        break;
      }
    }
    if (result) {
      dialogue = result.dialogue;
      emotion = result.emotion;
      confidence = result.confidence;
      aiDelta = result.stateChanges;
      for (const c of result.claims) for (const id of c.factIds) if (!claimIds.includes(id)) claimIds.push(id);
      // Admissions always carry their facts, even if the model forgot to cite them.
      nowRevealing.forEach((id) => !claimIds.includes(id) && claimIds.push(id));
    } else {
      mode = "offline";
      notice = `Live AI reply rejected or unavailable (${reason.slice(0, 120)}). Offline fallback used for this turn.`;
    }
  }
  if (!dialogue) {
    const off = offlineReply(decision, analysis, m, lang, session.turns, session.seed);
    dialogue = off.dialogue;
    claimIds = off.knowledgeIds;
    voice = off.voice;
    if (live && recordedMoment) mode = "recorded";
    if (off.statementId) statement = content.npc.statements.find((s) => s.id === off.statementId);
    confidence = decision.behavior === "uncertain" ? "low" : "medium";
  }

  // 6. AI suggestions may nudge the state only in the direction the rules already point (server-authoritative).
  const nudged: Partial<NpcState> = {};
  for (const key of ["fear", "trust", "resolve", "suspicion", "cooperation"] as const) {
    const r = ruleDelta[key] ?? 0;
    const s = aiDelta[key] ?? 0;
    if (s !== 0 && (r === 0 || Math.sign(r) === Math.sign(s))) nudged[key] = Math.round(s / 2);
  }
  state = applyDelta(state, nudged);
  m.state = state;

  // 7. Commit memory.
  let newlyRevealed: TurnResponse["newlyRevealed"];
  if (decision.behavior === "partial_confession" && decision.secret) {
    m.revealed.push(decision.secret.id);
    m.state = applyDelta(m.state, { trust: 3, resolve: -3 });
    state = m.state;
    newlyRevealed = { id: decision.secret.id, title: decision.secret.title };
  }
  if (decision.behavior === "full_admission") {
    m.fullAdmission = true;
    for (const id of ["s_entry", "s_gold", "s_queen"]) if (!m.revealed.includes(id)) m.revealed.push(id);
    newlyRevealed = { id: "full_admission", title: { en: "Full admission", ar: "اعتراف كامل" } };
  }
  if (analysis.flags.contradiction && analysis.presentedEvidence) {
    const ev = content.evidenceById.get(analysis.presentedEvidence)!;
    for (const st of ev.contradicts) if (m.statementsMade.includes(st) && !m.contradictionsExposed.includes(st)) m.contradictionsExposed.push(st);
  }
  if (statement && !m.statementsMade.includes(statement.id)) m.statementsMade.push(statement.id);
  session.turns++;
  m.history.push({
    turn: session.turns,
    player: heard,
    npc: dialogue,
    behavior: decision.behavior,
    emotion,
    presented: analysis.presentedEvidence,
    knowledgeIds: claimIds,
    flags: analysis.flags,
  });

  return {
    turn: session.turns,
    mode,
    notice,
    heard,
    analysis,
    npc: { dialogue, emotion, behavior: decision.behavior, voice },
    state,
    utilities: decision.utilities,
    claims: claimViews(claimIds, lang, claimTexts),
    confidence,
    revealed: [...m.revealed],
    newlyRevealed,
    statement: statement ? { id: statement.id, text: statement.text } : undefined,
    canEnd: session.turns >= content.episode.minTurnsToEnd || m.fullAdmission,
  };
}

function fullAdmissionCovers(secretId: string) {
  return ["s_entry", "s_gold", "s_queen"].includes(secretId);
}
