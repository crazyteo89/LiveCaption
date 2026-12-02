export const PAUSE_MS = 700;

export type Line = { text: string; at: number };

/** Una nuova riga parte solo se prima del pezzo c'è stato silenzio. */
export function startsNewLine(prevChunkSilent: boolean, quietMsAtStart: number): boolean {
  return prevChunkSilent || quietMsAtStart >= PAUSE_MS;
}

export function appendText(lines: Line[], text: string, at: number, newLine: boolean): Line[] {
  const t = text.trim();
  if (!t) return lines;
  const last = lines[lines.length - 1];
  if (!last || newLine) return [...lines, { text: t, at }];
  return [...lines.slice(0, -1), { ...last, text: `${last.text} ${t}` }];
}

export type Timed = { text: string; start: number; end: number };

/** Divide il testo di un pezzo nei punti in cui c'è stata una pausa (secondi dall'inizio del pezzo). */
export function splitAtPauses(parts: Timed[], pauses: [number, number][]): string[] {
  const out: string[] = [];
  parts.forEach((p, i) => {
    const prev = parts[i - 1];
    const gap = prev && (p.start - prev.end >= PAUSE_MS / 1000 ||
      pauses.some(([s, e]) => e >= prev.end - 0.5 && s <= p.start + 0.5));
    if (!out.length || gap) out.push(p.text); else out[out.length - 1] += ` ${p.text}`;
  });
  return out.map((t) => t.trim()).filter(Boolean);
}
