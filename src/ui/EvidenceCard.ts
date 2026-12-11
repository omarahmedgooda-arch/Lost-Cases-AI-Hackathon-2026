import { badge, h, show, sourceList } from "./dom";
import { t, tx } from "../core/i18n";
import type { EvidenceView, Text } from "../../shared/types";

/** Shown when the player inspects an evidence point: what we see, what the records say, and where that comes from. */

/** Pictures for each piece of evidence: a real museum photograph where one exists, otherwise a labelled reconstruction. */
export const EVIDENCE_MEDIA: Record<string, { src: string; real: boolean; caption: Text }> = {
  ev_inspection: {
    src: "/media/evidence/ev_inspection.jpg",
    real: true,
    caption: { ar: "بردية أبوت، المتحف البريطاني EA 10221 · photo Captmondo, CC BY-SA 2.5", en: "Abbott Papyrus, British Museum EA 10221 · photo Captmondo, CC BY-SA 2.5" },
  },
  ev_breach: { src: "/media/evidence/ev_breach.jpg", real: false, caption: { ar: "إعادة تصوّر بصري، ليست صورة حقيقية", en: "Visual reconstruction, not a photograph" } },
  ev_toolmarks: { src: "/media/evidence/ev_toolmarks.jpg", real: false, caption: { ar: "إعادة تصوّر بصري، ليست صورة حقيقية", en: "Visual reconstruction, not a photograph" } },
  ev_coffins: { src: "/media/evidence/ev_coffins.jpg", real: false, caption: { ar: "إعادة تصوّر بصري، ليست صورة حقيقية", en: "Visual reconstruction, not a photograph" } },
  ev_queen: { src: "/media/evidence/ev_queen.jpg", real: false, caption: { ar: "إعادة تصوّر بصري، ليست صورة حقيقية", en: "Visual reconstruction, not a photograph" } },
};

export function evidenceFigure(id: string, cls = "cat-figure"): HTMLElement | null {
  const m = EVIDENCE_MEDIA[id];
  if (!m) return null;
  const img = h("img", { src: m.src, alt: tx(m.caption), loading: "lazy", draggable: "false" });
  img.addEventListener("error", () => fig.classList.add("missing"));
  const fig = h("figure", { class: `${cls}${m.real ? " real" : ""}` }, img, h("figcaption", { text: tx(m.caption) }));
  return fig;
}

export function evidenceDetail(ev: EvidenceView, titleById: (id: string) => string): HTMLElement {
  return h(
    "div",
    { class: "ev-detail" },
    evidenceFigure(ev.id),
    h(
      "div",
      { class: "ev-head" },
      h("span", { class: "ev-kicker", text: `${t(ev.category === "document" ? "kindDocument" : "kindTrace")}` }),
      h("h3", { text: tx(ev.title) }),
    ),
    h("div", { class: "ev-recon" }, h("b", { text: t("reconstruction") + ": " }), tx(ev.reconstruction)),
    h("h4", { text: t("whatWeSee") }),
    h("p", { text: tx(ev.description) }),
    h("h4", { text: t("historicalContext") }),
    h("p", { text: tx(ev.historicalContext) }),
    h("h4", { text: t("whyItMatters") }),
    h("p", { text: tx(ev.relevance) }),
    h("h4", { text: t("claims") }),
    h(
      "ul",
      { class: "claims" },
      ...ev.claims.map((c) => h("li", {}, badge(c.classification), h("span", { text: " " + c.text }), c.caveat ? h("div", { class: "caveat", text: c.caveat }) : null)),
    ),
    ev.connections.length ? h("div", { class: "ev-links" }, h("b", { text: t("connections") + ": " }), ev.connections.map(titleById).join(" · ")) : null,
    h("h4", { text: t("sources") }),
    sourceList(ev.sources),
  );
}

export class EvidenceCard {
  readonly root: HTMLElement;
  private body = h("div", { class: "card-body" });
  private closeBtn: HTMLButtonElement;
  private resolve: (() => void) | null = null;
  private openedAt = 0;

  constructor(parent: HTMLElement) {
    this.closeBtn = h("button", { class: "btn primary", "data-test": "card-close", text: t("backToGame"), on: { click: () => this.close() } });
    this.root = h(
      "div",
      { class: "modal hidden", role: "dialog" },
      h("div", { class: "card", "data-test": "evidence-card" }, h("div", { class: "card-flag", text: t("addedToNotebook") }), this.body, h("div", { class: "card-actions" }, this.closeBtn)),
    );
    parent.append(this.root);
    document.addEventListener("keydown", (e) => {
      if (!this.root.classList.contains("hidden") && (e.code === "Escape" || e.code === "KeyE") && !e.repeat && performance.now() - this.openedAt > 250) {
        e.preventDefault();
        this.close();
      }
    });
  }

  open(ev: EvidenceView, titleById: (id: string) => string): Promise<void> {
    this.body.textContent = "";
    this.body.append(evidenceDetail(ev, titleById));
    this.closeBtn.textContent = t("backToGame");
    (this.root.querySelector(".card-flag") as HTMLElement).textContent = t("addedToNotebook");
    show(this.root, true);
    this.openedAt = performance.now();
    return new Promise((r) => (this.resolve = r));
  }

  get isOpen() {
    return !this.root.classList.contains("hidden");
  }

  close() {
    if (!this.isOpen) return;
    show(this.root, false);
    const r = this.resolve;
    this.resolve = null;
    r?.();
  }
}
