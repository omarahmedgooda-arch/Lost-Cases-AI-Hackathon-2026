import { badge, clear, h, show, sourceList } from "./dom";
import { evidenceDetail, EVIDENCE_MEDIA } from "./EvidenceCard";
import { CLASS_HELP, CLASS_LABEL, t, tx } from "../core/i18n";
import { api } from "../core/api";
import { CLASSIFICATIONS } from "../../shared/types";
import type { EvidenceView, Lang } from "../../shared/types";

/** The investigation notebook (Tab): collected evidence, what was admitted, and "Ask Thoth". */

export class Notebook {
  readonly root: HTMLElement;
  private list = h("div", { class: "nb-list" });
  private detail = h("div", { class: "nb-detail" });
  private thothOut = h("div", { class: "nb-thoth-out", "data-test": "thoth-answer" });
  private input: HTMLInputElement;
  private title = h("h2");
  private evidence: EvidenceView[] = [];
  private selected: string | null = null;
  onClose?: () => void;

  constructor(
    parent: HTMLElement,
    private getSession: () => string | null,
    private getLang: () => Lang,
    private titleById: (id: string) => string,
  ) {
    this.input = h("input", { class: "input", type: "text", placeholder: t("askThothPlaceholder"), "data-test": "thoth-input" });
    const askBtn = h("button", { class: "btn", text: t("ask"), on: { click: () => void this.ask() } });
    this.input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") void this.ask();
      // Tab / Escape close the notebook even while the cursor is in the question box.
      if (e.key === "Tab" || e.key === "Escape") {
        e.preventDefault();
        this.input.blur();
        this.close();
      }
    });
    // Escape anywhere inside the open notebook closes it.
    document.addEventListener("keydown", (e) => {
      if (e.code === "Escape" && this.isOpen && e.target !== this.input) this.close();
    });
    const legend = h(
      "div",
      { class: "nb-legend" },
      h("h4", { text: t("legend") }),
      ...CLASSIFICATIONS.map((c) => h("div", { class: "legend-row" }, badge(c), h("span", { text: " " + tx(CLASS_HELP[c]) }))),
    );
    this.root = h(
      "div",
      { class: "overlay notebook hidden", "data-test": "notebook" },
      h(
        "div",
        { class: "nb-panel" },
        h("div", { class: "nb-header" }, this.title, h("button", { class: "btn ghost", text: "✕", "aria-label": t("close"), on: { click: () => this.close() } })),
        h("div", { class: "nb-columns" }, h("div", { class: "nb-side" }, this.list, legend), this.detail),
        h("div", { class: "nb-thoth" }, h("div", { class: "nb-thoth-row" }, h("span", { class: "thoth-mark", text: "𓅝" }), this.input, askBtn), this.thothOut),
      ),
    );
    parent.append(this.root);
  }

  get isOpen() {
    return !this.root.classList.contains("hidden");
  }

  async open() {
    this.title.textContent = t("notebook");
    this.input.placeholder = t("askThothPlaceholder");
    show(this.root, true);
    const sid = this.getSession();
    if (sid) {
      try {
        this.evidence = (await api.evidence(sid, this.getLang())).evidence;
      } catch {
        /* keep what we had */
      }
    }
    this.render();
  }

  close() {
    show(this.root, false);
    this.onClose?.();
  }

  private render() {
    clear(this.list);
    clear(this.detail);
    if (!this.evidence.length) {
      this.detail.append(h("p", { class: "muted", text: t("notebookEmpty") }));
      return;
    }
    if (!this.selected || !this.evidence.find((e) => e.id === this.selected)) this.selected = this.evidence[0].id;
    for (const ev of this.evidence) {
      this.list.append(
        h(
          "button",
          { class: `nb-item${ev.id === this.selected ? " active" : ""}`, "data-id": ev.id, on: { click: () => ((this.selected = ev.id), this.render()) } },
          EVIDENCE_MEDIA[ev.id] ? h("img", { class: "nb-thumb", src: EVIDENCE_MEDIA[ev.id].src, alt: "", loading: "lazy", draggable: "false" }) : null,
          h("span", { class: "nb-item-text" }, h("span", { class: "nb-item-title", text: tx(ev.title) }), h("span", { class: "nb-item-short", text: tx(ev.short) })),
        ),
      );
    }
    const ev = this.evidence.find((e) => e.id === this.selected)!;
    this.detail.append(evidenceDetail(ev, this.titleById));
  }

  private async ask() {
    const q = this.input.value.trim();
    const sid = this.getSession();
    if (!q || !sid) return;
    clear(this.thothOut);
    this.thothOut.append(h("p", { class: "muted", text: "…" }));
    try {
      const r = await api.thoth(sid, q, this.getLang());
      clear(this.thothOut);
      this.thothOut.append(
        h("div", { class: "thoth-answer" }, badge(r.classification), h("span", { text: " " + r.answer })),
        r.claims.length ? sourceList(r.claims.flatMap((c) => c.sources)) : h("p", { class: "muted small", text: tx(CLASS_HELP.UNKNOWN) }),
      );
    } catch (e) {
      clear(this.thothOut);
      this.thothOut.append(h("p", { class: "muted", text: (e as Error).message }));
    }
  }

  labels() {
    return CLASS_LABEL;
  }
}
