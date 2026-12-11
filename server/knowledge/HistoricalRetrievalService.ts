import { content } from "../content.js";
import type { KnowledgeItem, Topic } from "../../shared/types.js";

/**
 * Retrieves the knowledge items relevant to a question.
 * A small, controlled knowledge base: only verified items from data/episode1/knowledge.json.
 * Matching works on Arabic (with normalisation) and English.
 */

const DIACRITICS = /[ً-ْٰـ]/g;
const ARABIC_DIGITS = /[٠-٩]/g;

export function normalize(input: string): string {
  return input
    .toLowerCase()
    .replace(DIACRITICS, "")
    .replace(ARABIC_DIGITS, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Arabic attaches small words to the front of a word (و، ف، ب، ل، ك، ال). Strip them so "والنفق" matches "نفق". */
export function variants(token: string): string[] {
  const out = new Set([token]);
  let t = token;
  if (t.length > 3 && /^[وفبلك]/.test(t)) {
    t = t.slice(1);
    out.add(t);
  }
  if (t.length > 3 && t.startsWith("ال")) out.add(t.slice(2));
  if (token.length > 4 && token.startsWith("ال")) out.add(token.slice(2));
  return [...out];
}

const isArabic = (s: string) => /[\u0600-\u06FF]/.test(s);

export function tokens(input: string): string[] {
  return normalize(input)
    .split(" ")
    .filter((t) => t.length > 1);
}

export interface Retrieved {
  item: KnowledgeItem;
  score: number;
}

export interface RetrievalOptions {
  audience: "npc" | "all";
  topics?: Topic[];
  evidenceIds?: string[];
  k?: number;
}

const indexed = content.knowledge.map((item) => ({
  item,
  tags: item.tags.map(normalize).filter(Boolean),
  textTokens: new Set([...tokens(item.text.en), ...tokens(item.text.ar)].filter((t) => t.length >= 4)),
}));

export function retrieve(query: string, opts: RetrievalOptions): { results: Retrieved[]; maxScore: number } {
  const q = normalize(query);
  const qTokens = new Set(tokens(query).flatMap(variants));
  const evidenceKnowledge = new Set<string>();
  for (const id of opts.evidenceIds ?? []) for (const k of content.evidenceById.get(id)?.knowledgeIds ?? []) evidenceKnowledge.add(k);

  const scored: Retrieved[] = [];
  for (const entry of indexed) {
    if (opts.audience === "npc" && !entry.item.npcKnows) continue;
    let score = 0;
    for (const tag of entry.tags) {
      if (tag.includes(" ")) {
        if (q.includes(tag)) score += 2.5;
      } else if (qTokens.has(tag) || (tag.length >= 5 && q.includes(tag))) {
        score += 2;
      } else if (isArabic(tag) && tag.length >= 3 && [...qTokens].some((t) => t.length > tag.length && t.includes(tag))) {
        score += 1.5; // stem inside a longer verb form, e.g. "تحفروا" contains "حفر"
      }
    }
    if (opts.topics?.length) for (const t of entry.item.topics) if (opts.topics.includes(t)) score += 1.5;
    let overlap = 0;
    for (const t of qTokens) if (entry.textTokens.has(t)) overlap += 0.35;
    score += Math.min(overlap, 2);
    if (evidenceKnowledge.has(entry.item.id)) score += 2.5;
    if (score > 0) scored.push({ item: entry.item, score: Math.round(score * 100) / 100 });
  }
  scored.sort((a, b) => b.score - a.score);
  const k = opts.k ?? 5;
  return { results: scored.slice(0, k), maxScore: scored[0]?.score ?? 0 };
}

/** Names and things clearly outside this case. Used to answer with honest uncertainty instead of guessing. */
const OUT_OF_SCOPE = [
  "giza", "الجيزه", "khufu", "خوفو", "cheops", "tutankhamun", "توت عنخ", "cleopatra", "كليوباترا", "napoleon", "نابليون",
  "sphinx", "ابو الهول", "alexander", "الاسكندر", "akhenaten", "اخناتون", "nefertiti", "نفرتيتي", "hatshepsut", "حتشبسوت",
  "kadesh", "قادش", "ramesses ii", "رمسيس الثاني", "رمسيس التاني", "moses", "موسي", "rome", "روما", "قيصر", "caesar",
  "computer", "كمبيوتر", "internet", "انترنت", "phone", "موبايل", "تليفون", "chatgpt", "artificial intelligence", "ذكاء اصطناعي",
  "football", "كوره", "car", "عربيه", "electricity", "كهربا", "museum", "متحف", "british", "بريطاني", "1935", "brussels", "بروكسل",
];

export function mentionsOutOfScope(query: string): boolean {
  const q = ` ${normalize(query)} `;
  return OUT_OF_SCOPE.some((term) => q.includes(` ${normalize(term)}`));
}

export function knowledgeById(id: string): KnowledgeItem | undefined {
  return content.knowledgeById.get(id);
}
