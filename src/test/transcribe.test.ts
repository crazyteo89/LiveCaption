import { afterEach, describe, expect, it, vi } from "vitest";
import { FALLBACK_MODEL, MODEL, transcribeChunk } from "@/lib/transcribe.functions";

const data = { audio: btoa("x"), mime: "audio/webm", lang: "it" };
const models = (f: ReturnType<typeof vi.fn>) => f.mock.calls.map((c) => (c[1].body as FormData).get("model"));
const ok = () => new Response(JSON.stringify({ segments: [{ text: "ciao a tutti", start: 0, end: 1 }] }), { status: 200 });

describe("ripiego sul modello turbo", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  it("usa il modello completo se risponde", async () => {
    vi.stubEnv("VITE_GROQ_API_KEY", "k");
    const f = vi.fn(async () => ok()); vi.stubGlobal("fetch", f);
    expect((await transcribeChunk({ data })).text).toBe("ciao a tutti");
    expect(models(f)).toEqual([MODEL]);
  });
  it("ripiega sul turbo quando il completo è al limite", async () => {
    vi.stubEnv("VITE_GROQ_API_KEY", "k");
    const f = vi.fn().mockResolvedValueOnce(new Response("", { status: 429 })).mockResolvedValueOnce(ok()); vi.stubGlobal("fetch", f);
    const r = await transcribeChunk({ data });
    expect(models(f)).toEqual([MODEL, FALLBACK_MODEL]);
    expect(r.limited).toBe(false);
  });
});

import { PUNCTUATION_PROMPT_IT, isHallucination } from "@/lib/whisper-filter";
describe("prompt di punteggiatura", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  const prompt = (f: ReturnType<typeof vi.fn>) => f.mock.calls.map((c) => (c[1].body as FormData).get("prompt"))[0];
  it("lo manda solo in italiano", async () => {
    vi.stubEnv("VITE_GROQ_API_KEY", "k");
    const f = vi.fn(async () => ok()); vi.stubGlobal("fetch", f);
    await transcribeChunk({ data });
    expect(prompt(f)).toBe(PUNCTUATION_PROMPT_IT);
    const g = vi.fn(async () => ok()); vi.stubGlobal("fetch", g);
    await transcribeChunk({ data: { ...data, lang: "en" } });
    expect(prompt(g)).toBeNull();
  });
  it("scarta il prompt ripetuto sul silenzio", () => {
    expect(isHallucination("Oggi, come previsto, parliamo del progetto.")).toBe(true);
    expect(isHallucination("Oggi parliamo di altro.")).toBe(false);
  });
});
