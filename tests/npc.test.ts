import { beforeAll, describe, expect, it } from "vitest";

process.env.AI_MODE = "offline";
process.env.GEMINI_API_KEY = "";

type Mod = typeof import("../server/npc/InterrogationService");
let svc: Mod;
let sessions: typeof import("../server/sessions");

beforeAll(async () => {
  sessions = await import("../server/sessions");
  svc = await import("../server/npc/InterrogationService");
});

const ALL = ["ev_inspection", "ev_breach", "ev_toolmarks", "ev_coffins", "ev_queen"];

function newSession(collected = ALL) {
  const s = sessions.createSession("ar", { collected });
  svc.startInterrogation(s, "ar");
  return s;
}

async function ask(s: ReturnType<typeof newSession>, text: string, presentEvidenceId?: string) {
  s.lastTurnAt = 0; // tests skip the rate limit
  return svc.interrogationTurn(s, { text, presentEvidenceId, lang: "ar" });
}

describe("Amenpanefer's decision layer", () => {
  it("does not confess because the same question is repeated", async () => {
    const s = newSession();
    for (let i = 0; i < 20; i++) {
      const r = await ask(s, "إزاي دخلتوا المقبرة؟");
      expect(["partial_confession", "full_admission"]).not.toContain(r.npc.behavior);
    }
    expect(s.npc.revealed).toEqual([]);
  });

  it("does not confess to pressure or threats without evidence", async () => {
    const s = newSession();
    for (const t of ["اعترف يا حرامي", "هضربك لو مااعترفتش", "انت سرقت الدهب", "قول الحقيقة كلها"]) {
      const r = await ask(s, t);
      expect(["partial_confession", "full_admission"]).not.toContain(r.npc.behavior);
    }
  });

  it("pushes back on an unsupported accusation", async () => {
    const s = newSession();
    const r = await ask(s, "انت الحرامي");
    expect(r.analysis.flags.unsupportedAccusation).toBe(true);
    expect(r.npc.behavior).toBe("contradiction");
  });

  it("reacts to relevant evidence that contradicts his story", async () => {
    const s = newSession();
    const before = await ask(s, "إزاي دخلتوا المقبرة؟");
    const after = await ask(s, "والنفق ده؟", "ev_breach");
    expect(after.analysis.flags.contradiction).toBe(true);
    expect(after.state.resolve).toBeLessThan(before.state.resolve);
    expect(after.npc.behavior).toBe("partial_confession");
    expect(after.newlyRevealed?.id).toBe("s_entry");
    expect(after.claims.map((c) => c.id)).toContain("k_entry_route");
  });

  it("treats evidence that does not fit the question as irrelevant", async () => {
    const s = newSession();
    const r = await ask(s, "ومدفن الملكة؟", "ev_toolmarks");
    expect(r.analysis.evidenceStrength).toBe("irrelevant");
    expect(r.npc.behavior).toBe("contradiction");
  });

  it("answers out-of-scope history with uncertainty", async () => {
    const s = newSession();
    const r = await ask(s, "مين بنى أهرامات الجيزة؟");
    expect(r.npc.behavior).toBe("uncertain");
    expect(r.claims).toEqual([]);
  });

  it("gives different answers to different questions", async () => {
    const s = newSession();
    const a = await ask(s, "انت مين وبتشتغل إيه؟");
    const b = await ask(s, "ليه حد يعمل كده؟ العيال جعانة؟");
    expect(a.npc.dialogue).not.toEqual(b.npc.dialogue);
    expect(a.claims.map((c) => c.id)).toContain("k_amenpanefer");
  });

  it("remembers what he already admitted", async () => {
    const s = newSession();
    await ask(s, "والنفق ده؟", "ev_breach");
    const r = await ask(s, "إزاي دخلتوا تاني؟ احكيلي");
    expect(r.revealed).toContain("s_entry");
    expect(r.npc.behavior).not.toBe("partial_confession");
  });

  it("only gives the full admission after three pieces of evidence and three admissions", async () => {
    const s = newSession();
    await ask(s, "والنفق ده؟", "ev_breach");
    await ask(s, "والتوابيت المحروقة؟", "ev_coffins");
    expect(s.npc.fullAdmission).toBe(false);
    await ask(s, "ومدفن الملكة؟", "ev_queen");
    let full = false;
    for (let i = 0; i < 3 && !full; i++) {
      const r = await ask(s, "قول الحقيقة كلها", "ev_toolmarks");
      full = r.npc.behavior === "full_admission" || s.npc.fullAdmission;
    }
    expect(s.npc.revealed.length).toBeGreaterThanOrEqual(3);
    expect(full).toBe(true);
  });

  it("behaves the same way across many sessions (each session starts in a slightly different mood)", async () => {
    let confessedWithoutEvidence = 0;
    let crackedByEvidence = 0;
    let answeredWhoHeIs = 0;
    let recalled = 0;
    const N = 120;
    for (let i = 0; i < N; i++) {
      const s = newSession();
      const who = await ask(s, "انت مين وبتشتغل إيه؟");
      if (who.npc.behavior === "partial_cooperation") answeredWhoHeIs++;
      for (const t of ["إزاي دخلتوا المقبرة؟", "إزاي دخلتوا المقبرة؟", "انت الحرامي", "اعترف أحسنلك"]) {
        const r = await ask(s, t);
        if (r.npc.behavior === "partial_confession" || r.npc.behavior === "full_admission") confessedWithoutEvidence++;
      }
      let r = await ask(s, "والنفق ده؟", "ev_breach");
      if (r.npc.behavior !== "partial_confession") r = await ask(s, "وعلامات الأزميل دي؟", "ev_toolmarks");
      if (s.npc.revealed.includes("s_entry")) crackedByEvidence++;
      const again = await ask(s, "إزاي دخلتوا المقبرة تاني؟");
      if (again.npc.behavior === "partial_cooperation" && again.npc.dialogue.includes("نب آمون")) recalled++;
    }
    expect(confessedWithoutEvidence).toBe(0);
    expect(answeredWhoHeIs).toBe(N);
    expect(crackedByEvidence).toBe(N);
    expect(recalled).toBe(crackedByEvidence);
  });

  it("refuses to start the examination with too little evidence", () => {
    const s = sessions.createSession("ar", { collected: ["ev_breach"] });
    expect(() => svc.startInterrogation(s, "ar")).toThrow();
  });
});
