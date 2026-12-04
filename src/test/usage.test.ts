import { describe, expect, it } from "vitest";
import { usageDetail, usageRatio } from "@/lib/usage";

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

describe("usageDetail", () => {
  it("counts local requests in the last day", () => {
    const log = Array.from({ length: 500 }, (_, i) => ({ t: i, sec: 0 }));
    expect(usageDetail(log, 1000).requests).toBe(0.25);
  });
  it("ignores Groq headers older than 10 minutes", () => {
    const req = { limit: 2000, remaining: 0, at: 0 };
    expect(usageDetail([], 600_001, req).requests).toBe(0);
    expect(usageDetail([], 599_000, req).requests).toBe(1);
  });
  it("clears 24 hours after the last entry", () => {
    expect(usageDetail([{ t: 1000, sec: 10 }, { t: 5000, sec: 10 }], 6000).clearAt).toBe(5000 + 86400_000);
  });
  it("has no clear time with an empty log", () => {
    expect(usageDetail([], 0).clearAt).toBeNull();
  });
});
