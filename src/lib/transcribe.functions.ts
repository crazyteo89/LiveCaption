import { cleanSegments, cleanTimed, type WhisperSegment } from "./whisper-filter";
import { buildPrompt, fittingTerms } from "./glossary";

export const MODEL = "whisper-large-v3";
export const FALLBACK_MODEL = "whisper-large-v3-turbo";

// Niente server su GitHub Pages: la chiamata a Groq parte dal browser, chiave iniettata in build.
const validate = (d: { audio: string; mime: string; lang: string; terms?: string[] }) => {
  if (typeof d?.audio !== "string" || d.audio.length > 8_000_000) throw new Error("Audio non valido");
  const lang = String(d.lang || "it").slice(0, 5);
  const terms = fittingTerms(lang, Array.isArray(d.terms) ? d.terms.map(String) : []);
  return { audio: d.audio, mime: String(d.mime || "audio/webm"), lang, terms };
};

export const transcribeChunk = async ({ data: input }: { data: { audio: string; mime: string; lang: string; terms?: string[] } }) => {
    const data = validate(input);
    const key = import.meta.env["VITE_GROQ_API_KEY"] as string | undefined;
    if (!key) return { text: "", parts: [] as { text: string; start: number; end: number }[], req: { limit: 0, remaining: 0 }, limited: false, error: "Chiave Groq mancante" };
    const bytes = Uint8Array.from(atob(data.audio), (c) => c.charCodeAt(0));
    const prompt = buildPrompt(data.lang, data.terms);
    const ext = data.mime.includes("mp4") ? "mp4" : data.mime.includes("ogg") ? "ogg" : "webm";
    // Se il modello completo ha finito la quota, si ripiega sul turbo per non fermare la trascrizione.
    const call = (model: string) => {
      const form = new FormData();
      form.append("file", new Blob([bytes], { type: data.mime }), `chunk.${ext}`);
      form.append("model", model);
      form.append("language", data.lang);
      form.append("response_format", "verbose_json");
      if (prompt) form.append("prompt", prompt);
      return fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form,
      });
    };
    let res = await call(MODEL);
    if (res.status === 429) res = await call(FALLBACK_MODEL);
    const req = { limit: Number(res.headers.get("x-ratelimit-limit-requests") ?? 0), remaining: Number(res.headers.get("x-ratelimit-remaining-requests") ?? 0) };
    if (!res.ok) {
      const body = await res.text();
      console.error(`Groq failed [${res.status}]: ${body}`);
      return { text: "", parts: [], req, limited: res.status === 429, error: res.status === 429 ? "Limite gratuito Groq raggiunto, riprova tra poco" : `Errore Groq (${res.status})` };
    }
    const json = (await res.json()) as { text?: string; segments?: WhisperSegment[] };
    const segs = json.segments ?? [{ text: json.text ?? "" }];
    return { text: cleanSegments(segs, data.terms), parts: cleanTimed(segs, data.terms), req, limited: false, error: "" };
  };
