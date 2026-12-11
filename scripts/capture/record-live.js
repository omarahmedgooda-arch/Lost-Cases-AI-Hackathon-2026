// Runs a short, real interrogation against a deployed copy of the game (live Gemini) and records every API
// response, so the trailer can replay exactly what the AI said. Paste into the browser console on the
// deployed site (any page), or run it through a browser automation tool. Result: window.__live (JSON).
(async () => {
  const calls = [];
  const post = async (path, body) => {
    const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const res = await r.text();
    calls.push({ path, status: r.status, res });
    let data = {};
    try {
      data = JSON.parse(res);
    } catch {}
    if (!r.ok) throw new Error(`${path}: ${r.status} ${res.slice(0, 200)}`);
    return data;
  };
  const wav64 = async (url) => {
    const buf = new Uint8Array(await (await fetch(url, { cache: "no-store" })).arrayBuffer());
    let s = "";
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const health = await (await fetch("/api/health")).json();
  if (health.ai !== "live") throw new Error("The deployed game is not in live AI mode: " + JSON.stringify(health));
  let s = await post("/api/session", { lang: "ar" });
  let sid = s.sessionId;
  for (const id of ["ev_inspection", "ev_breach", "ev_toolmarks"]) {
    const r = await post("/api/evidence/collect", { sessionId: sid, evidenceId: id, lang: "ar" });
    sid = r.sessionId || sid;
  }
  await post("/api/evidence", { sessionId: sid, lang: "ar" }); // the notebook's list, for the replay
  const start = await post("/api/interrogation/start", { sessionId: sid, lang: "ar" });
  sid = start.sessionId || sid;
  const pause = () => new Promise((r) => setTimeout(r, 2000)); // the server refuses turns closer than 0.5 s
  await pause();
  const t1 = await post("/api/interrogation/turn", { sessionId: sid, audioBase64: await wav64("/media/trailer/saleem_q1.wav"), audioMime: "audio/wav", lang: "ar" });
  sid = t1.sessionId || sid;
  await pause();
  const t2 = await post("/api/interrogation/turn", {
    sessionId: sid,
    audioBase64: await wav64("/media/trailer/saleem_q2.wav"),
    audioMime: "audio/wav",
    presentEvidenceId: "ev_breach",
    lang: "ar",
  });
  window.__live = { recordedAt: new Date().toISOString(), origin: location.origin, health, calls };
  return {
    opening: start.opening,
    q1: { heard: t1.heard, npc: t1.npc?.dialogue, behavior: t1.npc?.behavior, emotion: t1.npc?.emotion, mode: t1.mode },
    q2: { heard: t2.heard, npc: t2.npc?.dialogue, behavior: t2.npc?.behavior, emotion: t2.npc?.emotion, mode: t2.mode, revealed: t2.newlyRevealed?.title },
  };
})();
