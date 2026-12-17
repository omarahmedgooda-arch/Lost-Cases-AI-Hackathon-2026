import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Exercises the LIVE AI path end to end against a local mock of the Gemini REST API:
 * prompts go out, structured JSON comes back, the validator checks it, retries, and falls back.
 */

let mode: "good" | "wrong-once" | "always-bad" | "error" = "good";
let calls: { model: string; system: string }[] = [];
let wrongServed = false;

const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const model = decodeURIComponent((req.url ?? "").split("/models/")[1]?.split(":")[0] ?? "");
    const json = JSON.parse(body || "{}");
    const system: string = json.systemInstruction?.parts?.[0]?.text ?? "";
    calls.push({ model, system });
    const reply = (obj: unknown, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(status === 200 ? { candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] } : { error: obj }));
    };
    if (model === "missing-model") return reply({ message: "models/missing-model is not found" }, 404);
    if (mode === "error") return reply({ message: "boom" }, 500);

    if (system.startsWith("You classify")) {
      const parts = json.contents?.[0]?.parts ?? [];
      const hasAudio = parts.some((p: any) => p.inlineData);
      const said = (parts.find((p: any) => p.text)?.text ?? "").match(/"(.*)"/)?.[1] ?? "";
      return reply({ transcript: hasAudio ? "إزاي دخلتوا المقبرة؟" : said, language: "ar", intent: "question", topics: [], tone: "calm", out_of_scope: false });
    }
    const behavior = system.match(/FOR THIS REPLY: ([A-Z_]+)\./)?.[1]?.toLowerCase() ?? "denial";
    const factIds = [...system.matchAll(/^\[(k_[a-z0-9_]+)\]/gm)].map((m) => m[1]);
    if (mode === "always-bad" || (mode === "wrong-once" && !wrongServed)) {
      wrongServed = true;
      return reply({ dialogue: "I confess everything!", emotion: "broken", behavior: "full_admission", historical_claims: [], confidence: "high" });
    }
    const lines: Record<string, string> = {
      partial_confession: "ماشي... دخلنا من مقبرة نب آمون اللي جنب الهرم، وحفرنا على ضوء المشاعل.",
      denial: "يا حضرة الكاتب، أنا حجّار في بيت آمون ومليش دعوة بالمقابر دي.",
      deflection: "اسأل اللي بيحرسوا الجبانة بالليل.",
      partial_cooperation: "أنا حجّار في معبد آمون رع، والحجر شغلتي من صغري.",
      contradiction: "ده يثبت إن حد حفر، مش إن أنا اللي حفرت.",
      plea: "أرجوك يا حضرة الكاتب، عندي عيال.",
      uncertain: "معرفش، دي حاجة فوق علمي.",
      full_admission: "خلاص، هقول كل حاجة.",
    };
    return reply({
      dialogue: lines[behavior] ?? lines.denial,
      emotion: "guarded",
      behavior,
      state_changes: { fear: 4, trust: -1 },
      historical_claims: factIds.length ? [{ text: "claim", classification: "DOCUMENTED", fact_ids: factIds.slice(0, 2) }] : [],
      confidence: "medium",
    });
  });
});

let svc: typeof import("../server/npc/InterrogationService");
let sessions: typeof import("../server/sessions");

beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as AddressInfo).port;
  process.env.GEMINI_API_KEY = "test-key";
  process.env.GEMINI_BASE_URL = `http://127.0.0.1:${port}/v1beta`;
  process.env.GEMINI_FAST_MODEL = "missing-model"; // tried first: forces the fallback to the next model name
  process.env.AI_MODE = "auto";
  sessions = await import("../server/sessions");
  svc = await import("../server/npc/InterrogationService");
});
afterAll(() => server.close());

const ALL = ["ev_inspection", "ev_breach", "ev_toolmarks", "ev_coffins", "ev_queen"];
function fresh() {
  const s = sessions.createSession("ar", { collected: ALL });
  svc.startInterrogation(s, "ar");
  return s;
}
async function turn(s: ReturnType<typeof fresh>, req: { text?: string; presentEvidenceId?: string; audioBase64?: string }) {
  s.lastTurnAt = 0;
  return svc.interrogationTurn(s, { ...req, lang: "ar", audioMime: req.audioBase64 ? "audio/wav" : undefined });
}

describe("live AI path (mock Gemini)", () => {
  it("generates a validated live reply with cited facts, after falling back from a missing model", async () => {
    mode = "good";
    calls = [];
    const s = fresh();
    const r = await turn(s, { text: "انت مين وبتشتغل إيه؟" });
    expect(r.mode).toBe("live");
    expect(r.notice).toBeUndefined();
    expect(r.npc.behavior).toBe("partial_cooperation");
    expect(calls.some((c) => c.model === "missing-model")).toBe(true);
    // The decision reached the prompt: the model was told the strategy and the allowed facts.
    const dialogueCall = calls.find((c) => c.system.includes("FOR THIS REPLY"))!;
    expect(dialogueCall.system).toContain("PARTIAL_COOPERATION");
    expect(dialogueCall.system).toContain("[k_amenpanefer]");
  });

  it("uses the recorded line, with its sources and voice, when he confesses", async () => {
    mode = "good";
    calls = [];
    const s = fresh();
    const r = await turn(s, { text: "والنفق ده؟", presentEvidenceId: "ev_breach" });
    expect(r.npc.behavior).toBe("partial_confession");
    expect(r.mode).toBe("recorded");
    expect(r.npc.voice).toBe("npc_s_entry");
    expect(r.claims.map((c) => c.id)).toContain("k_entry_route");
    // The live AI still classified the question; it did not write the admission.
    expect(calls.some((c) => c.system.startsWith("You classify"))).toBe(true);
    expect(calls.some((c) => c.system.includes("FOR THIS REPLY"))).toBe(false);
  });

  it("retries once when the model ignores the decided strategy", async () => {
    mode = "wrong-once";
    wrongServed = false;
    const s = fresh();
    const r = await turn(s, { text: "انت مين؟" });
    expect(r.mode).toBe("live");
    expect(r.npc.behavior).not.toBe("full_admission");
  });

  it("falls back offline, labelled, when the model keeps breaking the rules", async () => {
    mode = "always-bad";
    const s = fresh();
    const r = await turn(s, { text: "انت مين؟" });
    expect(r.mode).toBe("offline");
    expect(r.notice).toMatch(/fallback/i);
    expect(r.npc.dialogue.length).toBeGreaterThan(0);
  });

  it("survives a server error without crashing the turn", async () => {
    mode = "error";
    const s = fresh();
    const r = await turn(s, { text: "إزاي دخلتوا؟" });
    expect(r.mode).toBe("offline");
    expect(r.npc.dialogue.length).toBeGreaterThan(0);
  });

  it("transcribes a spoken question", async () => {
    mode = "good";
    const s = fresh();
    const r = await turn(s, { audioBase64: Buffer.from("RIFF....WAVE").toString("base64") });
    expect(r.heard).toBe("إزاي دخلتوا المقبرة؟");
  });
});
