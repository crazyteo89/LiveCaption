import { describe, expect, it } from "vitest";
import { assignVoice, sliceAudio, transcriptText, type Voices } from "@/lib/speakers";
import { appendPieces } from "@/lib/line-break";

const v = (...x: number[]) => Float32Array.from(x);
const run = (embs: Float32Array[]) => {
  let voices: Voices = { centroids: [], counts: [] };
  return embs.map((e) => { const r = assignVoice(voices, e); voices = r.voices; return r.id; });
};

describe("raggruppamento delle voci", () => {
  it("riconosce la stessa voce e ne apre una nuova se diversa", () =>
    expect(run([v(1, 0, 0), v(0.9, 0.1, 0), v(0, 1, 0), v(0.95, 0, 0.1), v(0.1, 0.9, 0)])).toEqual([0, 0, 1, 0, 1]));
  it("oltre il massimo assegna alla voce più vicina", () =>
    expect(run([v(1, 0, 0, 0, 0), v(0, 1, 0, 0, 0), v(0, 0, 1, 0, 0), v(0, 0, 0, 1, 0), v(0, 0, 0, 0.2, 1)])).toEqual([0, 1, 2, 3, 3]));
  it("ritaglia i secondi richiesti", () =>
    expect(Array.from(sliceAudio(v(0, 1, 2, 3, 4, 5), 2, 1, 2))).toEqual([2, 3]));
});

describe("a capo quando cambia chi parla", () => {
  const p = (text: string, speaker?: number) => ({ text, gapMs: 0, at: 0, ...(speaker === undefined ? {} : { speaker }) });
  it("va a capo al cambio di voce", () =>
    expect(appendPieces([], [p("ciao", 0), p("come stai", 1)]).map((l) => [l.text, l.speaker])).toEqual([["ciao", 0], ["come stai", 1]]));
  it("un pezzo corto senza voce resta sulla riga", () =>
    expect(appendPieces([], [p("ciao", 0), p("sì")])).toEqual([{ text: "ciao sì", at: 0, speaker: 0 }]));
});

describe("testo esportato", () => {
  const segs = [{ text: "a", speaker: 0 }, { text: "b", speaker: 0 }, { text: "c", speaker: 1 }, { text: "d" }, { text: "e", speaker: 0 }];
  it("etichetta a ogni cambio di voce", () =>
    expect(transcriptText(segs, 2)).toBe("- Voce 1: a\n- b\n- Voce 2: c\n- d\n- Voce 1: e"));
  it("senza etichette con una sola voce", () =>
    expect(transcriptText(segs, 1)).toBe("- a\n- b\n- c\n- d\n- e"));
});
