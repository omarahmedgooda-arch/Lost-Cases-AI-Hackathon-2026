// A small local stand-in for the Gemini REST API, for testing the LIVE AI path without a key or network.
// It answers in the same JSON shapes the game asks for and follows the strategy the game engine decided.
// Usage: node scripts/mock-gemini.mjs [port]   (default 8799)
import http from "node:http";

export function startMockGemini(port = 8799) {
  const calls = [];
  /** Set failDialogue to N to make the next N dialogue requests fail with a server error. */
  const state = { failDialogue: 0 };
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const model = decodeURIComponent((req.url ?? "").split("/models/")[1]?.split(":")[0] ?? "");
      let json = {};
      try {
        json = JSON.parse(body || "{}");
      } catch {
        /* ignore */
      }
      const system = json.systemInstruction?.parts?.[0]?.text ?? "";
      calls.push({ model, kind: system.slice(0, 20) });
      const reply = (obj) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }));
      };
      if (/tts/i.test(model)) {
        res.writeHead(400, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: { message: "mock: no speech" } }));
      }
      if (system.startsWith("You classify")) {
        const parts = json.contents?.[0]?.parts ?? [];
        const said = (parts.find((p) => p.text)?.text ?? "").match(/"(.*)"/)?.[1] ?? "";
        return reply({ transcript: said, language: "ar", intent: "question", topics: [], tone: "calm", out_of_scope: false });
      }
      if (system.startsWith("You are Thoth")) {
        const ids = [...system.matchAll(/^\[(k_[a-z0-9_]+)\] \((\w+)\)/gm)];
        if (!ids.length) return reply({ answer: "السجلات لا تجيب عن هذا السؤال.", classification: "UNKNOWN", fact_ids: [] });
        return reply({ answer: "تقول السجلات إن اللجنة فتشت المقابر ووجدت هرم الملك مقتحمًا.", classification: ids[0][2], fact_ids: [ids[0][1]] });
      }
      if (state.failDialogue > 0) {
        state.failDialogue--;
        res.writeHead(500, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: { message: "mock: simulated outage" } }));
      }
      const behavior = system.match(/FOR THIS REPLY: ([A-Z_]+)\./)?.[1]?.toLowerCase() ?? "denial";
      const factIds = [...system.matchAll(/^\[(k_[a-z0-9_]+)\]/gm)].map((m) => m[1]);
      const lines = {
        partial_confession: "خلاص... هقولك. دخلنا من مقبرة نب آمون اللي جنب الهرم، وحفرنا في الضلمة على نور المشاعل.",
        full_admission: "كفاية... أيوه، إحنا اللي فتحنا الهرم، ولقينا الملك والملكة، والنار كلت التوابيت.",
        denial: "يا حضرة الكاتب، أنا راجل بشتغل في الحجر، ومليش دعوة بالكلام ده.",
        deflection: "الجبانة كبيرة يا حضرة الكاتب، وناس كتير بتعدي عليها بالليل.",
        partial_cooperation: "شغلتي الحجر من وأنا صغير، والأيام دي صعبة على الكل.",
        contradiction: "اللي في إيدك ده بيقول إن حد حفر... مش بيقول مين.",
        plea: "أبوس إيدك يا حضرة الكاتب، عندي عيال صغيرين.",
        uncertain: "معرفش الحاجات دي، أنا حجّار مش كاتب.",
      };
      return reply({
        dialogue: lines[behavior] ?? lines.denial,
        emotion: "guarded",
        behavior,
        state_changes: { fear: 3, trust: 1 },
        historical_claims: factIds.length ? [{ text: "x", classification: "DOCUMENTED", fact_ids: factIds.slice(0, 2) }] : [],
        confidence: "medium",
      });
    });
  });
  return new Promise((resolve) => server.listen(port, () => resolve({ server, calls, state, url: `http://localhost:${port}` })));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.argv[2] || 8799);
  await startMockGemini(port);
  console.log(`mock Gemini on http://localhost:${port}`);
}
