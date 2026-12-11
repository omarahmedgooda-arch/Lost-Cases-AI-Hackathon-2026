import { describe, expect, it } from "vitest";
import { createSession, encodeSession, getSession } from "../server/sessions";

describe("Stateless session tokens", () => {
  it("round-trips the whole session", () => {
    const s = createSession("ar", { collected: ["ev_breach", "ev_inspection"] });
    s.npc.revealed.push("s_entry");
    s.npc.history.push({ turn: 1, player: "إزاي دخلتوا؟", npc: "...", behavior: "denial", emotion: "guarded", knowledgeIds: [], flags: { contradiction: false, unsupportedAccusation: false, supportedAccusation: false, repetition: false, irrelevantEvidence: false, outOfScope: false, evidenceAlreadyShown: false } });
    const back = getSession(encodeSession(s))!;
    expect(back).toBeTruthy();
    expect([...back.collected].sort()).toEqual(["ev_breach", "ev_inspection"]);
    expect(back.npc.revealed).toEqual(["s_entry"]);
    expect(back.npc.history[0].player).toBe("إزاي دخلتوا؟");
    expect(back.npc.state).toEqual(s.npc.state);
  });

  it("rejects a token that was edited", () => {
    const s = createSession("ar");
    const token = encodeSession(s);
    const [body, mac] = token.split(".");
    const flipped = body.slice(0, -2) + (body.at(-2) === "A" ? "B" : "A") + body.at(-1);
    expect(getSession(`${flipped}.${mac}`)).toBeUndefined();
    expect(getSession("not-a-token")).toBeUndefined();
    expect(getSession(undefined)).toBeUndefined();
  });

  it("keeps tokens small enough for every request", () => {
    const s = createSession("ar");
    for (let i = 0; i < 30; i++)
      s.npc.history.push({ turn: i, player: "سؤال طويل شوية عن النفق والدهب والملكة؟".repeat(2), npc: "رد طويل من أمنبانفر عن اللي حصل في المقبرة.".repeat(3), behavior: "deflection", emotion: "guarded", knowledgeIds: ["k_entry_route"], flags: { contradiction: false, unsupportedAccusation: false, supportedAccusation: false, repetition: false, irrelevantEvidence: false, outOfScope: false, evidenceAlreadyShown: false } });
    expect(encodeSession(s).length).toBeLessThan(8000);
  });
});
