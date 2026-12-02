import { MIN_VOICE_SEC, sliceAudio } from "./speakers";

// Modello delle voci (~26 MB), scaricato dal browser solo quando si attiva «Voci».
const MODEL_ID = "onnx-community/wespeaker-voxceleb-resnet34-LM";
const RATE = 16000;

type Embedder = (pcm: Float32Array) => Promise<Float32Array>;
let loading: Promise<Embedder> | null = null;

export function loadVoiceModel(): Promise<Embedder> {
  loading ??= (async () => {
    const { AutoModel, AutoFeatureExtractor } = await import("@huggingface/transformers");
    const [extractor, model] = await Promise.all([
      AutoFeatureExtractor.from_pretrained(MODEL_ID),
      AutoModel.from_pretrained(MODEL_ID, { dtype: "fp32" }),
    ]);
    return async (pcm: Float32Array) => {
      const out = await model(await extractor(pcm));
      return Float32Array.from((Object.values(out)[0] as { data: Float32Array }).data);
    };
  })();
  loading.catch(() => { loading = null; });
  return loading;
}

const decode = async (blob: Blob) => {
  const ctx = new OfflineAudioContext(1, 1, RATE);
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  return buf.getChannelData(0);
};

/** Un'impronta per ogni pezzo di Whisper abbastanza lungo; null per quelli corti. */
export async function embedParts(blob: Blob, parts: { start: number; end: number }[]): Promise<(Float32Array | null)[]> {
  const embed = await loadVoiceModel();
  const pcm = await decode(blob);
  const out: (Float32Array | null)[] = [];
  for (const p of parts) out.push(p.end - p.start >= MIN_VOICE_SEC ? await embed(sliceAudio(pcm, RATE, p.start, p.end)) : null);
  return out;
}
