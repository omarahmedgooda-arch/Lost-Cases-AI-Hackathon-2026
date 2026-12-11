import type { NextFunction, Request, Response } from "express";

/**
 * A small in-memory limit on the routes that call the AI, so a public demo link can't burn through
 * the API quota. Per visitor (IP), per server instance. Tune with AI_RATE_MAX / AI_RATE_WINDOW_MS.
 */
export function aiRateLimit(max = Number(process.env.AI_RATE_MAX || 40), windowMs = Number(process.env.AI_RATE_WINDOW_MS || 10 * 60_000)) {
  const hits = new Map<string, { n: number; reset: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    if (hits.size > 5000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
    const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "?").split(",")[0].trim();
    const h = hits.get(ip);
    if (!h || h.reset <= now) {
      hits.set(ip, { n: 1, reset: now + windowMs });
      return next();
    }
    if (++h.n > max) {
      res.setHeader("Retry-After", String(Math.ceil((h.reset - now) / 1000)));
      return res.status(429).json({ error: "طلبات كتير في وقت قصير. استنى شوية وجرّب تاني. — Too many requests. Please wait a few minutes." });
    }
    next();
  };
}
