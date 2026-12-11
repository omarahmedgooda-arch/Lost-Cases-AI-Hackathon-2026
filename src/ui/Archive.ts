import { h, show } from "./dom";
import { t, tx } from "../core/i18n";
import { ARCHIVE, type ArchiveCase } from "../data/archive";

/**
 * The grandfather's book: the seven cases as pages. The first case opens the investigation;
 * the others are sealed and marked "coming soon".
 */
const isRtl = () => document.documentElement.dir === "rtl";

export class Archive {
  readonly root: HTMLElement;
  private strip = h("div", { class: "ar-strip", "data-test": "archive-strip" });
  private dots = h("div", { class: "ar-dots" });
  private continueBtn: HTMLButtonElement;
  private index = 0;
  private autoTimer: number | undefined;
  onStart?: () => void;
  onContinue?: () => void;
  onBack?: () => void;

  constructor(parent: HTMLElement) {
    this.continueBtn = h("button", { class: "btn", "data-test": "archive-continue", text: t("continue"), on: { click: () => this.onContinue?.() } });
    this.root = h("div", { class: "archive hidden", "data-test": "archive" });
    parent.append(this.root);
    window.addEventListener("keydown", (e) => {
      if (this.root.classList.contains("hidden")) return;
      // In Arabic the next page is to the left, so the arrow keys follow the reading direction.
      const step = isRtl() ? -1 : 1;
      if (e.key === "ArrowRight") this.go(this.index + step);
      else if (e.key === "ArrowLeft") this.go(this.index - step);
      else if (e.key === "Escape") this.onBack?.();
    });
    this.render();
  }

  render() {
    this.root.textContent = "";
    this.strip.textContent = "";
    this.dots.textContent = "";
    this.continueBtn.textContent = t("continue");
    ARCHIVE.forEach((c, i) => {
      this.strip.append(this.page(c));
      this.dots.append(h("button", { class: "ar-dot", "aria-label": `${t("caseWord")} ${c.number}`, on: { click: () => this.go(i) } }));
    });
    // The arrow on each side points outwards; which one is "next" depends on the reading direction.
    const rtl = isRtl();
    const leftStep = rtl ? 1 : -1;
    const left = h("button", { class: "ar-nav left", dir: "ltr", "aria-label": leftStep > 0 ? t("next") : t("previous"), text: "‹", on: { click: () => this.go(this.index + leftStep) } });
    const right = h("button", { class: "ar-nav right", dir: "ltr", "aria-label": leftStep > 0 ? t("previous") : t("next"), text: "›", on: { click: () => this.go(this.index - leftStep) } });
    this.root.append(
      h(
        "header",
        { class: "ar-head" },
        h("div", { class: "ar-kicker", text: t("archiveKicker") }),
        h("h1", { class: "ar-title", text: t("archiveTitle") }),
        h("div", { class: "ar-title-en", dir: "ltr", text: "THE EGYPTIAN ARCHIVE" }),
        h("p", { class: "ar-note", text: t("archiveNote") }),
      ),
      h("div", { class: "ar-stage" }, left, h("div", { class: "ar-window" }, this.strip), right),
      this.dots,
      h("div", { class: "ar-foot" }, h("button", { class: "btn ghost", "data-test": "archive-back", text: t("back"), on: { click: () => this.onBack?.() } })),
    );
    this.go(this.index, true);
  }

  private page(c: ArchiveCase): HTMLElement {
    const actions = c.open
      ? h(
          "div",
          { class: "ar-actions" },
          h("button", { class: "btn gold", "data-test": `archive-open-${c.id}`, text: t("openCase"), on: { click: () => this.onStart?.() } }),
          this.continueBtn,
        )
      : h("div", { class: "ar-seal", dir: "auto" }, h("span", { class: "ar-seal-ar", text: t("comingSoon") }), h("span", { class: "ar-seal-en", dir: "ltr", text: "COMING SOON" }));
    return h(
      "article",
      { class: `ar-page ${c.open ? "open" : "sealed"}`, "data-id": c.id },
      h(
        "figure",
        { class: "ar-figure" },
        h("img", { src: c.image, alt: "", loading: "lazy", draggable: "false" }),
        c.credit ? h("figcaption", { dir: "ltr", text: c.credit }) : null,
      ),
      h(
        "div",
        { class: "ar-body" },
        h("div", { class: "ar-num", dir: "ltr", text: `CASE ${c.number}` }),
        h("h2", { class: "ar-case-title", dir: "auto", text: tx(c.title) }),
        h("div", { class: "ar-when", dir: "auto", text: tx(c.when) }),
        h("p", { class: "ar-hook", dir: "auto", text: tx(c.hook) }),
        h("div", { class: `ar-status ${c.open ? "on" : ""}`, text: c.open ? t("playable") : t("comingSoon") }),
        actions,
      ),
    );
  }

  go(i: number, instant = false) {
    this.index = Math.max(0, Math.min(ARCHIVE.length - 1, i));
    this.strip.classList.toggle("instant", instant);
    this.strip.style.setProperty("--i", String(this.index));
    [...this.strip.children].forEach((p, k) => p.classList.toggle("current", k === this.index));
    [...this.dots.children].forEach((d, k) => d.classList.toggle("on", k === this.index));
  }

  /** Turns the pages one by one (used for the trailer capture and the idle menu). */
  autoplay(ms = 1600) {
    this.stopAutoplay();
    this.go(0, true);
    this.autoTimer = window.setInterval(() => {
      if (this.index >= ARCHIVE.length - 1) return this.stopAutoplay();
      this.go(this.index + 1);
    }, ms);
  }

  stopAutoplay() {
    if (this.autoTimer !== undefined) window.clearInterval(this.autoTimer);
    this.autoTimer = undefined;
  }

  show(on: boolean, canContinue = false) {
    if (on) this.render();
    show(this.continueBtn, canContinue);
    show(this.root, on);
    if (!on) this.stopAutoplay();
  }
}
