import { describe, expect, it } from "vitest";
import { appendText } from "@/lib/line-break";

describe("appendText", () => {
  it("continua la riga o ne apre una nuova", () => {
    expect(appendText([{ text: "ciao come", at: 0 }], "stai", 5, false)).toEqual([{ text: "ciao come stai", at: 0 }]);
    expect(appendText([{ text: "a", at: 0 }], "b", 10, true)).toHaveLength(2);
  });
});

import { appendPieces, piecesFromParts } from "@/lib/line-break";
describe("a capo a fine frase", () => {
  const p = (text: string, gapMs = 0) => ({ text, gapMs, at: 0 });
  it("va a capo a fine frase se segue una pausa", () =>
    expect(appendPieces([], [p("Ciao a tutti."), p("Oggi parliamo", 800)]).map((l) => l.text)).toEqual(["Ciao a tutti.", "Oggi parliamo"]));
  it("resta sulla riga a fine frase senza pausa", () =>
    expect(appendPieces([], [p("Ciao a tutti."), p("Oggi parliamo", 200)])).toHaveLength(1));
  it("non va a capo a metà frase con una pausa breve", () =>
    expect(appendPieces([], [p("Ciao a"), p("tutti", 900)])).toHaveLength(1));
  it("va sempre a capo dopo una pausa lunga", () =>
    expect(appendPieces([], [p("Ciao a"), p("tutti", 1600)])).toHaveLength(2));
  it("chiude una riga lunga al primo punto", () => {
    const long = `${"parola ".repeat(35).trim()}.`;
    expect(appendPieces([], [p(`${long} Poi continua`)]).map((l) => l.text)).toEqual([long, "Poi continua"]);
  });
  it("usa le pause del microfono tra due frasi", () => {
    const parts = [{ text: "Prima.", start: 0, end: 2 }, { text: "Seconda", start: 2.1, end: 4 }];
    expect(piecesFromParts(parts, [[1.9, 2.9]], 0, 10).map((x) => Math.round(x.gapMs))).toEqual([0, 1000]);
  });
});
