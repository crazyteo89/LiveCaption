import { describe, expect, it } from "vitest";
import { cleanSegments } from "@/lib/whisper-filter";

describe("cleanSegments", () => {
  it("drops 'Grazie' produced during silence", () => {
    expect(cleanSegments([{ text: " Grazie.", no_speech_prob: 0.1, avg_logprob: -0.3 }])).toBe("");
  });
  it("drops segments Whisper marks as no speech", () => {
    expect(cleanSegments([{ text: "Buongiorno a tutti", no_speech_prob: 0.8 }])).toBe("");
  });
  it("keeps real speech that contains grazie", () => {
    expect(cleanSegments([{ text: "Grazie Marco, passiamo al punto due", no_speech_prob: 0.05, avg_logprob: -0.2 }]))
      .toBe("Grazie Marco, passiamo al punto due");
  });
});
