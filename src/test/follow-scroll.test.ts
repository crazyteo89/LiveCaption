import { describe, expect, it } from "vitest";
import { nextFollow } from "@/lib/follow-scroll";

describe("nextFollow", () => {
  it("stops following when the user scrolls up", () => {
    expect(nextFollow(true, 500, 900, 1500, 600)).toBe(false);
  });
  it("keeps following during the smooth scroll down", () => {
    expect(nextFollow(true, 700, 500, 1500, 600)).toBe(true);
  });
  it("does not resume while still away from the bottom", () => {
    expect(nextFollow(false, 600, 500, 1500, 600)).toBe(false);
  });
  it("resumes when the user is back at the bottom", () => {
    expect(nextFollow(false, 880, 700, 1500, 600)).toBe(true);
  });
});
