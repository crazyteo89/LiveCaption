import { describe, expect, it } from "vitest";
import { assignVoice, forgetSpeaker, parseVoices, removeVoice, serializeVoices, sliceAudio, transcriptText, voiceIds, type Voices } from "@/lib/speakers";
import { appendPieces } from "@/lib/line-break";

const v = (...x: number[]) => Float32Array.from(x);
const run = (embs: Float32Array[]) => {
  let voices: Voices = { centroids: [], counts: [] };
  return embs.map((e) => { const r = assignVoice(voices, e); voices = r.voices; return r.id; });
};

describe("raggruppamento delle voci", () => {
  it("riconosce la stessa voce e ne apre una nuova se diversa", () =>
    expect(run([v(1, 0, 0), v(0.9, 0.1, 0), v(0, 1, 0), v(0.95, 0, 0.1), v(0.1, 0.9, 0)])).toEqual([0, 0, 1, 0, 1]));
  it("oltre il massimo una voce diversa resta sconosciuta", () =>
    expect(run([v(1, 0, 0, 0, 0), v(0, 1, 0, 0, 0), v(0, 0, 1, 0, 0), v(0, 0, 0, 1, 0), v(0, 0, 0, 0.2, 1)])).toEqual([0, 1, 2, 3, -1]));
  it("oltre il massimo una voce simile va ancora alla sua", () =>
    expect(run([v(1, 0, 0, 0, 0), v(0, 1, 0, 0, 0), v(0, 0, 1, 0, 0), v(0, 0, 0, 1, 0), v(0.1, 0.9, 0, 0, 0.1)])).toEqual([0, 1, 2, 3, 1]));
  it("una voce cancellata libera lo slot, le altre tengono il numero", () => {
    let voices: Voices = { centroids: [], counts: [] };
    for (const e of [v(1, 0, 0, 0, 0), v(0, 1, 0, 0, 0), v(0, 0, 1, 0, 0), v(0, 0, 0, 1, 0)]) voices = assignVoice(voices, e).voices;
    voices = removeVoice(voices, 1);
    expect(voiceIds(voices)).toEqual([0, 2, 3]);
    expect(assignVoice(voices, v(0, 1, 0, 0, 0)).id).toBe(1);
    expect(assignVoice(voices, v(0, 0, 0, 0, 1)).id).toBe(1);
    expect(assignVoice(voices, v(0, 0, 0.9, 0.1, 0)).id).toBe(2);
  });
  it("le frasi della voce cancellata diventano sconosciute", () =>
    expect(forgetSpeaker([{ text: "a", speaker: 0 }, { text: "b", speaker: 1 }, { text: "c" }], 1).map((l) => l.speaker)).toEqual([0, -1, undefined]));
  it("salva e rilegge voci, slot liberi e nomi", () => {
    const voices: Voices = { centroids: [v(1, 0), null, v(0, 1)], counts: [3, 0, 1] };
    const back = parseVoices(serializeVoices(voices, ["Anna", "", "Luca"]));
    expect(back.voices.centroids.map((c) => (c ? Array.from(c) : null))).toEqual([[1, 0], null, [0, 1]]);
    expect(back.voices.counts).toEqual([3, 0, 1]);
    expect(back.names).toEqual(["Anna", "", "Luca"]);
    expect(voiceIds(back.voices)).toEqual([0, 2]);
  });
  it("dati salvati assenti o rovinati = nessuna voce", () => {
    expect(parseVoices(null).voices.centroids).toEqual([]);
    expect(parseVoices("{rotto").names).toEqual([]);
  });
  it("ritaglia i secondi richiesti", () =>
    expect(Array.from(sliceAudio(v(0, 1, 2, 3, 4, 5), 2, 1, 2))).toEqual([2, 3]));
});

describe("a capo quando cambia chi parla", () => {
  const p = (text: string, speaker?: number) => ({ text, gapMs: 0, at: 0, ...(speaker === undefined ? {} : { speaker }) });
  it("va a capo al cambio di voce", () =>
    expect(appendPieces([], [p("ciao", 0), p("come stai", 1)]).map((l) => [l.text, l.speaker])).toEqual([["ciao", 0], ["come stai", 1]]));
  it("un pezzo corto senza voce resta sulla riga", () =>
    expect(appendPieces([], [p("ciao", 0), p("sì")])).toEqual([{ text: "ciao sì", at: 0, speaker: 0 }]));
  it("va a capo da e verso una voce sconosciuta", () =>
    expect(appendPieces([], [p("ciao", 0), p("chi è", -1), p("io", 0)]).map((l) => l.speaker)).toEqual([0, -1, 0]));
});

describe("testo esportato", () => {
  const segs = [{ text: "a", speaker: 0 }, { text: "b", speaker: 0 }, { text: "c", speaker: 1 }, { text: "d" }, { text: "e", speaker: 0 }];
  it("etichetta a ogni cambio di voce", () =>
    expect(transcriptText(segs, 2)).toBe("- Voce 1: a\n- b\n- Voce 2: c\n- d\n- Voce 1: e"));
  it("senza etichette con una sola voce", () =>
    expect(transcriptText(segs, 1)).toBe("- a\n- b\n- c\n- d\n- e"));
  it("voce sconosciuta etichettata, poi la voce riprende la sua", () =>
    expect(transcriptText([{ text: "a", speaker: 0 }, { text: "b", speaker: -1 }, { text: "c", speaker: -1 }, { text: "d", speaker: 0 }], 4))
      .toBe("- Voce 1: a\n- Voce sconosciuta: b\n- c\n- Voce 1: d"));
  it("usa i nomi dati alle voci, «Voce N» se vuoto", () =>
    expect(transcriptText(segs, 2, ["Luca", " "])).toBe("- Luca: a\n- b\n- Voce 2: c\n- d\n- Luca: e"));
});
