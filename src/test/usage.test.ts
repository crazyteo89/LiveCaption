import { describe, expect, it } from "vitest";
import { usageRatio } from "@/lib/usage";

describe("usageRatio", () => {
  it("counts audio seconds in the last hour", () => {
    expect(usageRatio([{ t: 0, sec: 3600 }], 1000)).toBe(0.5);
  });
  it("ignores audio older than a day", () => {
    expect(usageRatio([{ t: 0, sec: 7200 }], 90_000_000)).toBe(0);
  });
  it("uses the request quota when it is closer to the limit", () => {
    expect(usageRatio([], 0, { limit: 2000, remaining: 200 })).toBeCloseTo(0.9);
  });
});
