import "dotenv/config";

/** Server configuration. Read once at startup from environment variables (.env). */
export const config = {
  port: Number(process.env.PORT || 8787),
  apiKey: (process.env.GEMINI_API_KEY || "").trim(),
  baseUrl: (process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, ""),
  /** Dialogue model first, then fallbacks if a model name is not available to this key. */
  dialogueModels: uniq([process.env.GEMINI_MODEL, "gemini-3.5-flash", "gemini-2.5-flash"]),
  analysisModels: uniq([process.env.GEMINI_ANALYSIS_MODEL, "gemini-3.5-flash-lite", "gemini-2.5-flash-lite", "gemini-3.5-flash"]),
  ttsModels: uniq([process.env.GEMINI_TTS_MODEL, "gemini-3.1-flash-tts-preview", "gemini-2.5-flash-preview-tts"]),
  aiMode: (process.env.AI_MODE || "auto") as "auto" | "offline",
  requestTimeoutMs: Number(process.env.AI_TIMEOUT_MS || 20000),
};

export function liveAIEnabled(): boolean {
  return config.aiMode !== "offline" && config.apiKey.length > 0;
}

function uniq(list: (string | undefined)[]): string[] {
  return [...new Set(list.filter((x): x is string => !!x && x.trim().length > 0).map((x) => x.trim()))];
}
