import { describe, expect, it } from "vitest";
import { mentionsOutOfScope, normalize, retrieve } from "../server/knowledge/HistoricalRetrievalService";
import { detectIntent, detectTopics } from "../server/npc/TurnAnalyzer";

describe("Historical retrieval", () => {
  it("normalises Arabic spelling variants", () => {
    expect(normalize("إزاي دخلتوا المقبرة؟")).toBe(normalize("ازاي دخلتوا المقبره"));
    expect(normalize("١٦٠")).toBe("160");
  });

  it("finds the entry route for an Arabic question", () => {
    const { results } = retrieve("إزاي قدرتوا تحفروا النفق؟", { audience: "all", topics: ["entry"] });
    expect(results[0].item.id).toBe("k_entry_route");
  });

  it("finds the bribe record for an English question", () => {
    const { results } = retrieve("Were you arrested before? Did you bribe a scribe?", { audience: "all", topics: ["bribe"] });
    expect(results.map((r) => r.item.id)).toContain("k_bribe");
  });

  it("never gives the suspect knowledge he could not have", () => {
    const { results } = retrieve("Paweraa Paser Abbott papyrus Brussels 1935", { audience: "npc", k: 20 });
    for (const r of results) expect(r.item.npcKnows).toBe(true);
  });

  it("flags questions outside the case", () => {
    expect(mentionsOutOfScope("مين بنى أهرامات الجيزة؟")).toBe(true);
    expect(mentionsOutOfScope("Tell me about Cleopatra")).toBe(true);
    expect(mentionsOutOfScope("إزاي دخلتوا الهرم؟")).toBe(false);
  });
});

describe("Turn analysis", () => {
  it("recognises Arabic verb forms through stems", () => {
    expect(detectTopics("إزاي قدرتوا تدخلوا المقبرة؟")).toContain("entry");
    expect(detectTopics("مين ولّعها في التوابيت؟")).toContain("coffins");
    expect(detectTopics("ومدفن الملكة؟")).toContain("queen");
  });

  it("separates threats, accusations and empathy", () => {
    expect(detectIntent("هضربك لو ما اتكلمتش")).toBe("threat");
    expect(detectIntent("انت الحرامي")).toBe("accusation");
    expect(detectIntent("متخافش، أنا مش هأذيك")).toBe("empathy");
    expect(detectIntent("How did you get in?")).toBe("question");
  });
});
