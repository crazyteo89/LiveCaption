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
  it("senza punteggiatura va a capo sulla pausa se la riga è piena", () => {
    const line = "parola ".repeat(10).trim();
    expect(appendPieces([], [p(line), p("poi continua", 800)])).toHaveLength(2);
  });
  it("senza punteggiatura e senza pause spezza le righe troppo lunghe", () => {
    const lines = appendPieces([], Array.from({ length: 12 }, () => p("parola ".repeat(5).trim())));
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((l) => l.text.length <= 330 + 40)).toBe(true);
  });
  it("usa le pause del microfono tra due frasi", () => {
    const parts = [{ text: "Prima.", start: 0, end: 2 }, { text: "Seconda", start: 2.1, end: 4 }];
    expect(piecesFromParts(parts, [[1.9, 2.9]], 0, 10).map((x) => Math.round(x.gapMs))).toEqual([0, 1000]);
  });
});

import { dropOverlap } from "@/lib/line-break";
describe("blocchi sovrapposti", () => {
  const p = (text: string) => ({ text, gapMs: 0, at: 0 });
  it("toglie le parole ripetute al confine", () =>
    expect(dropOverlap("oggi parliamo della trascrizione", [p("della trascrizione automatica.")])[0]!.text).toBe("automatica."));
  it("ignora punteggiatura e maiuscole", () =>
    expect(dropOverlap("e poi siamo andati.", [p("Andati al mare")])[0]!.text).toBe("al mare"));
  it("non toglie una sola parola corta in comune", () =>
    expect(dropOverlap("io e", [p("e tu")])[0]!.text).toBe("e tu"));
  it("lascia il testo se non c'è sovrapposizione", () =>
    expect(dropOverlap("ciao a tutti", [p("oggi parliamo")])[0]!.text).toBe("oggi parliamo"));
  it("scarta un pezzo tutto ripetuto", () =>
    expect(dropOverlap("ciao a tutti", [p("a tutti"), p("oggi")]).map((x) => x.text)).toEqual(["oggi"]));
});

import { pauseDetector } from "@/lib/line-break";
describe("pause dal microfono", () => {
  const run = (levels: number[]) => {
    const d = pauseDetector();
    return levels.map((v, i) => d(v, i * 50).pause).filter(Boolean);
  };
  it("trova la pausa anche con rumore di fondo alto", () => {
    const voice = Array(20).fill(0.8), noise = Array(10).fill(0.45);
    expect(run([...noise, ...voice, ...noise, ...voice])).toEqual([[1500, 2000]]);
  });
  it("ignora i silenzi troppo brevi", () =>
    expect(run([...Array(10).fill(0.1), ...Array(10).fill(0.7), 0.1, 0.1, ...Array(10).fill(0.7)])).toEqual([]));
});
