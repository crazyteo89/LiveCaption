// Raggruppa le impronte della voce man mano che arrivano: ogni gruppo è un interlocutore.
export type Voices = { centroids: Float32Array[]; counts: number[] };

export const SAME_VOICE = 0.45;
export const MAX_VOICES = 4;
// Voce diversa da tutte quando il limite è pieno: resta grigia, senza colore.
export const UNKNOWN_VOICE = -1;
// Sotto questa durata l'impronta non è affidabile: il pezzo resta al parlante della riga.
export const MIN_VOICE_SEC = 1;

const normalize = (v: Float32Array) => {
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
};

export const cosine = (a: Float32Array, b: Float32Array) => {
  let dot = 0;
  a.forEach((x, i) => { dot += x * (b[i] ?? 0); });
  return dot;
};

export function assignVoice(voices: Voices, emb: Float32Array): { voices: Voices; id: number } {
  const e = normalize(emb);
  const sims = voices.centroids.map((c) => cosine(c, e));
  const id = sims.indexOf(Math.max(...sims));
  const best = voices.centroids[id];
  if (!best || ((sims[id] ?? 0) < SAME_VOICE && voices.centroids.length < MAX_VOICES)) {
    return { voices: { centroids: [...voices.centroids, e], counts: [...voices.counts, 1] }, id: voices.centroids.length };
  }
  if ((sims[id] ?? 0) < SAME_VOICE) return { voices, id: UNKNOWN_VOICE };
  const n = Math.min(voices.counts[id] ?? 1, 20);
  const merged = normalize(best.map((x, i) => (x * n + (e[i] ?? 0)) / (n + 1)));
  const centroids = voices.centroids.map((c, i) => (i === id ? merged : c));
  const counts = voices.counts.map((k, i) => (i === id ? k + 1 : k));
  return { voices: { centroids, counts }, id };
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
