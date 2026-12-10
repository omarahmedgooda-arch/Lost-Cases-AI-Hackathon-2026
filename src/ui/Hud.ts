import { h, show } from "./dom";
import { t } from "../core/i18n";

/** In-world overlay: crosshair, interaction prompt, objective, evidence count, Thoth's remarks, toasts. */

export class Hud {
  readonly root: HTMLElement;
  private prompt = h("div", { class: "hud-prompt hidden", "data-test": "prompt" });
  private objective = h("div", { class: "hud-objective" });
  private counter = h("div", { class: "hud-counter", "data-test": "counter" });
  private keys = h("div", { class: "hud-keys" });
  private toasts = h("div", { class: "hud-toasts" });
  private remark = h("div", { class: "hud-remark hidden" });
  private aiBadge = h("div", { class: "hud-ai" });
  private crosshair = h("div", { class: "hud-crosshair" });
  private remarkTimer = 0;

  constructor(parent: HTMLElement) {
    this.root = h("div", { class: "hud hidden" }, this.crosshair, this.prompt, h("div", { class: "hud-top" }, this.objective, this.counter), this.remark, this.toasts, this.keys, this.aiBadge);
    parent.append(this.root);
    this.keys.textContent = t("keys");
  }

  visible(on: boolean) {
    show(this.root, on);
  }

  refreshLang() {
    this.keys.textContent = t("keys");
  }

  setPrompt(text: string | null) {
    if (text) {
      this.prompt.textContent = text;
      show(this.prompt, true);
      this.crosshair.classList.add("active");
    } else {
      show(this.prompt, false);
      this.crosshair.classList.remove("active");
    }
  }

  setObjective(text: string) {
    this.objective.textContent = text;
  }

  setCounter(n: number, total: number) {
    this.counter.textContent = `${t("evidenceCount")}: ${n} / ${total}`;
  }

  setAI(mode: "live" | "offline" | "down", model?: string | null) {
    this.aiBadge.className = `hud-ai ai-${mode}`;
    this.aiBadge.textContent = mode === "live" ? `${t("aiLive")} · ${model ?? ""}` : mode === "offline" ? t("aiOffline") : t("serverDown");
  }

  /** A short line from Thoth in the corner, without stopping play. */
  remarkLine(speaker: string, text: string, ms = 6500) {
    this.remark.textContent = "";
    this.remark.append(h("span", { class: "remark-speaker", text: speaker }), h("span", { class: "remark-text", text }));
    show(this.remark, true);
    window.clearTimeout(this.remarkTimer);
    this.remarkTimer = window.setTimeout(() => show(this.remark, false), ms);
  }

  toast(text: string, kind: "info" | "good" | "warn" = "info") {
    const el = h("div", { class: `toast toast-${kind}`, text });
    this.toasts.append(el);
    setTimeout(() => el.classList.add("out"), 3200);
    setTimeout(() => el.remove(), 4000);
  }
}
