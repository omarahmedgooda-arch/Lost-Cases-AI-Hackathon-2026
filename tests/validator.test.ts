import { describe, expect, it } from "vitest";
import { validateDialogue, weakest } from "../server/ai/AIResponseValidator";
import { content } from "../server/content";

const facts = ["k_entry_route", "k_torch", "k_amenpanefer"].map((id) => content.knowledgeById.get(id)!);
const base = {
  dialogue: "ماشي... دخلنا من مقبرة نب آمون اللي جنب الهرم.",
  emotion: "afraid",
  behavior: "partial_confession",
  state_changes: { fear: 30, trust: -2 },
  historical_claims: [{ text: "دخلوا من مقبرة نب آمون", classification: "DISPUTED", fact_ids: ["k_entry_route"] }],
  confidence: "high",
};
const ctx = { expectedBehavior: "partial_confession" as const, allowedFacts: facts, forbiddenMarkers: ["نوب خعس", "160"], lang: "ar" as const };

describe("AIResponseValidator", () => {
  it("accepts a valid reply and lets the knowledge base set the classification", () => {
    const v = validateDialogue(base, ctx);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.value.claims[0].classification).toBe("DOCUMENTED");
    expect(v.value.stateChanges.fear).toBe(5); // clamped
  });

  it("rejects a reply whose strategy differs from the one the game decided", () => {
    const v = validateDialogue({ ...base, behavior: "denial" }, ctx);
    expect(v.ok).toBe(false);
  });

  it("rejects replies in the wrong language", () => {
    const v = validateDialogue({ ...base, dialogue: "Fine, we went in through the tomb of Nebamun." }, ctx);
    expect(v.ok).toBe(false);
  });

  it("rejects a reply that reveals a secret not yet earned", () => {
    const v = validateDialogue({ ...base, dialogue: "ودخلنا كمان على الملكة نوب خعس." }, ctx);
    expect(v.ok).toBe(false);
  });

  it("rejects invented numbers", () => {
    const v = validateDialogue({ ...base, dialogue: "كنا 12 راجل ودخلنا من نب آمون." }, ctx);
    expect(v.ok).toBe(false);
  });

  it("rejects naming officials as part of the crime", () => {
    const v = validateDialogue({ ...base, dialogue: "باورعا كان عارف كل حاجة." }, ctx);
    expect(v.ok).toBe(false);
  });

  it("drops claims that cite facts outside the allowed set", () => {
    const v = validateDialogue(
      { ...base, historical_claims: [{ text: "x", classification: "DOCUMENTED", fact_ids: ["k_bribe"] }] },
      ctx,
    );
    expect(v.ok).toBe(true);
    if (v.ok) {
      expect(v.value.claims).toHaveLength(0);
      expect(v.value.droppedClaims).toBe(1);
    }
  });

  it("orders classifications from strongest to weakest", () => {
    expect(weakest(["DOCUMENTED", "INFERRED"])).toBe("INFERRED");
    expect(weakest(["DOCUMENTED", "UNKNOWN", "DISPUTED"])).toBe("UNKNOWN");
  });
});
