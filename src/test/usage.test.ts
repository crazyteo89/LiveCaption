import { describe, expect, it } from "vitest";
import { parseReset, usageRatio } from "@/lib/usage";

describe("usageRatio", () => {
  it("counts audio seconds in the last hour", () => {
    expect(usageRatio([{ t: 0, sec: 3600 }], 1000)).toBe(0.5);
  });
  it("ignores audio older than a day", () => {
    expect(usageRatio([{ t: 0, sec: 7200 }], 90_000_000)).toBe(0);
  });
  it("uses the request quota when it is closer to the limit", () => {
    expect(usageRatio([], 0, { limit: 2000, remaining: 200, resetAt: 1000 })).toBeCloseTo(0.9);
  });
  it("ignores the request quota once it has reset", () => {
    expect(usageRatio([], 2000, { limit: 2000, remaining: 200, resetAt: 1000 })).toBe(0);
  });
  it("parses Groq reset times", () => {
    expect(parseReset("2m59.56s")).toBe(179_560);
    expect(parseReset("1h2m3s")).toBe(3_723_000);
    expect(parseReset("500ms")).toBe(500);
    expect(parseReset(null)).toBe(0);
  });
});
