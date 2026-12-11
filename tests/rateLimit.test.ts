import { describe, expect, it } from "vitest";
import { aiRateLimit } from "../server/rateLimit";

describe("AI rate limit", () => {
  it("lets a visitor through up to the limit, then answers 429", () => {
    const limit = aiRateLimit(3, 60_000);
    const req = { headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1" }, socket: {} } as any;
    let status = 0;
    const res = { setHeader() {}, status(s: number) { status = s; return { json() {} }; } } as any;
    let passed = 0;
    for (let i = 0; i < 5; i++) limit(req, res, () => passed++);
    expect(passed).toBe(3);
    expect(status).toBe(429);
    const other = { headers: { "x-forwarded-for": "198.51.100.2" }, socket: {} } as any;
    limit(other, res, () => passed++);
    expect(passed).toBe(4);
  });
});
