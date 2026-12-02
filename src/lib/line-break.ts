export const PAUSE_MS = 700;

export type Line = { text: string; at: number; speaker?: number };

export function appendText(lines: Line[], text: string, at: number, newLine: boolean, speaker?: number): Line[] {
  const t = text.trim();
  if (!t) return lines;
  const last = lines[lines.length - 1];
  const who = (s: number | undefined) => (s === undefined ? {} : { speaker: s });
  if (!last || newLine) return [...lines, { text: t, at, ...who(speaker) }];
  return [...lines.slice(0, -1), { ...last, text: `${last.text} ${t}`, ...who(last.speaker ?? speaker) }];
}

export type Timed = { text: string; start: number; end: number };

// Oltre questa pausa si va sempre a capo; una riga così lunga (~3 righe) si chiude al primo punto.
export const LONG_PAUSE_MS = 1500;
export const LONG_LINE_CHARS = 220;
// Senza punteggiatura: a capo sulla pausa se la riga ha almeno una riga di testo, e comunque oltre ~5 righe.
export const MIN_BREAK_CHARS = 60;
export const MAX_LINE_CHARS = 330;
const SENTENCE_END = /[.?!…]["»)]?$/;

export type Piece = { text: string; gapMs: number; at: number; speaker?: number };

/** Pezzi di testo con la pausa che li precede, ricavata dai tempi di Whisper e dal microfono. */
export function piecesFromParts(parts: Timed[], pauses: [number, number][], gapAtStartMs: number, at: number): Piece[] {
  return parts.map((p, i) => {
    const prev = parts[i - 1];
    if (!prev) return { text: p.text, gapMs: gapAtStartMs, at: at + Math.floor(p.start) };
    const quiet = pauses
      .filter(([s, e]) => e >= prev.end - 0.5 && s <= p.start + 0.5)
      .reduce((m, [s, e]) => Math.max(m, e - s), 0);
    return { text: p.text, gapMs: Math.max(p.start - prev.end, quiet) * 1000, at: at + Math.floor(p.start) };
  });
}

const sentences = (t: string) => t.match(/[^.?!…]+(?:[.?!…]+["»)]?)?\s*/g)?.map((s) => s.trim()).filter(Boolean) ?? [];

/** A capo a fine frase (o su una riga già piena) se segue una pausa, sempre dopo una pausa lunga, quando la riga è troppo lunga e quando cambia chi parla. */
export function appendPieces(lines: Line[], pieces: Piece[]): Line[] {
  let out = lines;
  for (const piece of pieces) {
    sentences(piece.text).forEach((s, i) => {
      const gap = i === 0 ? piece.gapMs : 0;
      const last = out[out.length - 1];
      const ends = !!last && SENTENCE_END.test(last.text);
      const len = last?.text.length ?? 0;
      const newLine =
        !last ||
        gap >= LONG_PAUSE_MS ||
        len >= MAX_LINE_CHARS ||
        (gap >= PAUSE_MS && (ends || len >= MIN_BREAK_CHARS)) ||
        (ends && len >= LONG_LINE_CHARS) ||
        (piece.speaker !== undefined && last?.speaker !== undefined && piece.speaker !== last.speaker);
      out = appendText(out, s, piece.at, newLine, piece.speaker);
    });
  }
  return out;
}

/** Pause dal microfono con soglia relativa al rumore di fondo: serve solo agli a capo, non all'invio. */
export function pauseDetector(minMs = 300) {
  let floor = 1, top = 0, quietSince: number | null = null, heard = false;
  return (peak: number, now: number): { loud: boolean; pause: [number, number] | null } => {
    floor = peak < floor ? peak : floor + (peak - floor) * 0.002;
    top = peak > top ? peak : top + (peak - top) * 0.002;
    const loud = top - floor > 0.1 && peak > floor + (top - floor) * 0.35;
    if (!loud) {
      if (heard && quietSince === null) quietSince = now;
      return { loud, pause: null };
    }
    const q = quietSince;
    quietSince = null;
    heard = true;
    return { loud, pause: q !== null && now - q >= minMs ? [q, now] : null };
  };
}

const norm = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Toglie dall'inizio del nuovo pezzo le parole già scritte alla fine della riga precedente (blocchi sovrapposti). */
export function dropOverlap(prevText: string, pieces: Piece[], maxWords = 8): Piece[] {
  const first = pieces[0];
  if (!first || !prevText) return pieces;
  const tail = prevText.split(/\s+/).map(norm).filter(Boolean).slice(-maxWords);
  const words = first.text.split(/\s+/).filter(Boolean);
  const head = words.map(norm);
  for (let k = Math.min(tail.length, head.length, maxWords); k >= 1; k--) {
    const same = tail.slice(-k).every((w, i) => w === head[i]);
    if (!same || (k === 1 && (head[0]?.length ?? 0) < 4)) continue;
    const rest = words.slice(k).join(" ");
    return rest ? [{ ...first, text: rest }, ...pieces.slice(1)] : pieces.slice(1);
  }
  return pieces;
}
