import type { Classification, Source } from "../../shared/types";
import { CLASS_HELP, CLASS_LABEL, tx } from "../core/i18n";

/** Small DOM helpers. All text goes through textContent, never innerHTML, because AI output is untrusted. */

type Child = Node | string | number | null | undefined | false;
type Attrs = {
  class?: string;
  text?: string;
  dir?: string;
  title?: string;
  id?: string;
  type?: string;
  placeholder?: string;
  value?: string;
  href?: string;
  target?: string;
  rel?: string;
  disabled?: boolean;
  hidden?: boolean;
  tabindex?: number;
  role?: string;
  "aria-label"?: string;
  "aria-hidden"?: string;
  "data-id"?: string;
  "data-test"?: string;
  src?: string;
  alt?: string;
  loading?: string;
  draggable?: string;
  on?: Partial<Record<keyof HTMLElementEventMap, (e: any) => void>>;
  style?: Partial<CSSStyleDeclaration>;
};

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  const { on, style, text, ...rest } = attrs;
  for (const [k, v] of Object.entries(rest)) {
    if (v === undefined || v === false) continue;
    if (k === "class") el.className = String(v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
  if (style) Object.assign(el.style, style);
  if (text !== undefined) el.textContent = text;
  if (on) for (const [ev, fn] of Object.entries(on)) el.addEventListener(ev, fn as EventListener);
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
  }
  return el;
}

export function clear(el: HTMLElement) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export function badge(c: Classification): HTMLElement {
  return h("span", { class: `badge badge-${c.toLowerCase()}`, title: tx(CLASS_HELP[c]), text: tx(CLASS_LABEL[c]) });
}

export function sourceList(sources: Source[]): HTMLElement {
  return h(
    "ul",
    { class: "sources" },
    ...sources.map((s) =>
      h(
        "li",
        { dir: "ltr" },
        s.url ? h("a", { href: s.url, target: "_blank", rel: "noopener", text: s.title }) : h("span", { text: s.title }),
        s.institution ? h("span", { class: "src-inst", text: ` · ${s.institution}` }) : null,
        s.reference ? h("span", { class: "src-ref", text: ` · ${s.reference}` }) : null,
      ),
    ),
  );
}

export function sleep(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

export function show(el: HTMLElement, on = true) {
  el.classList.toggle("hidden", !on);
}
