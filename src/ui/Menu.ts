import { h, show } from "./dom";
import { lang, setLang, t, tx } from "../core/i18n";
import type { EpisodeInfo } from "../core/api";

/** Title screen, pause menu, settings, and the closing card. */

export interface Settings {
  volume: number;
  voices: boolean;
  sensitivity: number;
  quality: "high" | "low";
}

export function loadSettings(): Settings {
  const d: Settings = { volume: 0.8, voices: true, sensitivity: 1, quality: "high" };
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
  onNew?: () => void;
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
    this.continueBtn = h("button", { class: "btn", "data-test": "menu-continue", on: { click: () => this.onContinue?.() } });
    this.main = h("div", { class: "menu" });
    this.pause = h("div", { class: "overlay pause hidden" });
    this.settingsEl = h("div", { class: "overlay settings hidden" });
    this.end = h("div", { class: "overlay end hidden", "data-test": "end" });
    parent.append(this.main, this.pause, this.settingsEl, this.end);
    this.render();
  }

  render() {
    const ep = this.episode;
    this.main.textContent = "";
    this.continueBtn.textContent = t("continue");
    this.main.append(
      h(
        "div",
        { class: "menu-inner" },
        h("div", { class: "menu-kicker", text: "AI HACKATHON · AI SUMMIT 2026" }),
        h("h1", { class: "menu-title", dir: "ltr", text: "LOST CASES" }),
        h("div", { class: "menu-sub", dir: "ltr", text: "THE EGYPTIAN ARCHIVE" }),
        h("div", { class: "menu-sub-ar", text: "القضايا المنسية · الأرشيف المصري" }),
        h("p", { class: "menu-tagline", text: t("tagline") }),
        h(
          "div",
          { class: "case-card" },
          h("div", { class: "case-label", text: t("caseLabel") }),
          h("div", { class: "case-title", text: tx(ep.title) }),
          h("div", { class: "case-sub", text: tx(ep.subtitle) }),
        ),
        h(
          "div",
          { class: "menu-buttons" },
          h("button", { class: "btn gold big", "data-test": "menu-new", text: t("newInvestigation"), on: { click: () => this.onNew?.() } }),
          this.continueBtn,
          h("button", { class: "btn", text: t("settings"), on: { click: () => this.openSettings() } }),
          h("button", {
            class: "btn ghost",
            "data-test": "menu-lang",
            text: t("language"),
            on: {
              click: () => {
                setLang(lang() === "ar" ? "en" : "ar");
                this.render();
                this.onLang?.();
              },
            },
          }),
        ),
        this.aiLine,
        h("p", { class: "menu-fiction", text: t("fictionNote") }),
      ),
    );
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
        h("h1", { class: "menu-title", dir: "ltr", text: "LOST CASES" }),
        h("div", { class: "menu-sub", dir: "ltr", text: "THE EGYPTIAN ARCHIVE" }),
        h("p", { class: "menu-tagline", text: t("tagline") }),
        h("div", { class: "sealed", text: t("nextCaseSealed") }),
        h("button", { class: "btn gold", "data-test": "end-menu", text: t("backToMenu"), on: { click: () => this.onQuit?.() } }),
      ),
    );
    show(this.end, on);
  }
}
