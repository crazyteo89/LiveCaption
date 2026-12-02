import { cleanSegments, cleanTimed, type WhisperSegment } from "./whisper-filter";
import { parseReset } from "./usage";

// Niente server su GitHub Pages: la chiamata a Groq parte dal browser, chiave iniettata in build.
const validate = (d: { audio: string; mime: string; lang: string }) => {
  if (typeof d?.audio !== "string" || d.audio.length > 8_000_000) throw new Error("Audio non valido");
  return { audio: d.audio, mime: String(d.mime || "audio/webm"), lang: String(d.lang || "it").slice(0, 5) };
};

export const transcribeChunk = async ({ data: input }: { data: { audio: string; mime: string; lang: string } }) => {
    const data = validate(input);
    const key = import.meta.env["VITE_GROQ_API_KEY"] as string | undefined;
    if (!key) return { text: "", parts: [] as { text: string; start: number; end: number }[], req: { limit: 0, remaining: 0, resetAt: 0 }, limited: false, error: "Chiave Groq mancante" };
    const bytes = Uint8Array.from(atob(data.audio), (c) => c.charCodeAt(0));
    const ext = data.mime.includes("mp4") ? "mp4" : data.mime.includes("ogg") ? "ogg" : "webm";
    const form = new FormData();
    form.append("file", new Blob([bytes], { type: data.mime }), `chunk.${ext}`);
    form.append("model", "whisper-large-v3");
    form.append("language", data.lang);
    form.append("response_format", "verbose_json");
    const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form,
    });
    const h = (k: string) => res.headers.get(k);
    const wait = res.status === 429 ? Number(h("retry-after") ?? 0) * 1000 : 0;
    const req = { limit: Number(h("x-ratelimit-limit-requests") ?? 0), remaining: Number(h("x-ratelimit-remaining-requests") ?? 0), resetAt: Date.now() + Math.max(wait, parseReset(h("x-ratelimit-reset-requests"))) };
    if (!res.ok) {
      const body = await res.text();
      console.error(`Groq failed [${res.status}]: ${body}`);
      return { text: "", parts: [], req, limited: res.status === 429, error: res.status === 429 ? "Limite gratuito Groq raggiunto, riprova tra poco" : `Errore Groq (${res.status})` };
    }
    const json = (await res.json()) as { text?: string; segments?: WhisperSegment[] };
    const segs = json.segments ?? [{ text: json.text ?? "" }];
    return { text: cleanSegments(segs), parts: cleanTimed(segs), req, limited: false, error: "" };
  };
