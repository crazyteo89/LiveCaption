// Raggruppa le impronte della voce man mano che arrivano: ogni gruppo è un interlocutore.
// Uno slot cancellato resta null, così le altre voci tengono numero e colore.
export type Voices = { centroids: (Float32Array | null)[]; counts: number[] };

export const SAME_VOICE = 0.45;
export const MAX_VOICES = 10;
// Voce diversa da tutte quando il limite è pieno: resta grigia, senza colore.
export const UNKNOWN_VOICE = -1;
// Sotto questa durata l'impronta non è affidabile: il pezzo resta al parlante della riga.
export const MIN_VOICE_SEC = 1;
// Una voce nuova nasce solo da una frase lunga: con poche parole l'impronta è incerta.
export const MIN_NEW_VOICE_SEC = 3;

const normalize = (v: Float32Array) => {
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
};

export const cosine = (a: Float32Array, b: Float32Array) => {
  let dot = 0;
  a.forEach((x, i) => { dot += x * (b[i] ?? 0); });
  return dot;
};

export function assignVoice(voices: Voices, emb: Float32Array, sec = Infinity): { voices: Voices; id: number } {
  const e = normalize(emb);
  const sims = voices.centroids.map((c) => (c ? cosine(c, e) : -Infinity));
  const id = sims.indexOf(Math.max(...sims));
  const best = voices.centroids[id];
  const free = voices.centroids.indexOf(null);
  const slot = free >= 0 ? free : voices.centroids.length < MAX_VOICES ? voices.centroids.length : -1;
  if ((!best || (sims[id] ?? 0) < SAME_VOICE) && sec < MIN_NEW_VOICE_SEC) return { voices, id: UNKNOWN_VOICE };
  if ((!best || (sims[id] ?? 0) < SAME_VOICE) && slot >= 0) {
    const centroids = [...voices.centroids]; const counts = [...voices.counts];
    centroids[slot] = e; counts[slot] = 1;
    return { voices: { centroids, counts }, id: slot };
  }
  if (!best || (sims[id] ?? 0) < SAME_VOICE) return { voices, id: UNKNOWN_VOICE };
  const n = Math.min(voices.counts[id] ?? 1, 20);
  const merged = normalize(best.map((x, i) => (x * n + (e[i] ?? 0)) / (n + 1)));
  const centroids = voices.centroids.map((c, i) => (i === id ? merged : c));
  const counts = voices.counts.map((k, i) => (i === id ? k + 1 : k));
  return { voices: { centroids, counts }, id };
}

/** Libera lo slot di una voce: l'impronta sparisce e una voce nuova può prenderne il posto. */
export const removeVoice = (voices: Voices, id: number): Voices => ({
  centroids: voices.centroids.map((c, i) => (i === id ? null : c)),
  counts: voices.counts.map((k, i) => (i === id ? 0 : k)),
});

/** Voci attive, nell'ordine degli slot. */
export const voiceIds = (voices: Voices) => voices.centroids.flatMap((c, i) => (c ? [i] : []));

/** Le righe di una voce passano a un'altra. */
export const moveSpeaker = <T extends { speaker?: number }>(lines: T[], from: number, to: number): T[] =>
  lines.map((l) => (l.speaker === from ? { ...l, speaker: to } : l));

/** Le righe della voce cancellata diventano «Voce sconosciuta». */
export const forgetSpeaker = <T extends { speaker?: number }>(lines: T[], id: number): T[] => moveSpeaker(lines, id, UNKNOWN_VOICE);

/** Voci sostituite: tutte le righe con una voce diventano «Voce sconosciuta». */
export const forgetAllSpeakers = <T extends { speaker?: number }>(lines: T[]): T[] =>
  lines.map((l) => (l.speaker !== undefined && l.speaker >= 0 ? { ...l, speaker: UNKNOWN_VOICE } : l));

/** Unisce due voci della stessa persona: l'impronta di `into` diventa la media pesata delle due, lo slot di `from` si libera. */
export function mergeVoices(voices: Voices, from: number, into: number): Voices {
  const a = voices.centroids[into]; const b = voices.centroids[from];
  if (!a || !b || from === into) return voices;
  // Stesso tetto di assignVoice: una voce molto sentita non schiaccia l'altra.
  const na = Math.min(voices.counts[into] || 1, 20); const nb = Math.min(voices.counts[from] || 1, 20);
  const merged = normalize(a.map((x, i) => (x * na + (b[i] ?? 0) * nb) / (na + nb)));
  const centroids = voices.centroids.map((c, i) => (i === into ? merged : i === from ? null : c));
  const counts = voices.counts.map((k, i) => (i === into ? k + (voices.counts[from] ?? 0) : i === from ? 0 : k));
  return { centroids, counts };
}

/** Voci e nomi in JSON, per ritrovarli al prossimo avvio. */
export const serializeVoices = (voices: Voices, names: string[]) =>
  JSON.stringify({ centroids: voices.centroids.map((c) => (c ? Array.from(c) : null)), counts: voices.counts, names });

/** Rilegge le voci salvate; dati rovinati o assenti = nessuna voce. */
export function parseVoices(json: string | null): { voices: Voices; names: string[] } {
  try {
    const d = JSON.parse(json ?? "");
    if (!Array.isArray(d?.centroids)) throw 0;
    const centroids = d.centroids.slice(0, MAX_VOICES).map((c: unknown) => (Array.isArray(c) ? Float32Array.from(c as number[]) : null));
    const counts = centroids.map((_: unknown, i: number) => Number(d.counts?.[i]) || 0);
    const names = Array.isArray(d.names) ? d.names.map((n: unknown) => (typeof n === "string" ? n : "")) : [];
    return { voices: { centroids, counts }, names };
  } catch { return { voices: { centroids: [], counts: [] }, names: [] }; }
}

/** Backup su file: voci, nomi e glossario grezzo. */
export const serializeBackup = (voices: Voices, names: string[], glossary: string) =>
  JSON.stringify({ ...JSON.parse(serializeVoices(voices, names)), glossary });

/** Rilegge un backup: null se è rovinato o non ha né voci attive né glossario. */
export function parseBackup(json: string) {
  try {
    const d = JSON.parse(json);
    const glossary = typeof d?.glossary === "string" ? d.glossary : "";
    const r = parseVoices(json);
    return voiceIds(r.voices).length || glossary.trim() ? { ...r, glossary } : null;
  } catch { return null; }
}

/** Ritaglia [start, end] secondi da un audio mono. */
export const sliceAudio = (pcm: Float32Array, rate: number, start: number, end: number) =>
  pcm.subarray(Math.max(0, Math.floor(start * rate)), Math.min(pcm.length, Math.ceil(end * rate)));

/** Nome mostrato per una voce: quello dato dall'utente, altrimenti «Voce N». */
export const voiceName = (speaker: number, names: string[] = []) =>
  speaker === UNKNOWN_VOICE ? "Voce sconosciuta" : names[speaker]?.trim() || `Voce ${speaker + 1}`;

/** Testo per export e copia: con almeno due voci mette il nome (o «Voce sconosciuta:») a ogni cambio di parlante. */
export function transcriptText(segs: { text: string; speaker?: number }[], voiceCount: number, names: string[] = []) {
  let last: number | undefined;
  return segs.map((s) => {
    const label = voiceCount > 1 && s.speaker !== undefined && s.speaker !== last ? `${voiceName(s.speaker, names)}: ` : "";
    if (s.speaker !== undefined) last = s.speaker;
    return `- ${label}${s.text}`;
  }).join("\n");
}
