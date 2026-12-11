import { content, pick } from "../content.js";
import type { Session } from "../sessions.js";
import type { BoardClaimView, Classification, Lang, ReportResult, Text } from "../../shared/types.js";

/** The final investigation board: the player sorts statements by how well the record supports them. */

function unlocked(session: Session, req: { evidence?: string[]; secrets?: string[] }): boolean {
  const evOk = (req.evidence ?? []).every((e) => session.collected.has(e));
  const secOk = (req.secrets ?? []).every((s) => session.npc.revealed.includes(s));
  return evOk && secOk;
}

export function boardFor(session: Session): BoardClaimView[] {
  return content.board.map((b) => ({ id: b.id, text: b.text, unlocked: unlocked(session, b.requires), hint: b.hint }));
}

const COMMENTS: Record<string, { wrongIf: Classification[]; text: Text }> = {
  b_paweraa: {
    wrongIf: ["DOCUMENTED", "INFERRED"],
    text: { en: "A suspicion is not a record. No document proves Paweraa protected the thieves.", ar: "الشك ليس سجلًا. لا توجد وثيقة تثبت أن باورعا حمى اللصوص." },
  },
  b_reliable: {
    wrongIf: ["DOCUMENTED", "INFERRED"],
    text: { en: "A confession taken under the stick tells us what was said, not always what was true.", ar: "الاعتراف المأخوذ تحت العصا يخبرنا بما قيل، لا دائمًا بما حدث." },
  },
  b_fate: {
    wrongIf: ["DOCUMENTED", "INFERRED"],
    text: { en: "Death was the law. Whether it was his fate, the records we have do not say.", ar: "كان الإعدام هو القانون. أما إن كان مصيره، فالسجلات التي بين أيدينا لا تقول." },
  },
  b_skill: {
    wrongIf: ["DOCUMENTED"],
    text: { en: "You saw the cuts and you know the trade. The link between them is your reasoning, not the scribe's words.", ar: "رأيت القطوع وتعرف الصنعة. لكن الربط بينهما استنتاجك أنت، لا كلمات الكاتب." },
  },
  b_perspective: {
    wrongIf: ["DOCUMENTED"],
    text: { en: "That the record leans towards Paweraa is a reading of it. The papyrus does not say so of itself.", ar: "ميل السجل إلى جانب باورعا قراءة له، والبردية لا تقول ذلك عن نفسها." },
  },
  b_beating: {
    wrongIf: ["INFERRED", "DISPUTED", "UNKNOWN"],
    text: { en: "The scribes wrote it down themselves: \"examined with the stick\". That much is certain.", ar: "كتبها الكتبة بأنفسهم: «استُجوب بالعصا». هذا مؤكد." },
  },
};

export function evaluate(session: Session, placements: Record<string, string>, lang: Lang): ReportResult {
  const items = content.board
    .filter((b) => unlocked(session, b.requires))
    .map((b) => {
      const placed = (["DOCUMENTED", "INFERRED", "DISPUTED", "UNKNOWN"] as Classification[]).includes(placements[b.id] as Classification)
        ? (placements[b.id] as Classification)
        : null;
      return {
        claimId: b.id,
        placed,
        correct: b.correct,
        isCorrect: placed === b.correct,
        explanation: b.explanation,
        sources: b.sourceIds.map((s) => content.sourceById.get(s)!).filter(Boolean),
      };
    });
  const correctCount = items.filter((i) => i.isCorrect).length;
  const thoth: Text[] = [];
  for (const i of items) {
    const c = COMMENTS[i.claimId];
    if (c && i.placed && c.wrongIf.includes(i.placed)) thoth.push(c.text);
  }
  if (correctCount >= Math.ceil(items.length * 0.8)) {
    thoth.unshift({ en: "You kept what is known apart from what is believed. That is the work of an archivist.", ar: "فصلت بين ما نعرفه وما نظنه. هذا هو عمل حافظ الأرشيف." });
  }
  thoth.push({ en: "Every case leaves traces. Not every trace leads to the truth.", ar: "كل قضية تترك أثرًا. وليس كل أثر يقود إلى الحقيقة." });
  const result: ReportResult = { items, correctCount, total: items.length, thoth: thoth.slice(0, 4) };
  session.report = result;
  return result;
}

export function explain(t: Text, lang: Lang) {
  return pick(t, lang);
}
