import { badge, clear, h, show, sourceList } from "./dom";
import { CLASS_HELP, CLASS_LABEL, t, tx } from "../core/i18n";
import { api, type BoardData } from "../core/api";
import { CLASSIFICATIONS } from "../../shared/types";
import type { Classification, Lang, ReportResult, Text } from "../../shared/types";

/** The final investigation board: sort what you learned by what the record can actually carry. */

export class BoardUI {
  readonly root: HTMLElement;
  private body = h("div", { class: "board-body" });
  private data: BoardData | null = null;
  private placements: Record<string, Classification> = {};
  onPlacements?: (p: Record<string, Classification>) => void;
  onContinue?: () => void;

  constructor(
    parent: HTMLElement,
    private getSession: () => string | null,
    private getLang: () => Lang,
    private evidenceTitle: (id: string) => string,
  ) {
    this.root = h("div", { class: "overlay board hidden", "data-test": "board" }, h("div", { class: "board-panel" }, this.body));
    parent.append(this.root);
  }

  async open(saved: Record<string, Classification>) {
    const sid = this.getSession();
    if (!sid) return;
    this.placements = { ...saved };
    show(this.root, true);
    clear(this.body);
    this.body.append(h("p", { class: "muted", text: t("loading") }));
    this.data = await api.board(sid);
    this.render();
  }

  close() {
    show(this.root, false);
  }

  private render() {
    const d = this.data!;
    clear(this.body);
    const unlocked = d.claims.filter((c) => c.unlocked);
    const locked = d.claims.filter((c) => !c.unlocked);

    const aside = h(
      "aside",
      { class: "board-aside" },
      h("h4", { text: t("evidenceCount") }),
      h("ul", { class: "plain" }, ...d.evidence.map((id) => h("li", { text: "• " + this.evidenceTitle(id) }))),
      d.admissions.length || d.fullAdmission
        ? h(
            "div",
            {},
            h("h4", { text: t("admissions") }),
            ...d.admissions.map((a) => h("blockquote", { dir: "auto", text: tx(a.text) })),
            d.fullAdmission ? h("blockquote", { class: "full", dir: "auto", text: tx(d.fullAdmission) }) : null,
          )
        : null,
      d.contradictions.length
        ? h("div", {}, h("h4", { text: t("contradictions") }), ...d.contradictions.map((c) => h("blockquote", { class: "contra", dir: "auto", text: tx(c.text) })))
        : null,
      h("div", { class: "legend-mini" }, ...CLASSIFICATIONS.map((c) => h("div", {}, badge(c), h("span", { class: "small", text: " " + tx(CLASS_HELP[c]) })))),
    );

    const rows = h("div", { class: "board-rows" });
    for (const c of unlocked) {
      const row = h("div", { class: "board-row", "data-id": c.id }, h("div", { class: "board-claim", dir: "auto", text: tx(c.text) }));
      const choices = h("div", { class: "board-choices" });
      for (const cls of CLASSIFICATIONS) {
        choices.append(
          h("button", {
            class: `choice choice-${cls.toLowerCase()}${this.placements[c.id] === cls ? " on" : ""}`,
            "data-cls": cls,
            text: tx(CLASS_LABEL[cls]),
            on: {
              click: () => {
                this.placements[c.id] = cls;
                this.onPlacements?.(this.placements);
                this.render();
              },
            },
          } as any),
        );
      }
      row.append(choices);
      rows.append(row);
    }
    for (const c of locked) rows.append(h("div", { class: "board-row locked" }, h("div", { class: "board-claim", text: `🔒 ${t("locked")}` }), h("div", { class: "small muted", text: tx(c.hint) })));

    const allPlaced = unlocked.every((c) => this.placements[c.id]);
    const conclusion = h("textarea", { class: "input board-conclusion", placeholder: t("yourConclusion") } as any) as HTMLTextAreaElement;
    conclusion.addEventListener("keydown", (e) => e.stopPropagation());
    const submit = h("button", {
      class: "btn gold",
      "data-test": "board-submit",
      text: allPlaced ? t("submitReport") : t("sortAllFirst"),
      disabled: !allPlaced,
      on: { click: () => void this.submit() },
    });
    this.body.append(
      h("header", { class: "board-header" }, h("h2", { text: t("reportTitle") }), h("p", { text: t("reportIntro") })),
      h("div", { class: "board-grid" }, aside, h("div", { class: "board-main" }, rows, conclusion, submit)),
    );
  }

  private async submit() {
    const sid = this.getSession();
    if (!sid) return;
    const r = await api.report(sid, this.placements, this.getLang());
    this.renderResult(r);
  }

  private renderResult(r: ReportResult) {
    const d = this.data!;
    const text = (id: string): Text => d.claims.find((c) => c.id === id)!.text;
    clear(this.body);
    const rows = h(
      "div",
      { class: "board-rows" },
      ...r.items.map((i) =>
        h(
          "div",
          { class: `board-row result ${i.isCorrect ? "ok" : "bad"}`, "data-id": i.claimId },
          h("div", { class: "board-claim", dir: "auto" }, h("span", { class: "mark", text: i.isCorrect ? "✓ " : "✗ " }), tx(text(i.claimId))),
          h(
            "div",
            { class: "result-line" },
            h("span", { class: "small muted", text: i.isCorrect ? t("correct") : t("incorrect") }),
            " ",
            badge(i.correct),
          ),
          h("p", { class: "small", text: tx(i.explanation) }),
          sourceList(i.sources),
        ),
      ),
    );
    this.body.append(
      h("header", { class: "board-header" }, h("h2", { text: t("reportTitle") }), h("p", { class: "score", text: `${r.correctCount} / ${r.total}` })),
      h("div", { class: "thoth-notes" }, ...r.thoth.map((l) => h("p", { class: "thoth-line", dir: "auto" }, h("span", { class: "thoth-mark", text: "𓅝 " }), tx(l)))),
      rows,
      h("button", { class: "btn gold", "data-test": "board-continue", text: t("continueToEnd"), on: { click: () => this.onContinue?.() } }),
    );
  }
}
