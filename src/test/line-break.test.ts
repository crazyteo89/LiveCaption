import { describe, expect, it } from "vitest";
import { appendText, startsNewLine } from "@/lib/line-break";

describe("a capo solo dopo il silenzio", () => {
  it("continua la riga se si parla senza pause", () => {
    expect(startsNewLine(false, 0)).toBe(false);
    expect(appendText([{ text: "ciao come", at: 0 }], "stai", 5, false)).toEqual([{ text: "ciao come stai", at: 0 }]);
  });
  it("va a capo dopo una pausa di 700 ms", () => {
    expect(startsNewLine(false, 699)).toBe(false);
    expect(startsNewLine(false, 700)).toBe(true);
  });
  it("va a capo dopo un pezzo tutto silenzioso", () => {
    expect(startsNewLine(true, 0)).toBe(true);
    expect(appendText([{ text: "a", at: 0 }], "b", 10, true)).toHaveLength(2);
  });
});

import { splitAtPauses } from "@/lib/line-break";
describe("a capo dentro un pezzo", () => {
  const parts = [{ text: "prima frase", start: 0, end: 3 }, { text: "seconda", start: 3, end: 6 }];
  it("resta unito senza pause", () => expect(splitAtPauses(parts, [])).toEqual(["prima frase seconda"]));
  it("spezza su un vuoto di 700 ms tra le frasi", () =>
    expect(splitAtPauses([parts[0]!, { text: "seconda", start: 3.7, end: 6 }], [])).toEqual(["prima frase", "seconda"]));
  it("spezza dove il microfono ha sentito silenzio", () => expect(splitAtPauses(parts, [[2.8, 3.6]])).toEqual(["prima frase", "seconda"]));
});
