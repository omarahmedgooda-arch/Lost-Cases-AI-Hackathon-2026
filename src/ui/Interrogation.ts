import { badge, clear, h, show, sourceList } from "./dom";
import { EVIDENCE_MEDIA } from "./EvidenceCard";
import { BEHAVIOR_LABEL, EMOTION_LABEL, STATE_LABEL, t, tx } from "../core/i18n";
import { api, ApiError, type EpisodeInfo } from "../core/api";
import type { AudioManager } from "../audio/AudioManager";
import { Mic } from "../audio/Mic";
import type { Emotion, Lang, NpcState, Text, TurnResponse } from "../../shared/types";
import type { TranscriptEntry } from "../core/Store";

/** The examination of Amenpanefer: a scribe's dossier, not a chat window. */

interface Deps {
  getSession: () => string | null;
  getLang: () => Lang;
  audio: AudioManager;
  episode: EpisodeInfo;
  voices: () => boolean;
  aiMode: () => "live" | "offline";
  onEnd: () => void;
  onNpc: (state: NpcState, emotion: Emotion, broken: boolean) => void;
  onTranscript: (entries: TranscriptEntry[]) => void;
}

type SR = { start(): void; stop(): void; lang: string; interimResults: boolean; onresult: ((e: any) => void) | null; onerror: ((e: any) => void) | null; onend: (() => void) | null };

export class InterrogationUI {
  readonly root: HTMLElement;
  private log = h("div", { class: "iv-log", "data-test": "iv-log" });
  private input: HTMLInputElement;
  private sendBtn: HTMLButtonElement;
  private micBtn: HTMLButtonElement;
  private evBtn: HTMLButtonElement;
  private endBtn: HTMLButtonElement;
  private tray = h("div", { class: "iv-tray hidden", "data-test": "iv-tray" });
  private chips = h("div", { class: "iv-chips" });
  private pending = h("div", { class: "iv-pending hidden" });
  private meters = h("div", { class: "iv-meters" });
  private mood = h("div", { class: "iv-mood" });
  private strategy = h("div", { class: "iv-strategy", "data-test": "iv-strategy" });
  private why = h("div", { class: "iv-why" });
  private modeBadge = h("div", { class: "iv-mode", "data-test": "iv-mode" });
  /** The cinematic view: his portrait fills the screen; his last words play as subtitles. */
  private portraits: Record<"guarded" | "afraid" | "broken", HTMLImageElement> = {
    guarded: h("img", { class: "iv-portrait on", src: "/media/amenpanefer/guarded.jpg", alt: "", draggable: "false" }),
    afraid: h("img", { class: "iv-portrait", src: "/media/amenpanefer/afraid.jpg", alt: "", draggable: "false" }),
    broken: h("img", { class: "iv-portrait", src: "/media/amenpanefer/broken.jpg", alt: "", draggable: "false" }),
  };
  private subAsk = h("div", { class: "iv-sub-ask", dir: "auto" });
  private subLine = h("div", { class: "iv-sub-line", dir: "auto", "data-test": "iv-subtitle" });
  private subMeta = h("div", { class: "iv-sub-meta" });
  private sideOpen = true;
  private side!: HTMLElement;
  private nameEl = h("div", { class: "iv-name" });
  private roleEl = h("div", { class: "iv-role" });
  private noteEl = h("div", { class: "iv-note" });
  private busy = false;
  private evidence: { id: string; title: Text }[] = [];
  private pendingEvidence: string | null = null;
  private askedTopics = new Set<string>();
  private entries: TranscriptEntry[] = [];
  private mic = new Mic();
  private recording = false;
  /** The small line above the caption before a voice question, put back if the question is cancelled. */
  private askBefore = "";
  private recognition: SR | null = null;

  constructor(parent: HTMLElement, private deps: Deps) {
    this.input = h("input", { class: "input iv-input", type: "text", placeholder: t("typeQuestion"), "data-test": "iv-input" });
    this.input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") void this.send();
    });
    this.sendBtn = h("button", { class: "btn primary", "data-test": "iv-send", text: t("send"), on: { click: () => void this.send() } });
    this.micBtn = h("button", { class: "btn mic", "data-test": "iv-mic", title: t("holdToTalk"), text: "🎙" });
    this.micBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      void this.startRec();
    });
    for (const ev of ["pointerup", "pointerleave"]) this.micBtn.addEventListener(ev, () => void this.stopRec());
    this.evBtn = h("button", { class: "btn", "data-test": "iv-evidence", text: t("presentEvidence"), on: { click: () => this.toggleTray() } });
    this.endBtn = h("button", { class: "btn gold", "data-test": "iv-end", text: t("endExamination"), disabled: true, on: { click: () => this.deps.onEnd() } });

    const dossierBtn = h("button", { class: "iv-dossier-btn", title: t("dossier"), text: "𓏞", on: { click: () => this.toggleSide() } });
    this.side = h(
      "aside",
      { class: "iv-side" },
      h("div", { class: "iv-side-head" }, this.nameEl, this.roleEl, this.noteEl),
      this.mood,
      this.meters,
      this.strategy,
      h("details", { class: "iv-details" }, h("summary", { text: t("whyThisAnswer") }), this.why),
      h("div", { class: "iv-log-title", text: t("record") }),
      this.log,
    );
    const stage = h("div", { class: "iv-stage" }, this.portraits.guarded, this.portraits.afraid, this.portraits.broken, h("div", { class: "iv-vignette" }));
    const top = h("div", { class: "iv-top" }, this.modeBadge, h("div", { class: "iv-top-actions" }, dossierBtn, this.endBtn));
    const subs = h("div", { class: "iv-subs" }, this.subAsk, this.subLine, this.subMeta);
    const dock = h(
      "section",
      { class: "iv-main" },
      this.chips,
      this.pending,
      this.tray,
      h("div", { class: "iv-input-row" }, this.micBtn, this.input, this.evBtn, this.sendBtn),
    );
    this.root = h("div", { class: "interrogation hidden", "data-test": "interrogation" }, stage, top, subs, dock, this.side);
    parent.append(this.root);
  }

  get isOpen() {
    return !this.root.classList.contains("hidden");
  }

  open(evidence: { id: string; title: Text }[], opening: string | null, state: NpcState, restore: TranscriptEntry[]) {
    this.evidence = evidence;
    this.nameEl.textContent = tx(this.deps.episode.npc.name);
    this.roleEl.textContent = tx(this.deps.episode.npc.role);
    this.noteEl.textContent = t("dramatized");
    this.input.placeholder = t("typeQuestion");
    this.sendBtn.textContent = t("send");
    this.evBtn.textContent = t("presentEvidence");
    this.endBtn.textContent = t("endExamination");
    this.setMode(this.deps.aiMode());
    clear(this.log);
    this.entries = [];
    for (const e of restore) this.render(e);
    this.entries = [...restore];
    if (opening && !restore.length) this.push({ who: "npc", text: opening, meta: { behavior: "denial", emotion: "guarded" } });
    this.renderState(state, "guarded", null, {});
    this.setPortrait(state, "guarded", null, 0);
    const lastNpc = [...this.entries].reverse().find((e) => e.who === "npc");
    if (lastNpc) this.subtitle(lastNpc);
    this.renderChips();
    this.renderTray();
    show(this.root, true);
    this.deps.audio.tension(0.15);
    setTimeout(() => this.input.focus(), 50);
  }

  close() {
    show(this.root, false);
    this.deps.audio.tension(0);
  }

  /** A note from Thoth. It takes the caption only while his voice reads it (`caption`); otherwise it stays in the log. */
  thoth(text: string, caption = true) {
    this.push({ who: "thoth", text }, caption);
  }

  /** The caption goes back to his last line (after Thoth's note), unless a question is under way. */
  showLastLine() {
    if (this.recording || this.busy) return;
    this.captionRestore();
  }

  setMode(mode: "live" | "offline") {
    this.modeBadge.className = `iv-mode mode-${mode}`;
    this.modeBadge.textContent = `● ${t("interrogationActive")} · ${mode === "live" ? t("live") : t("offlineFallback")}`;
  }

  private push(e: TranscriptEntry, caption = true) {
    this.entries.push(e);
    this.render(e);
    if (e.who === "npc" || (e.who === "thoth" && caption)) this.subtitle(e);
    if (e.who === "player") {
      this.subAsk.textContent = e.text ? `${t("you")}: ${e.text}` : `${t("showing")}: ${String((e.meta as any)?.evidence ?? "")}`;
      this.subLine.textContent = "";
      clear(this.subMeta);
      this.subLine.classList.add("waiting");
    }
    this.deps.onTranscript(this.entries.slice(-60));
  }

  /** Show a line as a film subtitle over his portrait. */
  private subtitle(e: TranscriptEntry) {
    const m = (e.meta ?? {}) as Record<string, any>;
    this.subLine.classList.remove("waiting");
    this.subLine.classList.toggle("thoth", e.who === "thoth");
    this.subLine.textContent = e.text;
    clear(this.subMeta);
    if (e.who === "thoth") {
      this.subMeta.append(h("span", { class: "iv-speaker", text: tx({ ar: "تحوت", en: "Thoth" }) }));
      return;
    }
    this.subMeta.append(h("span", { class: "iv-speaker", text: tx(this.deps.episode.npc.name) }));
    if (m.behavior) this.subMeta.append(h("span", { class: `iv-behavior b-${m.behavior}`, text: tx(BEHAVIOR_LABEL[m.behavior as keyof typeof BEHAVIOR_LABEL]) }));
    if (m.revealed) this.subMeta.append(h("span", { class: "iv-sub-reveal", text: `★ ${t("newAdmission")}` }));
    const claims = (m.claims ?? []) as TurnResponse["claims"];
    if (claims.length) this.subMeta.append(h("span", { class: "iv-sub-claims" }, ...claims.map((c) => badge(c.classification))));
  }

  /** While he is asked by voice: no one's words in the caption yet, only a cue that the scribe is speaking. */
  private captionListening() {
    this.askBefore = this.subAsk.textContent ?? "";
    this.subAsk.textContent = `● ${t("listening")}`;
    this.subLine.classList.remove("thoth");
    this.subLine.classList.add("waiting");
    this.subLine.textContent = "";
    clear(this.subMeta);
  }

  /** He is thinking: "…" under his own name (never under the name of whoever spoke last). */
  private captionThinking() {
    this.subLine.classList.remove("thoth");
    this.subLine.classList.add("waiting");
    this.subLine.textContent = "…";
    clear(this.subMeta);
    this.subMeta.append(h("span", { class: "iv-speaker", text: tx(this.deps.episode.npc.name) }));
  }

  /** Back to his last line, as it was before a question that did not go through. */
  private captionRestore() {
    const last = [...this.entries].reverse().find((e) => e.who === "npc");
    this.subAsk.textContent = this.askBefore;
    this.askBefore = "";
    if (last) this.subtitle(last);
    else {
      this.subLine.textContent = "";
      this.subLine.classList.remove("waiting", "thoth");
      clear(this.subMeta);
    }
  }

  /** His face follows his state: guarded, then afraid, then broken once the truth is out. */
  private setPortrait(s: NpcState, emotion: Emotion, behavior: string | null, revealed: number) {
    const key: "guarded" | "afraid" | "broken" =
      behavior === "full_admission" || emotion === "broken" || revealed >= 3 ? "broken" : s.fear >= 55 || emotion === "afraid" || emotion === "pleading" ? "afraid" : "guarded";
    for (const [k, img] of Object.entries(this.portraits)) img.classList.toggle("on", k === key);
  }

  private toggleSide() {
    this.sideOpen = !this.sideOpen;
    this.root.classList.toggle("side-closed", !this.sideOpen);
  }

  private render(e: TranscriptEntry) {
    const m = (e.meta ?? {}) as Record<string, any>;
    let el: HTMLElement;
    if (e.who === "player") {
      el = h(
        "div",
        { class: "iv-entry player" },
        h("div", { class: "iv-who", text: t("you") }),
        e.text ? h("div", { class: "iv-text", dir: "auto", text: e.text }) : null,
        m.evidence ? h("div", { class: "iv-shown", text: `${t("showing")}: ${m.evidence}` }) : null,
      );
    } else if (e.who === "npc") {
      const claims = (m.claims ?? []) as TurnResponse["claims"];
      const flags = (m.flags ?? []) as string[];
      el = h(
        "div",
        { class: `iv-entry npc emo-${m.emotion ?? "guarded"}` },
        h(
          "div",
          { class: "iv-who" },
          tx(this.deps.episode.npc.name),
          m.behavior ? h("span", { class: `iv-behavior b-${m.behavior}`, text: tx(BEHAVIOR_LABEL[m.behavior as keyof typeof BEHAVIOR_LABEL]) }) : null,
          m.mode === "offline" && this.deps.aiMode() === "live" ? h("span", { class: "iv-fallback", text: t("offlineFallback") }) : null,
        ),
        h("div", { class: "iv-text", dir: "auto", text: e.text }),
        flags.length ? h("div", { class: "iv-flags" }, ...flags.map((f) => h("span", { class: `flag flag-${f}`, text: t(f as any) }))) : null,
        m.revealed ? h("div", { class: "iv-revealed", text: `★ ${t("newAdmission")}: ${tx(m.revealed as Text)}` }) : null,
        claims.length
          ? h(
              "details",
              { class: "iv-claims" },
              h("summary", {}, ...claims.map((c) => badge(c.classification)), h("span", { text: ` ${t("sources")} (${claims.length})` })),
              ...claims.map((c) => h("div", { class: "iv-claim" }, badge(c.classification), h("span", { text: " " + c.text }), c.caveat ? h("div", { class: "caveat", text: c.caveat }) : null, sourceList(c.sources))),
            )
          : null,
      );
    } else if (e.who === "thoth") {
      el = h("div", { class: "iv-entry thoth" }, h("div", { class: "iv-who", text: tx({ ar: "تحوت", en: "Thoth" }) }), h("div", { class: "iv-text", dir: "auto", text: e.text }));
    } else {
      el = h("div", { class: "iv-entry system", text: e.text });
    }
    this.log.append(el);
    this.log.scrollTop = this.log.scrollHeight;
  }

  private renderState(s: NpcState, emotion: Emotion, behavior: string | null, utilities: Record<string, number>) {
    clear(this.meters);
    for (const key of ["fear", "trust", "resolve", "suspicion", "cooperation"] as const) {
      this.meters.append(
        h(
          "div",
          { class: `meter m-${key}` },
          h("span", { class: "meter-label", text: tx(STATE_LABEL[key]) }),
          h("span", { class: "meter-bar" }, h("span", { class: "meter-fill", style: { width: `${s[key]}%` } })),
          h("span", { class: "meter-val", text: String(s[key]) }),
        ),
      );
    }
    this.mood.textContent = `${t("mood")}: ${tx(EMOTION_LABEL[emotion])}`;
    this.strategy.textContent = behavior ? `${t("strategy")}: ${tx(BEHAVIOR_LABEL[behavior as keyof typeof BEHAVIOR_LABEL])}` : "";
    clear(this.why);
    const top = Object.entries(utilities)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    const max = Math.max(1, ...top.map(([, v]) => v));
    for (const [k, v] of top) {
      this.why.append(
        h(
          "div",
          { class: "util" },
          h("span", { class: "util-label", text: tx(BEHAVIOR_LABEL[k as keyof typeof BEHAVIOR_LABEL]) }),
          h("span", { class: "util-bar" }, h("span", { class: "util-fill", style: { width: `${Math.max(4, (v / max) * 100)}%` } })),
          h("span", { class: "util-val", text: String(v) }),
        ),
      );
    }
  }

  private renderChips() {
    clear(this.chips);
    const qs = this.deps.episode.suggestedQuestions.filter((q) => !this.askedTopics.has(q.topic)).slice(0, 4);
    for (const q of qs) {
      this.chips.append(
        h("button", {
          class: "chip",
          text: tx(q.text),
          on: {
            click: () => {
              this.input.value = tx(q.text);
              this.input.focus();
            },
          },
        }),
      );
    }
  }

  private renderTray() {
    clear(this.tray);
    for (const ev of this.evidence) {
      this.tray.append(
        h("button", {
          class: `tray-item${this.pendingEvidence === ev.id ? " active" : ""}`,
          "data-id": ev.id,
          title: tx(ev.title),
          on: {
            click: () => {
              this.pendingEvidence = this.pendingEvidence === ev.id ? null : ev.id;
              this.renderPending();
              this.renderTray();
              show(this.tray, false);
              this.input.focus();
            },
          },
        },
          EVIDENCE_MEDIA[ev.id] ? h("img", { src: EVIDENCE_MEDIA[ev.id].src, alt: "", draggable: "false" }) : null,
          h("span", { text: tx(ev.title) }),
        ),
      );
    }
  }

  private renderPending() {
    clear(this.pending);
    const ev = this.evidence.find((e) => e.id === this.pendingEvidence);
    show(this.pending, !!ev);
    if (ev)
      this.pending.append(
        h("span", { text: `${t("showing")}: ${tx(ev.title)}` }),
        h("button", { class: "btn ghost small", text: "✕", on: { click: () => ((this.pendingEvidence = null), this.renderPending(), this.renderTray()) } }),
      );
  }

  private toggleTray() {
    show(this.tray, this.tray.classList.contains("hidden"));
  }

  private async send(audio?: string) {
    if (this.busy) return;
    const text = this.input.value.trim();
    const sid = this.deps.getSession();
    if (!sid || (!text && !this.pendingEvidence && !audio)) return;
    this.busy = true;
    this.sendBtn.disabled = true;
    const evId = this.pendingEvidence;
    const evTitle = evId ? tx(this.evidence.find((e) => e.id === evId)!.title) : undefined;
    if (!audio) this.push({ who: "player", text, meta: { evidence: evTitle } });
    this.input.value = "";
    this.pendingEvidence = null;
    this.renderPending();
    this.renderTray();
    const thinking = h("div", { class: "iv-entry thinking", text: "…" });
    // A spoken question is only known once the server has heard it; meanwhile show what is being shown, if anything.
    if (audio) this.subAsk.textContent = evTitle ? `${t("showing")}: ${evTitle}` : "";
    this.askBefore = "";
    this.captionThinking();
    this.log.append(thinking);
    this.log.scrollTop = this.log.scrollHeight;
    try {
      const r = await api.turn({ sessionId: sid, text: audio ? undefined : text, audioBase64: audio, audioMime: audio ? "audio/wav" : undefined, presentEvidenceId: evId ?? undefined, lang: this.deps.getLang() });
      thinking.remove();
      if (audio) this.push({ who: "player", text: r.heard, meta: { evidence: evTitle } });
      for (const tp of r.analysis.topics) this.askedTopics.add(tp);
      const flags = Object.entries(r.analysis.flags)
        .filter(([k, v]) => v && k !== "supportedAccusation")
        .map(([k]) => (k === "contradiction" ? "contradictionExposed" : k === "evidenceAlreadyShown" ? "alreadyShown" : k));
      if (r.notice && this.deps.aiMode() === "live") this.push({ who: "system", text: r.notice });
      this.push({
        who: "npc",
        text: r.npc.dialogue,
        meta: { behavior: r.npc.behavior, emotion: r.npc.emotion, claims: r.claims, flags, revealed: r.newlyRevealed?.title, mode: r.mode },
      });
      if (r.newlyRevealed) this.deps.audio.sfx("reveal");
      this.renderState(r.state, r.npc.emotion, r.npc.behavior, r.utilities);
      this.setPortrait(r.state, r.npc.emotion, r.npc.behavior, r.revealed.length);
      this.renderChips();
      this.endBtn.disabled = !r.canEnd;
      this.endBtn.title = r.canEnd ? "" : t("needMoreTurns");
      this.deps.audio.tension(Math.min(1, r.state.fear / 100 + (r.npc.behavior === "full_admission" ? -0.5 : 0)));
      this.deps.onNpc(r.state, r.npc.emotion, r.npc.behavior === "full_admission" || r.revealed.length >= 4);
      if (this.deps.voices() && r.npc.voice && this.deps.getLang() === "ar") void this.deps.audio.playVoice(r.npc.voice);
    } catch (e) {
      thinking.remove();
      const msg = e instanceof ApiError ? e.message : String(e);
      this.push({ who: "system", text: msg });
      this.captionRestore();
    } finally {
      this.busy = false;
      this.sendBtn.disabled = false;
      this.input.focus();
    }
  }

  private async startRec() {
    if (this.recording || this.busy) return;
    this.recording = true;
    this.micBtn.classList.add("rec");
    this.input.placeholder = t("listening");
    if (this.deps.aiMode() === "live") {
      try {
        await this.mic.start();
        this.captionListening();
        return;
      } catch {
        this.recording = false;
        this.micBtn.classList.remove("rec");
        this.input.placeholder = t("typeQuestion");
        this.push({ who: "system", text: t("micUnavailable") });
        return;
      }
    }
    // Offline: try the browser's own speech recognition, if it has one.
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Ctor) {
      this.recording = false;
      this.micBtn.classList.remove("rec");
      this.input.placeholder = t("typeQuestion");
      this.push({ who: "system", text: t("voiceNeedsLive") });
      return;
    }
    const rec: SR = new Ctor();
    rec.lang = this.deps.getLang() === "ar" ? "ar-EG" : "en-US";
    rec.interimResults = false;
    rec.onresult = (e: any) => {
      this.input.value = e.results?.[0]?.[0]?.transcript ?? "";
    };
    rec.onerror = () => this.push({ who: "system", text: t("micUnavailable") });
    rec.onend = () => {
      this.recognition = null;
      if (this.input.value.trim()) void this.send();
      else this.captionRestore();
    };
    this.recognition = rec;
    try {
      rec.start();
      this.captionListening();
    } catch {
      this.push({ who: "system", text: t("micUnavailable") });
    }
  }

  private async stopRec() {
    if (!this.recording) return;
    this.recording = false;
    this.micBtn.classList.remove("rec");
    this.input.placeholder = t("typeQuestion");
    if (this.recognition) {
      this.recognition.stop();
      return;
    }
    const wav = this.mic.stop();
    if (wav) await this.send(wav);
    else this.captionRestore();
  }
}
