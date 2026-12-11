import { h, show } from "./dom";
import { t, tx } from "../core/i18n";
import type { ScriptLine } from "../core/api";

/** Letterboxed story moments: typewriter subtitles, title captions, the grandfather's glowing book. */

const SPEAKER: Record<string, { ar: string; en: string }> = {
  saleem: { ar: "سليم", en: "Saleem" },
  thoth: { ar: "تحوت", en: "Thoth" },
  narrator: { ar: "", en: "" },
};

export class Cinematic {
  readonly root: HTMLElement;
  private barTop = h("div", { class: "cine-bar top" });
  private barBottom = h("div", { class: "cine-bar bottom" });
  private caption = h("div", { class: "cine-caption" });
  private box = h("div", { class: "cine-box" });
  private speaker = h("div", { class: "cine-speaker" });
  private line = h("div", { class: "cine-line", "data-test": "cine-line" });
  private hint = h("div", { class: "cine-hint" });
  private skipBtn: HTMLButtonElement;
  private book = h(
    "div",
    { class: "book hidden" },
    h("div", { class: "book-cover" }),
    h("div", { class: "book-page left" }),
    h("div", { class: "book-page right" }, h("div", { class: "book-glow" }), h("div", { class: "book-text" })),
  );
  private advance: (() => void) | null = null;
  private skipped = false;
  /** Two picture layers that cross-fade, each slowly drifting (a Ken Burns move). */
  private plates = [h("img", { class: "cine-plate", alt: "", draggable: "false" }), h("img", { class: "cine-plate", alt: "", draggable: "false" })];
  private plateIdx = 0;
  private plateSrc = "";
  onSkip?: () => void;

  constructor(parent: HTMLElement) {
    this.skipBtn = h("button", { class: "cine-skip", "data-test": "skip", text: t("skip"), on: { click: () => this.skip() } });
    this.box.append(this.speaker, this.line, this.hint);
    this.root = h("div", { class: "cinematic hidden" }, h("div", { class: "cine-plates" }, ...this.plates), this.barTop, this.barBottom, this.book, this.caption, this.box, this.skipBtn);
    parent.append(this.root);
    this.root.addEventListener("click", (e) => {
      if (e.target === this.skipBtn) return;
      this.advance?.();
    });
    document.addEventListener("keydown", (e) => {
      if (this.root.classList.contains("hidden")) return;
      if (e.code === "Escape") this.skip();
      else if (e.code === "Enter" || e.code === "Space") {
        e.preventDefault();
        this.advance?.();
      }
    });
  }

  private skip() {
    this.skipped = true;
    this.onSkip?.();
    this.advance?.();
  }

  private setPlate(src: string | undefined) {
    if (!src) {
      for (const p of this.plates) p.classList.remove("on");
      this.plateSrc = "";
      return;
    }
    if (src === this.plateSrc) return;
    this.plateSrc = src;
    const next = this.plates[1 - this.plateIdx];
    const prev = this.plates[this.plateIdx];
    next.src = src;
    next.classList.remove("on", "drift");
    void next.offsetWidth;
    next.classList.add("on", "drift");
    prev.classList.remove("on");
    this.plateIdx = 1 - this.plateIdx;
  }

  showBook(on: boolean, text = "") {
    show(this.book, on);
    (this.book.querySelector(".book-text") as HTMLElement).textContent = text;
    this.book.classList.toggle("open", on && !!text);
  }

  async play(lines: ScriptLine[], opts: { voice?: (l: ScriptLine) => Promise<void> | null; book?: boolean; dark?: boolean } = {}): Promise<"done" | "skipped"> {
    this.skipped = false;
    this.skipBtn.textContent = t("skip");
    this.hint.textContent = "⏎";
    show(this.root, true);
    this.root.classList.toggle("dark", !!opts.dark);
    requestAnimationFrame(() => this.root.classList.add("on"));
    for (const l of lines) {
      if (this.skipped) break;
      if (l.image || opts.dark) this.setPlate(l.image);
      this.root.classList.toggle("has-plate", !!this.plateSrc);
      if (l.speaker === "caption") {
        show(this.box, false);
        this.caption.textContent = tx(l.text);
        this.caption.classList.remove("in");
        void this.caption.offsetWidth;
        this.caption.classList.add("in");
        if (opts.book && !l.image && /16|١٦/.test(tx(l.text))) this.showBook(true, tx(l.text));
        await this.wait(3200);
        this.caption.classList.remove("in");
        continue;
      }
      show(this.box, true);
      this.speaker.textContent = tx(SPEAKER[l.speaker] ?? { ar: "", en: "" });
      this.box.dataset.speaker = l.speaker;
      const full = tx(l.text);
      const voice = opts.voice?.(l) ?? null;
      await this.type(full);
      if (this.skipped) break;
      const minTime = Math.max(1800, full.length * 55);
      await Promise.race([Promise.all([voice ?? Promise.resolve(), this.wait(minTime, true)]), this.wait(20000)]);
    }
    this.root.classList.remove("on");
    await new Promise((r) => setTimeout(r, 350));
    this.setPlate(undefined);
    this.root.classList.remove("has-plate");
    show(this.root, false);
    this.showBook(false);
    show(this.box, false);
    return this.skipped ? "skipped" : "done";
  }

  /** Subtitles fade in whole, like a film, instead of typing out. */
  private type(full: string): Promise<void> {
    this.line.textContent = full;
    this.line.classList.remove("in");
    void this.line.offsetWidth;
    this.line.classList.add("in");
    this.advance = null;
    return Promise.resolve();
  }

  /** Waits for a duration; a click or key press ends the wait early when `interruptible`. */
  private wait(ms: number, interruptible = true): Promise<void> {
    return new Promise((resolve) => {
      if (this.skipped) return resolve();
      const timer = window.setTimeout(finish, ms);
      function finish() {
        window.clearTimeout(timer);
        resolve();
      }
      if (interruptible)
        this.advance = () => {
          this.advance = null;
          finish();
        };
    });
  }
}
