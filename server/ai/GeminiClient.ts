import { config } from "../config.js";

/**
 * Minimal Gemini REST client (generateContent). Server-side only: the API key never reaches the browser.
 * Model names change over time, so each call takes a list and falls back to the next name on "model not found".
 */

export class GeminiError extends Error {
  constructor(message: string, readonly status?: number, readonly retriable = false) {
    super(message);
  }
}

export type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
export interface Content {
  role: "user" | "model";
  parts: Part[];
}

const workingModel = new Map<string, string>();

async function post(model: string, body: unknown, timeoutMs: number): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${config.baseUrl}/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": config.apiKey },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const detail = (await res.text().catch(() => "")).slice(0, 300);
      throw new GeminiError(`Gemini ${model} HTTP ${res.status}: ${detail}`, res.status, res.status === 429 || res.status >= 500);
    }
    return await res.json();
  } catch (e) {
    if (e instanceof GeminiError) throw e;
    if ((e as Error).name === "AbortError") throw new GeminiError(`Gemini ${model} timed out after ${timeoutMs} ms`, undefined, true);
    throw new GeminiError(`Gemini ${model} request failed: ${(e as Error).message}`, undefined, true);
  } finally {
    clearTimeout(timer);
  }
}

/** Tries each model name in turn. Moves on only when the model itself is unavailable (404/400 "not found"). */
async function withModels(models: string[], body: unknown, timeoutMs: number): Promise<{ json: any; model: string }> {
  const key = models.join("|");
  const ordered = workingModel.has(key) ? [workingModel.get(key)!, ...models.filter((m) => m !== workingModel.get(key))] : models;
  let last: unknown;
  for (const model of ordered) {
    try {
      const json = await post(model, body, timeoutMs);
      workingModel.set(key, model);
      return { json, model };
    } catch (e) {
      last = e;
      const err = e as GeminiError;
      const modelMissing = err.status === 404 || (err.status === 400 && /not found|not supported|invalid model|unknown model/i.test(err.message));
      if (!modelMissing) throw e;
    }
  }
  throw last instanceof Error ? last : new GeminiError("No Gemini model available");
}

function textOf(json: any): string {
  const parts = json?.candidates?.[0]?.content?.parts ?? [];
  return parts.map((p: any) => p.text ?? "").join("");
}

export async function generateJSON(args: {
  models: string[];
  system: string;
  contents: Content[];
  schema: Record<string, unknown>;
  temperature?: number;
  timeoutMs?: number;
}): Promise<{ data: unknown; model: string }> {
  const body = {
    systemInstruction: { parts: [{ text: args.system }] },
    contents: args.contents,
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: args.schema,
      temperature: args.temperature ?? 0.8,
    },
  };
  const { json, model } = await withModels(args.models, body, args.timeoutMs ?? config.requestTimeoutMs);
  const raw = textOf(json).trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  if (!raw) throw new GeminiError(`Gemini ${model} returned an empty response`, undefined, true);
  try {
    return { data: JSON.parse(raw), model };
  } catch {
    throw new GeminiError(`Gemini ${model} returned invalid JSON`, undefined, true);
  }
}

export async function synthesizeSpeech(args: { text: string; voice: string; style: string }): Promise<{ pcmBase64: string; sampleRate: number; model: string }> {
  const body = {
    contents: [{ role: "user", parts: [{ text: `${args.style}\n${args.text}` }] }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: args.voice } } },
    },
  };
  const { json, model } = await withModels(config.ttsModels, body, 30000);
  const part = json?.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData);
  if (!part) throw new GeminiError("No audio in TTS response");
  const rate = Number((String(part.inlineData.mimeType).match(/rate=(\d+)/) ?? [])[1] ?? 24000);
  return { pcmBase64: part.inlineData.data, sampleRate: rate, model };
}
