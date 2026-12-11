import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { synthesizeSpeech } from "../ai/GeminiClient.js";
import { liveAIEnabled } from "../config.js";

/**
 * Character voices with Gemini TTS. Each line is generated once and cached on disk,
 * so scripted lines cost nothing after the first playthrough.
 */

const VOICES: Record<string, { voice: string; style: string }> = {
  thoth: { voice: "Charon", style: "Read in clear Modern Standard Arabic as an ancient, wise and calm guide. Deep, slow, warm, never theatrical:" },
  saleem: { voice: "Puck", style: "Read in natural Cairo Egyptian Arabic as a curious, slightly anxious 21-year-old student. Conversational, not acted:" },
  amenpanefer: { voice: "Fenrir", style: "Read in Egyptian Arabic as a mature, restrained stonemason under suspicion. Slightly rough, cautious, short hesitations, no villain voice:" },
};

const CACHE_DIR = path.resolve("cache", "tts");

export async function speak(speaker: string, text: string, emotion?: string): Promise<{ pcmBase64: string; sampleRate: number } | null> {
  const v = VOICES[speaker];
  if (!v || !text.trim()) return null;
  const style = emotion ? `${v.style.replace(/:$/, "")}. Current emotion: ${emotion}:` : v.style;
  const key = crypto.createHash("sha1").update(`${v.voice}|${style}|${text}`).digest("hex").slice(0, 24);
  const file = path.join(CACHE_DIR, `${key}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  if (!liveAIEnabled()) return null;
  const out = await synthesizeSpeech({ text: text.slice(0, 600), voice: v.voice, style });
  const data = { pcmBase64: out.pcmBase64, sampleRate: out.sampleRate };
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data));
  return data;
}
