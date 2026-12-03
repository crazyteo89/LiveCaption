export type WhisperSegment = { text: string; start?: number; end?: number; no_speech_prob?: number; avg_logprob?: number };
export type TimedText = { text: string; start: number; end: number };

// Frasi che Whisper "inventa" quando c'è silenzio.
const HALLUCINATIONS = [
  /^grazie( a tutti)?( per (la|l'|aver) .*)?[.!]*$/i,
  /^sottotitoli( creati)? .*$/i,
  /^(thank you|thanks)( for watching)?[.!]*$/i,
  /^(ciao|buonasera|amen)[.!]*$/i,
];

// Esempio punteggiato per far mettere a Whisper punti e virgole in italiano (scelto da Matteo).
export const PUNCTUATION_PROMPT_IT = "Buongiorno a tutti. Oggi, come previsto, parliamo del progetto: cosa abbiamo fatto e cosa resta da fare? Vediamolo insieme.";
const fold = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// Eco del glossario: almeno due voci separate da virgola, tutte termini del glossario.
const isGlossaryEcho = (t: string, terms: string[]) => {
  const items = t.split(",").map(fold).filter(Boolean);
  const known = new Set(terms.map(fold));
  return items.length > 1 && items.every((i) => known.has(i));
};

export function isHallucination(text: string, terms: string[] = []): boolean {
  const t = text.trim();
  // Sul silenzio Whisper può ripetere il prompt.
  return !t || HALLUCINATIONS.some((r) => r.test(t)) || (t.length > 10 && fold(PUNCTUATION_PROMPT_IT).includes(fold(t))) || isGlossaryEcho(t, terms);
}

export function cleanTimed(segs: WhisperSegment[], terms: string[] = []): TimedText[] {
  return segs
    .filter((s) => (s.no_speech_prob ?? 0) < 0.5 && (s.avg_logprob ?? 0) > -1)
    .map((s) => ({ text: s.text.trim(), start: s.start ?? 0, end: s.end ?? 0 }))
    .filter((s) => !isHallucination(s.text, terms));
}

export function cleanSegments(segs: WhisperSegment[], terms: string[] = []): string {
  return segs
    .filter((s) => (s.no_speech_prob ?? 0) < 0.5 && (s.avg_logprob ?? 0) > -1)
    .map((s) => s.text.trim())
    .filter((t) => !isHallucination(t, terms))
    .join(" ")
    .trim();
}
