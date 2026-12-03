import { PUNCTUATION_PROMPT_IT } from "./whisper-filter";

export const GLOSSARY_KEY = "lc-glossario";
// Limite del prompt di Groq, frase di punteggiatura compresa.
export const PROMPT_MAX_TOKENS = 224;

// Un termine per riga o separati da virgola/punto e virgola, senza doppioni.
export function parseTerms(text: string): string[] {
  const seen = new Set<string>();
  return text.split(/[\n,;]+/).map((t) => t.trim()).filter((t) => {
    const k = t.toLowerCase();
    if (!t || seen.has(k)) return false;
    seen.add(k); return true;
  });
}

// Stima dei token Whisper per pezzo di parola, tarata sul tokenizer vero: sbaglia per eccesso di circa il 10%.
export function estimateTokens(text: string): number {
  let n = 0;
  for (const [w] of text.matchAll(/\s?\p{L}+|\s?\p{N}+|\s?[^\s\p{L}\p{N}]+/gu)) {
    const s = w.trim();
    if (/^\p{N}/u.test(s)) n += Math.ceil(s.length / 3);
    else if (!/^\p{L}/u.test(s)) n += Math.ceil(s.length / 2);
    else if (s.length > 1 && s === s.toUpperCase()) n += Math.ceil(s.length / 1.8);
    else n += Math.ceil(s.length / (/\p{Lu}/u.test(s) ? 3 : 4));
  }
  return n;
}

const join = (base: string, terms: string[]) => {
  const list = terms.join(", ");
  return [base, list && (/[.!?]$/.test(list) ? list : `${list}.`)].filter(Boolean).join(" ");
};
const baseFor = (lang: string) => (lang === "it" ? PUNCTUATION_PROMPT_IT : "");

// I termini oltre il limite restano salvati ma non vengono inviati.
export function fittingTerms(lang: string, terms: string[]): string[] {
  const out: string[] = [];
  for (const t of terms) {
    if (estimateTokens(join(baseFor(lang), [...out, t])) > PROMPT_MAX_TOKENS) break;
    out.push(t);
  }
  return out;
}

export function buildPrompt(lang: string, terms: string[]): string | null {
  return join(baseFor(lang), fittingTerms(lang, terms)) || null;
}

export const promptTokens = (lang: string, terms: string[]) => estimateTokens(join(baseFor(lang), terms));
