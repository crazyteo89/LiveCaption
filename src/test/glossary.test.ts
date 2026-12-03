import { afterEach, describe, expect, it, vi } from "vitest";
import { buildPrompt, fittingTerms, GLOSSARY_MAX_CHARS, parseTerms } from "@/lib/glossary";
import { PUNCTUATION_PROMPT_IT, isHallucination } from "@/lib/whisper-filter";
import { transcribeChunk } from "@/lib/transcribe.functions";

const prompt = (f: ReturnType<typeof vi.fn>) => f.mock.calls.map((c) => (c[1].body as FormData).get("prompt"))[0];

describe("glossario", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  it("legge un termine per riga o separati da virgola, senza doppioni", () => {
    expect(parseTerms("Kubernetes\n PostgreSQL, kubernetes; \n\nGroq")).toEqual(["Kubernetes", "PostgreSQL", "Groq"]);
  });
  it("aggiunge i termini dopo l'esempio di punteggiatura", () => {
    expect(buildPrompt("it", ["Kubernetes", "Groq"])).toBe(`${PUNCTUATION_PROMPT_IT} Kubernetes, Groq.`);
    expect(buildPrompt("en", ["Groq"])).toBe("Groq.");
    expect(buildPrompt("en", [])).toBeNull();
  });
  it("taglia i termini oltre il limite", () => {
    const terms = Array.from({ length: 60 }, (_, i) => `termine${i}`);
    const fit = fittingTerms(terms);
    expect(fit.length).toBeLessThan(terms.length);
    expect(fit.join(", ").length).toBeLessThanOrEqual(GLOSSARY_MAX_CHARS);
  });
  it("manda il glossario a Groq", async () => {
    vi.stubEnv("VITE_GROQ_API_KEY", "k");
    const f = vi.fn(async () => new Response(JSON.stringify({ segments: [{ text: "Kubernetes, Groq.", start: 0, end: 1 }] }), { status: 200 }));
    vi.stubGlobal("fetch", f);
    const r = await transcribeChunk({ data: { audio: btoa("x"), mime: "audio/webm", lang: "it", terms: ["Kubernetes", "Groq"] } });
    expect(prompt(f)).toBe(`${PUNCTUATION_PROMPT_IT} Kubernetes, Groq.`);
    // Sul silenzio l'eco del glossario viene scartata.
    expect(r.text).toBe("");
  });
  it("tiene una frase vera che contiene un termine", () => {
    expect(isHallucination("Kubernetes.", ["Kubernetes", "Groq"])).toBe(false);
    expect(isHallucination("Usiamo Kubernetes, poi Groq.", ["Kubernetes", "Groq"])).toBe(false);
  });
});
