import { h, show } from "./dom";
import { t, tx } from "../core/i18n";
import type { ScriptLine } from "../core/api";

/** Letterboxed story moments: typewriter subtitles, title captions, the grandfather's glowing book. */

const SPEAKER: Record<string, { ar: string; en: string }> = {
  saleem: { ar: "سليم", en: "Saleem" },
  thoth: { ar: "تحوت", en: "Thoth" },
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

  constructor(parent: HTMLElement) {
    this.skipBtn = h("button", { class: "cine-skip", "data-test": "skip", text: t("skip"), on: { click: () => this.skip() } });
    this.box.append(this.speaker, this.line, this.hint);
    this.root = h("div", { class: "cinematic hidden" }, this.barTop, this.barBottom, this.book, this.caption, this.box, this.skipBtn);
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
    this.advance?.();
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
      if (l.speaker === "caption") {
        show(this.box, false);
        this.caption.textContent = tx(l.text);
        this.caption.classList.remove("in");
        void this.caption.offsetWidth;
        this.caption.classList.add("in");
        if (opts.book && /16|١٦/.test(tx(l.text))) this.showBook(true, tx(l.text));
        await this.wait(3200);
        this.caption.classList.remove("in");
        continue;
      }
      show(this.box, true);
      this.speaker.textContent = tx(SPEAKER[l.speaker]);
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
    show(this.root, false);
    this.showBook(false);
    show(this.box, false);
    return this.skipped ? "skipped" : "done";
  }

  private type(full: string): Promise<void> {
    return new Promise((resolve) => {
      let i = 0;
      this.line.textContent = "";
      const timer = window.setInterval(() => {
        i += 2;
        this.line.textContent = full.slice(0, i);
        if (i >= full.length) done();
      }, 30);
      const done = () => {
        window.clearInterval(timer);
        this.line.textContent = full;
        this.advance = null;
        resolve();
      };
      this.advance = done;
    });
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
