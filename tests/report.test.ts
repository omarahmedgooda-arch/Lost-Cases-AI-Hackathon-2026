import { describe, expect, it } from "vitest";
import { createSession } from "../server/sessions";
import { boardFor, evaluate } from "../server/report/ReportService";
import { content } from "../server/content";

describe("Investigation board", () => {
  it("locks claims whose evidence or admission has not been found", () => {
    const s = createSession("en", { collected: ["ev_breach", "ev_toolmarks", "ev_coffins"] });
    const board = boardFor(s);
    expect(board.find((b) => b.id === "b_tunnel")?.unlocked).toBe(true);
    expect(board.find((b) => b.id === "b_queen")?.unlocked).toBe(false);
    expect(board.find((b) => b.id === "b_bribe")?.unlocked).toBe(false);
  });

  it("marks each placement against the record and explains it", () => {
    const s = createSession("en", { collected: content.episode.evidence.map((e) => e.id) });
    const placements: Record<string, string> = {};
    for (const b of content.board) placements[b.id] = b.correct;
    placements["b_paweraa"] = "DOCUMENTED";
    const r = evaluate(s, placements, "en");
    expect(r.total).toBe(content.board.length - 1); // b_bribe is still locked
    expect(r.items.find((i) => i.claimId === "b_paweraa")?.isCorrect).toBe(false);
    expect(r.correctCount).toBe(r.total - 1);
    expect(r.thoth.some((t) => t.en.includes("suspicion"))).toBe(true);
  });

  it("does not force a verdict on disputed or unknown questions", () => {
    const paweraa = content.board.find((b) => b.id === "b_paweraa")!;
    const fate = content.board.find((b) => b.id === "b_fate")!;
    expect(paweraa.correct).toBe("DISPUTED");
    expect(fate.correct).toBe("UNKNOWN");
  });
});
