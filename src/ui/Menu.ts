import { h, show } from "./dom";
import { lang, setLang, t, tx } from "../core/i18n";
import type { EpisodeInfo } from "../core/api";

/** Title screen, pause menu, settings, and the closing card. */

export interface Settings {
  volume: number;
  /** The title-screen theme (the player can mute it from the corner of the menu). */
  music: boolean;
  voices: boolean;
  sensitivity: number;
  quality: "high" | "low";
}

export function loadSettings(): Settings {
  const d: Settings = { volume: 0.8, music: true, voices: true, sensitivity: 1, quality: "high" };
  try {
    return { ...d, ...JSON.parse(localStorage.getItem("lc.settings") || "{}") };
  } catch {
    return d;
  }
}

function saveSettings(s: Settings) {
  try {
    localStorage.setItem("lc.settings", JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

export class Menu {
  readonly main: HTMLElement;
  readonly pause: HTMLElement;
  readonly settingsEl: HTMLElement;
  readonly end: HTMLElement;
  private aiLine = h("div", { class: "menu-ai", "data-test": "menu-ai" });
  private continueBtn: HTMLButtonElement;
  private musicBtn?: HTMLButtonElement;
  private slide = 0;
  private slideTimer = 0;
  onNew?: () => void;
  /** Jump straight to the AI interrogation. */
  onQuick?: () => void;
  onMusic?: (on: boolean) => void;
  onContinue?: () => void;
  onResume?: () => void;
  onQuit?: () => void;
  onSettings?: (s: Settings) => void;
  onLang?: () => void;

  constructor(
    parent: HTMLElement,
    private episode: EpisodeInfo,
    private settings: Settings,
  ) {
    this.continueBtn = h("button", { class: "menu-btn", "data-test": "menu-continue", on: { click: () => this.onContinue?.() } });
    this.main = h("div", { class: "menu" });
    this.pause = h("div", { class: "overlay pause hidden" });
    this.settingsEl = h("div", { class: "overlay settings hidden" });
    this.end = h("div", { class: "overlay end hidden", "data-test": "end" });
    parent.append(this.main, this.pause, this.settingsEl, this.end);
    this.render();
  }

  render() {
    this.main.textContent = "";
    this.continueBtn.textContent = t("continue");
    this.continueBtn.className = "menu-btn";
    const en = lang() === "en";
    const langBtn = (code: "en" | "ar", label: string) =>
      h("button", {
        class: `menu-lang-btn${lang() === code ? " on" : ""}`,
        "data-test": `menu-lang-${code}`,
        text: label,
        on: {
          click: () => {
            if (lang() === code) return;
            setLang(code);
            this.render();
            this.onLang?.();
          },
        },
      });
    this.musicBtn = h("button", {
      class: `menu-music${this.settings.music ? " on" : ""}`,
      "data-test": "menu-music",
      title: t("music"),
      "aria-label": t("music"),
      on: { click: () => this.toggleMusic() },
    });
    this.musicBtn.innerHTML = SPEAKER_SVG;
    this.main.append(
      this.slides(),
      h("div", { class: "menu-shade" }),
      h(
        "div",
        { class: "menu-inner" },
        h("div", { class: "menu-kicker", dir: "ltr", text: "AI HACKATHON \u00b7 AI SUMMIT 2026" }),
        ornament("rule"),
        h("h1", { class: "menu-title", dir: "ltr", "aria-label": "Lost Cases" }, h("span", { text: "LOST" }), h("span", { text: "CASES" })),
        h("div", { class: "menu-sub", dir: "ltr", text: "THE EGYPTIAN ARCHIVE" }),
        ornament("lotus"),
        h("div", { class: "menu-sub-ar", dir: "rtl", text: en ? "The forgotten cases \u00b7 The Egyptian archive" : "القضايا المنسية \u00b7 الأرشيف المصري" }),
        h(
          "div",
          { class: "menu-buttons" },
          h("button", { class: "menu-btn primary", "data-test": "menu-new", text: t("newInvestigation"), on: { click: () => this.onNew?.() } }),
          this.continueBtn,
          h("button", { class: "menu-btn", "data-test": "menu-quick", text: t("quickInterrogation"), on: { click: () => this.onQuick?.() } }),
          h("button", { class: "menu-btn", "data-test": "menu-settings", text: t("settings"), on: { click: () => this.openSettings() } }),
        ),
        this.aiLine,
      ),
      h(
        "div",
        { class: "menu-foot", dir: "ltr" },
        h("div", { class: "menu-lang" }, langBtn("en", "ENGLISH"), h("span", { class: "menu-lang-sep", text: "|" }), langBtn("ar", "العربية"), this.musicBtn),
        h("div", { class: "menu-version", text: "v1.0.0" }),
      ),
    );
  }

  /** The title screen's backdrop: night views of the Theban West Bank, slowly moving and dissolving into each other. */
  private slides() {
    const wrap = h("div", { class: "menu-bg", "aria-hidden": "true" });
    const els = MENU_SLIDES.map((src, i) => {
      const el = h("div", { class: `menu-slide${i === this.slide ? " on" : ""}` });
      el.style.backgroundImage = `url("${src}")`;
      wrap.append(el);
      return el;
    });
    if (this.slideTimer) window.clearInterval(this.slideTimer);
    this.slideTimer = window.setInterval(() => {
      if (this.main.classList.contains("hidden") || document.hidden) return;
      els[this.slide].classList.remove("on");
      this.slide = (this.slide + 1) % els.length;
      const next = els[this.slide];
      // restart its slow push-in from the beginning
      next.style.animation = "none";
      void next.offsetWidth;
      next.style.animation = "";
      next.classList.add("on");
    }, 9000);
    return wrap;
  }

  private toggleMusic() {
    this.update({ music: !this.settings.music });
    this.musicBtn?.classList.toggle("on", this.settings.music);
    this.onMusic?.(this.settings.music);
  }

  setAI(text: string, cls: string) {
    this.aiLine.textContent = text;
    this.aiLine.className = `menu-ai ${cls}`;
  }

  showMain(on: boolean, canContinue = false) {
    show(this.main, on);
    show(this.continueBtn, canContinue);
  }

  showPause(on: boolean) {
    this.pause.textContent = "";
    this.pause.append(
      h(
        "div",
        { class: "panel small-panel" },
        h("h2", { text: t("paused") }),
        h("button", { class: "btn gold", "data-test": "pause-resume", text: t("resume"), on: { click: () => this.onResume?.() } }),
        h("button", { class: "btn", text: t("settings"), on: { click: () => this.openSettings() } }),
        h("button", { class: "btn ghost", text: t("quitToMenu"), on: { click: () => this.onQuit?.() } }),
      ),
    );
    show(this.pause, on);
  }

  openSettings() {
    const s = this.settings;
    const range = (min: number, max: number, step: number, value: number, onInput: (v: number) => void) => {
      const el = h("input", { type: "range", value: String(value) } as any) as HTMLInputElement;
      el.min = String(min);
      el.max = String(max);
      el.step = String(step);
      el.addEventListener("input", () => onInput(Number(el.value)));
      return el;
    };
    const voices = h("input", { type: "checkbox" } as any) as HTMLInputElement;
    voices.checked = s.voices;
    voices.addEventListener("change", () => this.update({ voices: voices.checked }));
    const quality = h("select", { class: "input" }, h("option", { value: "high", text: t("high") }), h("option", { value: "low", text: t("low") }));
    quality.value = s.quality;
    quality.addEventListener("change", () => this.update({ quality: quality.value as Settings["quality"] }));
    this.settingsEl.textContent = "";
    this.settingsEl.append(
      h(
        "div",
        { class: "panel small-panel" },
        h("h2", { text: t("settings") }),
        h("label", { class: "row" }, h("span", { text: t("volume") }), range(0, 1, 0.05, s.volume, (v) => this.update({ volume: v }))),
        h("label", { class: "row" }, h("span", { text: t("sensitivity") }), range(0.3, 2.5, 0.1, s.sensitivity, (v) => this.update({ sensitivity: v }))),
        h("label", { class: "row" }, h("span", { text: t("voices") }), voices),
        h("label", { class: "row" }, h("span", { text: t("quality") }), quality),
        h("button", { class: "btn gold", text: t("close"), on: { click: () => show(this.settingsEl, false) } }),
      ),
    );
    show(this.settingsEl, true);
  }

  private update(p: Partial<Settings>) {
    Object.assign(this.settings, p);
    saveSettings(this.settings);
    this.onSettings?.(this.settings);
  }

  showEnd(on: boolean) {
    this.end.textContent = "";
    this.end.append(
      h(
        "div",
        { class: "end-inner" },
        h("h1", { class: "menu-title small", dir: "ltr", "aria-label": "Lost Cases" }, h("span", { text: "LOST" }), h("span", { text: "CASES" })),
        h("div", { class: "menu-sub", dir: "ltr", text: "THE EGYPTIAN ARCHIVE" }),
        h("p", { class: "menu-tagline", text: t("tagline") }),
        h("div", { class: "sealed", text: t("nextCaseSealed") }),
        h("button", { class: "btn gold", "data-test": "end-menu", text: t("backToMenu"), on: { click: () => this.onQuit?.() } }),
      ),
    );
    show(this.end, on);
  }
}

const MENU_SLIDES = ["/media/key/menu.jpg", "/media/key/menu_westbank.jpg", "/media/key/menu_corridor.jpg"];

const SPEAKER_SVG =
  '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/>' +
  '<path class="wave" d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
  '<path class="mute" d="M16.5 9.5l5 5m0-5l-5 5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';

/** Thin gold rules with a small emblem in the middle, as in the title art. */
function ornament(kind: "rule" | "lotus") {
  const el = h("div", { class: `menu-orn ${kind}`, "aria-hidden": "true" });
  el.innerHTML =
    kind === "rule"
      ? '<svg viewBox="0 0 600 24"><path d="M10 12H262M338 12H590" stroke="currentColor" stroke-width="1"/><path d="M40 15H272M328 15H560" stroke="currentColor" stroke-width=".5" opacity=".6"/>' +
        '<path d="M276 12c8-7 16-9 24-9s16 2 24 9c-8 7-16 9-24 9s-16-2-24-9z" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="300" cy="12" r="4" fill="currentColor"/></svg>'
      : '<svg viewBox="0 0 600 40"><path d="M20 22H248M352 22H580" stroke="currentColor" stroke-width="1"/><path d="M60 26H252M348 26H540" stroke="currentColor" stroke-width=".5" opacity=".6"/>' +
        '<path d="M300 6c6 6 8 13 0 26c-8-13-6-20 0-26z" fill="currentColor"/><path d="M300 32c-4-9-11-15-22-16c4 9 11 15 22 16zM300 32c4-9 11-15 22-16c-4 9-11 15-22 16z" fill="currentColor" opacity=".85"/>' +
        '<path d="M262 22l8-5 8 5-8 5zM322 22l8-5 8 5-8 5z" fill="currentColor"/></svg>';
  return el;
}
