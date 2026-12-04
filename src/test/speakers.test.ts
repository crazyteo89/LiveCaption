import { describe, expect, it } from "vitest";
import { MAX_VOICES, MIN_NEW_VOICE_SEC, assignVoice, forgetAllSpeakers, forgetSpeaker, mergeVoices, moveSpeaker, parseBackup, parseVoices, removeVoice, serializeBackup, serializeVoices, sliceAudio, transcriptText, voiceIds, type Voices } from "@/lib/speakers";
import { appendPieces } from "@/lib/line-break";

const v = (...x: number[]) => Float32Array.from(x);
const run = (embs: Float32Array[]) => {
  let voices: Voices = { centroids: [], counts: [] };
  return embs.map((e) => { const r = assignVoice(voices, e); voices = r.voices; return r.id; });
};

describe("raggruppamento delle voci", () => {
  it("riconosce la stessa voce e ne apre una nuova se diversa", () =>
    expect(run([v(1, 0, 0), v(0.9, 0.1, 0), v(0, 1, 0), v(0.95, 0, 0.1), v(0.1, 0.9, 0)])).toEqual([0, 0, 1, 0, 1]));
  // Una voce per asse, fino al massimo, più un asse libero per la voce in più.
  const axis = (i: number, len = MAX_VOICES + 1) => Float32Array.from({ length: len }, (_, k) => (k === i ? 1 : 0));
  const full = Array.from({ length: MAX_VOICES }, (_, i) => axis(i));
  const ids = Array.from({ length: MAX_VOICES }, (_, i) => i);
  it("tiene fino a 10 voci", () => expect(MAX_VOICES).toBe(10));
  it("oltre il massimo una voce diversa resta sconosciuta", () =>
    expect(run([...full, axis(MAX_VOICES)])).toEqual([...ids, -1]));
  it("oltre il massimo una voce simile va ancora alla sua", () => {
    const near = axis(1); near[MAX_VOICES] = 0.1;
    expect(run([...full, near])).toEqual([...ids, 1]);
  });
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
  it("unire due voci fonde le impronte e libera lo slot", () => {
    const voices: Voices = { centroids: [v(1, 0, 0), v(0, 0, 1), v(0.8, 0.6, 0)], counts: [3, 5, 1] };
    const m = mergeVoices(voices, 2, 0);
    expect(voiceIds(m)).toEqual([0, 1]);
    expect(m.counts).toEqual([4, 5, 0]);
    // La media pesa di più la voce più sentita, ma tiene anche l'altra.
    const [x, y] = Array.from(m.centroids[0]!);
    expect(x).toBeGreaterThan(y!); expect(y).toBeGreaterThan(0);
    expect(Math.hypot(...m.centroids[0]!)).toBeCloseTo(1);
    // La stessa persona, sentita come l'una o l'altra, ora va alla voce unita; lo slot libero accoglie una voce nuova.
    expect(assignVoice(m, v(0.8, 0.6, 0)).id).toBe(0);
    expect(assignVoice(m, v(-1, 0, 0)).id).toBe(2);
  });
  it("unire una voce a sé stessa o a uno slot vuoto non cambia nulla", () => {
    const voices: Voices = { centroids: [v(1, 0), null], counts: [2, 0] };
    expect(mergeVoices(voices, 0, 0)).toBe(voices);
    expect(mergeVoices(voices, 1, 0)).toBe(voices);
  });
  it("le frasi della voce unita passano all'altra", () =>
    expect(moveSpeaker([{ text: "a", speaker: 0 }, { text: "b", speaker: 2 }, { text: "c" }, { text: "d", speaker: -1 }], 2, 0).map((l) => l.speaker)).toEqual([0, 0, undefined, -1]));
  it("salva e rilegge voci, slot liberi e nomi", () => {
    const voices: Voices = { centroids: [v(1, 0), null, v(0, 1)], counts: [3, 0, 1] };
    const back = parseVoices(serializeVoices(voices, ["Anna", "", "Luca"]));
    expect(back.voices.centroids.map((c) => (c ? Array.from(c) : null))).toEqual([[1, 0], null, [0, 1]]);
    expect(back.voices.counts).toEqual([3, 0, 1]);
    expect(back.names).toEqual(["Anna", "", "Luca"]);
    expect(voiceIds(back.voices)).toEqual([0, 2]);
  });
  it.each([4, 6])("le voci salvate con %i slot si caricano e lasciano posto alle altre", (n) => {
    const saved: Voices = { centroids: full.slice(0, n), counts: Array(n).fill(1) };
    let { voices } = parseVoices(serializeVoices(saved, Array(n).fill("A")));
    expect(voiceIds(voices)).toEqual(ids.slice(0, n));
    for (let i = n; i < MAX_VOICES; i++) {
      const r = assignVoice(voices, axis(i));
      expect(r.id).toBe(i);
      voices = r.voices;
    }
    expect(assignVoice(voices, axis(MAX_VOICES)).id).toBe(-1);
  });
  it("un pezzo corto diverso da tutte le voci non apre una voce nuova", () => {
    const voices: Voices = { centroids: [v(1, 0, 0)], counts: [1] };
    const r = assignVoice(voices, v(0, 1, 0), 2);
    expect(r.id).toBe(-1);
    expect(r.voices).toBe(voices);
    expect(assignVoice(voices, v(0, 1, 0), MIN_NEW_VOICE_SEC).id).toBe(1);
  });
  it("un pezzo corto simile a una voce esistente va a quella voce", () => {
    const voices: Voices = { centroids: [v(1, 0, 0)], counts: [1] };
    const r = assignVoice(voices, v(0.9, 0.1, 0), 1);
    expect(r.id).toBe(0);
    expect(r.voices.counts).toEqual([2]);
  });
  it("dati salvati assenti o rovinati = nessuna voce", () => {
    expect(parseVoices(null).voices.centroids).toEqual([]);
    expect(parseVoices("{rotto").names).toEqual([]);
  });
  it("ritaglia i secondi richiesti", () =>
    expect(Array.from(sliceAudio(v(0, 1, 2, 3, 4, 5), 2, 1, 2))).toEqual([2, 3]));
});

describe("backup su file", () => {
  it("scarica e ricarica voci, slot liberi, nomi e glossario", () => {
    const voices: Voices = { centroids: [v(1, 0), null, v(0, 1)], counts: [3, 0, 2] };
    const r = parseBackup(serializeBackup(voices, ["Luca", "", "Sara"], "Kubernetes\nGroq"))!;
    expect(r.voices.centroids.map((c) => (c ? Array.from(c) : null))).toEqual([[1, 0], null, [0, 1]]);
    expect(r.voices.counts).toEqual([3, 0, 2]);
    expect(voiceIds(r.voices)).toEqual([0, 2]);
    expect(r.names).toEqual(["Luca", "", "Sara"]);
    expect(r.glossary).toBe("Kubernetes\nGroq");
  });
  it("solo glossario è valido", () => {
    const r = parseBackup(serializeBackup({ centroids: [], counts: [] }, [], "Groq"))!;
    expect(voiceIds(r.voices)).toEqual([]);
    expect(r.glossary).toBe("Groq");
  });
  it("senza voci né glossario, o rovinato = null", () => {
    expect(parseBackup(serializeBackup({ centroids: [null, null], counts: [0, 0] }, [], "  "))).toBeNull();
    expect(parseBackup(JSON.stringify({ centroids: [], glossary: 3 }))).toBeNull();
    expect(parseBackup("{rotto")).toBeNull();
    expect(parseBackup("[]")).toBeNull();
  });
  it("le righe con una voce diventano sconosciute", () =>
    expect(forgetAllSpeakers([{ speaker: 0 }, { speaker: -1 }, {}, { speaker: 2 }]).map((l) => l.speaker)).toEqual([-1, -1, undefined, -1]));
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
