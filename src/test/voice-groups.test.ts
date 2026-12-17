import { describe, expect, it } from "vitest";
import { MAX_VOICES, serializeVoices, voiceIds, type Voices } from "@/lib/speakers";
import { activeGroup, carryVoices, emptyGroup, groupName, parseBackup, parseGroups, remapSpeakers, removeGroup, renameGroup, serializeBackup, serializeGroups, storeActive, type VoiceGroups } from "@/lib/voice-groups";

const v = (...x: number[]) => Float32Array.from(x);
const arr = (vs: Voices) => vs.centroids.map((c) => (c ? Array.from(c) : null));

describe("gruppi di voci", () => {
  it("al primo avvio le voci salvate prima diventano «Generale»", () => {
    const g = parseGroups(null, serializeVoices({ centroids: [v(1, 0)], counts: [2] }, ["Anna"]));
    expect(g.groups).toHaveLength(1);
    expect(activeGroup(g).name).toBe("Generale");
    expect(activeGroup(g).names).toEqual(["Anna"]);
  });
  it("senza nulla salvato c'è un «Generale» vuoto", () => {
    const g = parseGroups("{rotto", null);
    expect(activeGroup(g).name).toBe("Generale");
    expect(voiceIds(activeGroup(g).voices)).toEqual([]);
  });
  it("salva e rilegge gruppi, nomi e gruppo attivo", () => {
    const a = emptyGroup("Team A"); const b = { ...emptyGroup(""), voices: { centroids: [null, v(0, 1)], counts: [0, 3] }, names: ["", "Luca"] };
    const g = parseGroups(serializeGroups({ active: b.id, groups: [a, b] }), null);
    expect(g.active).toBe(b.id);
    expect(groupName(g, a.id)).toBe("Team A");
    expect(groupName(g, b.id)).toBe("Gruppo 2");
    expect(arr(activeGroup(g).voices)).toEqual([null, [0, 1]]);
    expect(activeGroup(g).names).toEqual(["", "Luca"]);
  });
  it("aggiorna solo il gruppo attivo e rinomina", () => {
    const a = emptyGroup("A"); const b = emptyGroup("B");
    let g: VoiceGroups = { active: a.id, groups: [a, b] };
    g = renameGroup(storeActive(g, { centroids: [v(1, 0)], counts: [1] }, ["Sara"]), b.id, "  Clienti ");
    expect(activeGroup(g).names).toEqual(["Sara"]);
    expect(g.groups[1]!.voices.centroids).toEqual([]);
    expect(g.groups[1]!.name).toBe("Clienti");
  });
  it("elimina un gruppo, mai l'ultimo", () => {
    const a = emptyGroup("A"); const b = emptyGroup("B");
    const g = removeGroup({ active: a.id, groups: [a, b] }, a.id);
    expect(g.active).toBe(b.id);
    expect(g.groups.map((x) => x.name)).toEqual(["B"]);
    expect(removeGroup(removeGroup({ active: a.id, groups: [a, b] }, b.id), a.id).groups).toHaveLength(1);
  });
});

describe("voci portate nel gruppo scelto", () => {
  const from = { voices: { centroids: [v(1, 0, 0), v(0, 1, 0), v(0, 0, 1)], counts: [2, 4, 1] }, names: ["Anna", "Luca", ""] };
  it("copia solo le voci indicate negli slot liberi, con i nomi", () => {
    const r = carryVoices(from, { voices: { centroids: [], counts: [] }, names: [] }, [1, 2]);
    expect(r.map).toEqual({ 1: 0, 2: 1 });
    expect(arr(r.voices)).toEqual([[0, 1, 0], [0, 0, 1]]);
    expect(r.voices.counts).toEqual([4, 1]);
    expect(r.names).toEqual(["Luca", ""]);
  });
  it("una voce già nel gruppo si unisce a lei e tiene il nome del gruppo", () => {
    const to = { voices: { centroids: [null, v(0.9, 0.1, 0)], counts: [0, 3] }, names: ["", "Anna B."] };
    const r = carryVoices(from, to, [0]);
    expect(r.map).toEqual({ 0: 1 });
    expect(r.voices.counts).toEqual([0, 5]);
    expect(r.names[1]).toBe("Anna B.");
  });
  it("senza slot liberi la voce resta sconosciuta", () => {
    const axis = (i: number) => Float32Array.from({ length: MAX_VOICES + 3 }, (_, k) => (k === i ? 1 : 0));
    const full = { voices: { centroids: Array.from({ length: MAX_VOICES }, (_, i) => axis(i + 3)), counts: Array(MAX_VOICES).fill(1) }, names: [] };
    expect(carryVoices({ voices: { centroids: [axis(0)], counts: [1] }, names: [] }, full, [0]).map).toEqual({ 0: -1 });
  });
  it("rinumera le righe in un colpo solo", () =>
    expect(remapSpeakers([{ speaker: 0 }, { speaker: 1 }, { speaker: -1 }, {}], { 0: 1, 1: 2 }).map((l) => l.speaker)).toEqual([1, 2, -1, undefined]));
});

describe("backup su file", () => {
  it("scarica e ricarica tutti i gruppi, l'attivo e il glossario", () => {
    const a = { ...emptyGroup("A"), voices: { centroids: [v(1, 0), null, v(0, 1)], counts: [3, 0, 2] }, names: ["Luca", "", "Sara"] };
    const b = emptyGroup("B");
    const r = parseBackup(serializeBackup({ active: b.id, groups: [a, b] }, "Kubernetes\nGroq"))!;
    expect(r.active).toBe(b.id);
    expect(r.groups.map((g) => g.name)).toEqual(["A", "B"]);
    expect(arr(r.groups[0]!.voices)).toEqual([[1, 0], null, [0, 1]]);
    expect(r.groups[0]!.names).toEqual(["Luca", "", "Sara"]);
    expect(r.glossary).toBe("Kubernetes\nGroq");
  });
  it("un backup di prima dei gruppi diventa un gruppo, senza attivo", () => {
    const old = JSON.stringify({ ...JSON.parse(serializeVoices({ centroids: [v(1, 0)], counts: [1] }, ["Anna"])), glossary: "" });
    const r = parseBackup(old)!;
    expect(r.active).toBeUndefined();
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0]!.names).toEqual(["Anna"]);
  });
  it("solo glossario è valido, senza gruppi", () => {
    const r = parseBackup(serializeBackup({ active: "x", groups: [{ ...emptyGroup("A"), id: "x" }] }, "Groq"))!;
    expect(r.groups).toEqual([]);
    expect(r.glossary).toBe("Groq");
  });
  it("senza voci né glossario, o rovinato = null", () => {
    expect(parseBackup(JSON.stringify({ centroids: [null], counts: [0], glossary: "  " }))).toBeNull();
    expect(parseBackup(JSON.stringify({ centroids: [], glossary: 3 }))).toBeNull();
    expect(parseBackup("{rotto")).toBeNull();
    expect(parseBackup("[]")).toBeNull();
  });
});
