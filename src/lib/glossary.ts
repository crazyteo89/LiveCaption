import { PUNCTUATION_PROMPT_IT } from "./whisper-filter";

export const GLOSSARY_KEY = "lc-glossario";
// Groq accetta un prompt di 224 token: il glossario resta sotto questa soglia insieme all'esempio di punteggiatura.
export const GLOSSARY_MAX_CHARS = 400;

// Un termine per riga o separati da virgola/punto e virgola, senza doppioni.
export function parseTerms(text: string): string[] {
  const seen = new Set<string>();
  return text.split(/[\n,;]+/).map((t) => t.trim()).filter((t) => {
    const k = t.toLowerCase();
    if (!t || seen.has(k)) return false;
    seen.add(k); return true;
  });
}

// I termini oltre il limite restano salvati ma non vengono inviati.
export function fittingTerms(terms: string[]): string[] {
  const out: string[] = [];
  let len = 0;
  for (const t of terms) {
    len += t.length + (out.length ? 2 : 0);
    if (len > GLOSSARY_MAX_CHARS) break;
    out.push(t);
  }
  return out;
}

export function buildPrompt(lang: string, terms: string[]): string | null {
  const list = fittingTerms(terms).join(", ");
  const base = lang === "it" ? PUNCTUATION_PROMPT_IT : "";
  return [base, list && `${list}.`].filter(Boolean).join(" ") || null;
}
