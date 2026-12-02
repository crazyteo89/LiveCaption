import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Copy, Download, Mic, Trash2, ChevronDown } from "lucide-react";
import { transcribeChunk } from "@/lib/transcribe.functions";
import { appendPieces, piecesFromParts, LONG_PAUSE_MS } from "@/lib/line-break";
import { quotaFresh, usageRatio, type ReqQuota, type UsageLog } from "@/lib/usage";
import { bgClear, bgInterval, bgTimeout } from "@/lib/bg-timer";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "LiveCaption — Trascrizione vocale live gratuita" },
      { name: "description", content: "Trascrizione in tempo reale nel browser, gratuita, con voci e export .txt." },
      { property: "og:title", content: "LiveCaption — Trascrizione vocale live" },
      { property: "og:description", content: "Trascrizione in tempo reale nel browser, gratuita, con voci e export .txt." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

const LANGS = [
  ["it-IT", "Italiano (Italia)"], ["en-US", "English (US)"], ["en-GB", "English (UK)"],
  ["es-ES", "Español (España)"], ["fr-FR", "Français (France)"], ["de-DE", "Deutsch (Deutschland)"],
  ["pt-BR", "Português (Brasil)"], ["nl-NL", "Nederlands"], ["pl-PL", "Polski"], ["ja-JP", "日本語"], ["zh-CN", "中文"],
] as const;

type Seg = { text: string; at: number };
type Status = "idle" | "listening" | "denied" | "unsupported" | "error";

const CHUNK_MS = 10000;

const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

function Index() {
  const [lang, setLang] = useState("it-IT");
  const [status, setStatus] = useState<Status>("idle");
  const [segs, setSegs] = useState<Seg[]>([]);
  const [interim, setInterim] = useState("");
  // Anteprima del browser: solo visiva, mai copiata né esportata.
  const [live, setLive] = useState("");
  const [pendingPrev, setPendingPrev] = useState<Record<number, string>>({});
  const liveFinalRef = useRef("");
  const liveInterimRef = useRef("");
  const srRef = useRef<{ stop: () => void; abort: () => void } | null>(null);
  const chunkIdRef = useRef(0);
  const [size, setSize] = useState(32);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState<number[]>(Array(9).fill(0));
  const [toast, setToast] = useState("");
  const [usage, setUsage] = useState(0);
  const [usageTip, setUsageTip] = useState("");
  const reqRef = useRef<ReqQuota | undefined>(undefined);
  const logRef = useRef<UsageLog>([]);

  const refreshUsage = () => {
    const now = Date.now(); const q = reqRef.current;
    setUsage(usageRatio(logRef.current, now, q));
    setUsageTip(quotaFresh(q, now)
      ? `Consumo globale del piano gratuito: ${q.limit - q.remaining}/${q.limit} richieste oggi`
      : "Consumo stimato da questo browser (il dato globale arriva dalla prossima trascrizione)");
  };
  useEffect(() => {
    try { logRef.current = JSON.parse(localStorage.getItem("lc-usage") ?? "[]"); } catch { logRef.current = []; }
    try { reqRef.current = JSON.parse(localStorage.getItem("lc-quota") ?? "null") ?? undefined; } catch { reqRef.current = undefined; }
    refreshUsage();
    const id = setInterval(refreshUsage, 60_000);
    return () => clearInterval(id);
  }, []);
  const recordUsage = (sec: number, req: ReqQuota, limited: boolean) => {
    const now = Date.now();
    logRef.current = [...logRef.current.filter((e) => now - e.t < 86400_000), { t: now, sec }];
    localStorage.setItem("lc-usage", JSON.stringify(logRef.current));
    if (req.limit > 0) reqRef.current = req;
    if (limited) reqRef.current = { limit: 1, remaining: 0, resetAt: Math.max(req.resetAt, now + 60_000) };
    if (reqRef.current) localStorage.setItem("lc-quota", JSON.stringify(reqRef.current));
    refreshUsage();
  };

  const transcribe = transcribeChunk;
  const recRef = useRef<MediaRecorder | null>(null);
  const wantRef = useRef(false);
  const langRef = useRef("it-IT");
  const peakRef = useRef(0);
  const lastLoudRef = useRef(0);
  // Pause sentite dal microfono nel pezzo in corso (secondi dall'inizio del pezzo).
  const quietSinceRef = useRef(0);
  const chunkStartRef = useRef(0);
  const pausesRef = useRef<[number, number][]>([]);
  const prevSilentRef = useRef(true);
  const pendingRef = useRef(0);
  const startRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef(0);
  const sampleRef = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices) setStatus("unsupported");
  }, []);

  useEffect(() => {
    if (status !== "listening") return;
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - startRef.current) / 1000)), 500);
    const onVis = () => { ctxRef.current?.resume().catch(() => {}); };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [status]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [segs, interim, size, live, pendingPrev]);

  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(""), 1800); };

  const stopMeter = () => {
    cancelAnimationFrame(rafRef.current);
    bgClear(sampleRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    ctxRef.current?.close().catch(() => {});
    streamRef.current = null; ctxRef.current = null;
    setLevel(Array(9).fill(0));
  };

  const startMeter = (stream: MediaStream) => {
    const ctx = new AudioContext();
    const an = ctx.createAnalyser(); an.fftSize = 64;
    ctx.createMediaStreamSource(stream).connect(an);
    ctxRef.current = ctx;
    const data = new Uint8Array(an.frequencyBinCount);
    // Il volume che decide l'invio non dipende dal disegno, fermo in secondo piano.
    sampleRef.current = bgInterval(() => {
      an.getByteFrequencyData(data);
      const lv = Array.from({ length: 9 }, (_, i) => (data[i + 1] ?? 0) / 255);
      const peak = Math.max(...lv);
      peakRef.current = Math.max(peakRef.current, peak);
      const now = Date.now();
      if (peak > 0.25) {
        const q = quietSinceRef.current;
        if (q && now - q >= 300) pausesRef.current.push([(q - chunkStartRef.current) / 1000, (now - chunkStartRef.current) / 1000]);
        quietSinceRef.current = 0; lastLoudRef.current = now;
      } else if (!quietSinceRef.current) quietSinceRef.current = now;
    }, 50);
    const loop = () => {
      setLevel(Array.from({ length: 9 }, (_, i) => (data[i + 1] ?? 0) / 255));
      rafRef.current = requestAnimationFrame(loop);
    };
    loop();
  };

  const addLines = (r: { text: string; parts: { text: string; start: number; end: number }[] }, at: number, gapMs: number, pauses: [number, number][]) => {
    const pieces = r.parts.length ? piecesFromParts(r.parts, pauses, gapMs, at) : [{ text: r.text, gapMs, at }];
    setSegs((prev) => appendPieces(prev, pieces));
  };

  const startPreview = () => {
    const w = window as unknown as Record<string, unknown>;
    const SR = (w["SpeechRecognition"] ?? w["webkitSpeechRecognition"]) as (new () => any) | undefined;
    if (!SR) return;
    const sr = new SR();
    sr.continuous = true; sr.interimResults = true; sr.lang = langRef.current;
    sr.onresult = (e: any) => {
      let tmp = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) liveFinalRef.current += ` ${t}`; else tmp += t;
      }
      liveInterimRef.current = tmp;
      setLive(`${liveFinalRef.current} ${tmp}`.trim());
    };
    sr.onerror = () => {};
    sr.onend = () => { if (wantRef.current && srRef.current === sr) { try { sr.start(); } catch { /* ignore */ } } };
    srRef.current = sr;
    try { sr.start(); } catch { srRef.current = null; }
  };
  const takePreview = () => {
    const t = `${liveFinalRef.current} ${liveInterimRef.current}`.trim();
    liveFinalRef.current = ""; liveInterimRef.current = ""; setLive("");
    return t;
  };

  const sendChunk = async (blob: Blob, at: number, gapMs: number, pauses: [number, number][], id: number) => {
    pendingRef.current++; setInterim("…");
    try {
      const buf = new Uint8Array(await blob.arrayBuffer());
      let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      const r = await transcribe({ data: { audio: btoa(bin), mime: blob.type, lang: langRef.current.slice(0, 2) } });
      recordUsage(CHUNK_MS / 1000, r.req, r.limited);
      if (r.error) flash(r.error); else addLines(r, at, gapMs, pauses);
    } catch { flash("Errore di trascrizione"); }
    finally {
      pendingRef.current--; if (!pendingRef.current) setInterim("");
      setPendingPrev((p) => { const n = { ...p }; delete n[id]; return n; });
    }
  };

  const recordChunk = (stream: MediaStream) => {
    if (!wantRef.current) return;
    const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const parts: Blob[] = []; const at = Math.floor((Date.now() - startRef.current) / 1000);
    peakRef.current = 0; pausesRef.current = []; chunkStartRef.current = Date.now();
    const gapMs = prevSilentRef.current ? LONG_PAUSE_MS : Date.now() - lastLoudRef.current;
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    rec.onstop = () => {
      const loud = peakRef.current > 0.25;
      const pauses = pausesRef.current;
      prevSilentRef.current = !loud;
      const id = ++chunkIdRef.current;
      const prev = takePreview();
      if (parts.length && loud) {
        if (prev) setPendingPrev((p) => ({ ...p, [id]: prev }));
        void sendChunk(new Blob(parts, { type: rec.mimeType }), at, gapMs, pauses, id);
      }
      if (wantRef.current) recordChunk(stream);
    };
    recRef.current = rec; rec.start();
    bgTimeout(() => rec.state === "recording" && rec.stop(), CHUNK_MS);
  };

  const start = async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream; startMeter(stream);
    } catch { setStatus("denied"); return; }
    if (segs.length === 0) startRef.current = Date.now();
    else startRef.current = Date.now() - elapsed * 1000;
    wantRef.current = true; prevSilentRef.current = true;
    try { recordChunk(stream); setStatus("listening"); startPreview(); } catch { setStatus("error"); }
  };

  const stop = () => {
    wantRef.current = false; if (recRef.current?.state === "recording") recRef.current.stop();
    stopMeter(); setStatus("idle");
    const sr = srRef.current; srRef.current = null; try { sr?.stop(); } catch { /* ignore */ }
  };

  const changeLang = (l: string) => { setLang(l); langRef.current = l; };

  const toText = () => segs.map((s) => `- ${s.text}`).join("\n");

  const copy = async () => { if (!segs.length) return; await navigator.clipboard.writeText(toText()); flash("Copiato negli appunti"); };
  const clear = () => { if (!segs.length && !interim) return; if (!confirm("Cancellare tutta la trascrizione?")) return; setSegs([]); setInterim(""); takePreview(); setPendingPrev({}); setElapsed(0); startRef.current = Date.now(); };
  const exportTxt = () => {
    if (!segs.length) return;
    const d = new Date();
    const head = `LiveCaption — ${d.toLocaleString("it-IT")} — ${LANGS.find((x) => x[0] === lang)?.[1]} — durata ${fmt(elapsed)}\n\n`;
    const blob = new Blob([head + toText() + "\n"], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `trascrizione-${d.toISOString().slice(0, 16).replace(/[:T]/g, "-")}.txt`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  };

  const listening = status === "listening";
  const preview = [...Object.keys(pendingPrev).map(Number).sort((a, b) => a - b).map((k) => pendingPrev[k]), live].filter(Boolean).join(" ");
  const empty = !segs.length && !interim && !preview;
  const tail = (preview || interim || listening) ? (
    <span aria-label={interim ? "Trascrizione in elaborazione" : "In ascolto"}>
      {preview && <span className="ml-2 italic text-foreground/35" data-testid="anteprima">{preview}</span>}
      {interim && !preview && <span className="ml-2 text-foreground">{interim}</span>}
      {listening && <span className="caret ml-0.5 inline-block w-[2px] bg-primary align-[-0.15em]" style={{ height: "1em" }} />}
    </span>
  ) : null;
  const btn = "inline-flex h-10 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground transition hover:bg-accent disabled:opacity-40 disabled:pointer-events-none";

  return (
    <div className="flex h-screen flex-col gap-3 bg-background p-4 font-sans text-foreground md:p-7">
      <header className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 md:px-5">
        <h1 className="text-lg font-semibold tracking-tight md:text-xl">Live<span className="text-primary">Caption</span></h1>
        <div className="flex items-center gap-3 md:gap-5">
          <label className="relative">
            <span className="sr-only">Lingua</span>
            <select value={lang} onChange={(e) => changeLang(e.target.value)}
              className="h-9 appearance-none rounded-full border border-border bg-secondary pl-4 pr-9 text-sm font-medium text-foreground outline-none focus:ring-2 focus:ring-ring">
              {LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-muted-foreground" />
          </label>
          <div className="hidden h-7 items-center gap-[3px] sm:flex" aria-label={listening ? "Audio in ascolto" : "Microfono spento"}>
            {level.map((v, i) => (
              <span key={i} className={`w-[3px] rounded-full transition-[height] duration-75 ${listening ? "bg-primary" : "bg-muted-foreground/40"}`}
                style={{ height: `${Math.max(4, Math.min(28, 4 + v * 30))}px` }} />
            ))}
          </div>
          <div className="hidden items-center gap-2 md:flex" title={usageTip}>
            <span className="text-xs text-muted-foreground">Consumo</span>
            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-secondary">
              <div className={`h-full rounded-full ${usage >= 0.9 ? "bg-destructive" : usage >= 0.7 ? "bg-yellow-500" : "bg-primary"}`} style={{ width: `${Math.max(2, usage * 100)}%` }} />
            </div>
            <span className={`w-9 text-xs tabular-nums ${usage >= 0.9 ? "text-destructive" : "text-muted-foreground"}`}>{Math.round(usage * 100)}%</span>
          </div>
          <span className="w-12 text-right text-sm font-semibold tabular-nums">{fmt(elapsed)}</span>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col rounded-2xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4">
          <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Trascrizione</span>
        </div>
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-5 pb-10 pt-6">
          <div className="mx-auto max-w-4xl" style={{ fontSize: size, lineHeight: 1.4 }}>
            {empty ? (
              <div className="flex h-full flex-col items-center justify-center pt-[12vh] text-center text-base text-muted-foreground">
                {status === "unsupported" ? (
                  <p className="max-w-md">Questo browser non supporta il riconoscimento vocale. Usa Chrome, Edge o Safari aggiornati.</p>
                ) : status === "denied" ? (
                  <p className="max-w-md">Accesso al microfono negato. Consentilo dall'icona del lucchetto nella barra degli indirizzi, poi premi di nuovo il microfono.</p>
                ) : listening ? (
                  <p>In ascolto… inizia a parlare.</p>
                ) : (
                  <><Mic className="mb-3 h-8 w-8" /><p>Premi «Avvia ascolto» per iniziare la trascrizione.</p><p className="mt-1 text-sm">Il testo compare mentre parli e va a capo dopo una pausa.</p></>
                )}
              </div>
            ) : (
              <>
                {segs.map((s, i) => (
                  <p key={i} className="mb-5 text-foreground/55">
                    <span className="mr-2 text-primary/70">-</span>
                    {s.text}
                    {i === segs.length - 1 && tail}
                  </p>
                ))}
                {!segs.length && (preview || interim || listening) && (
                  <p className="mb-5"><span className="mr-2 text-primary/70">-</span>{tail}</p>
                )}
              </>
            )}
          </div>
        </div>
      </main>

      <footer className="flex justify-center pb-1">
        <div className="flex flex-wrap items-center justify-center gap-2 rounded-full border border-border bg-card p-1.5">
          <button onClick={listening ? stop : start} disabled={status === "unsupported"}
            className={`inline-flex h-10 items-center gap-2 rounded-full px-5 text-sm font-semibold transition disabled:opacity-40 ${listening ? "bg-primary text-primary-foreground shadow-[0_0_24px_-4px_var(--primary)]" : "bg-foreground text-background hover:opacity-90"}`}>
            {listening ? <><span className="h-2 w-2 animate-pulse rounded-full bg-primary-foreground" />Ascolto attivo</> : <><Mic className="h-4 w-4" />Avvia ascolto</>}
          </button>
          <div className="inline-flex h-10 items-center rounded-full border border-border bg-card text-sm font-medium">
            <button onClick={() => setSize(Math.max(18, size - 4))} className="h-full rounded-l-full px-3 hover:bg-accent" aria-label="Riduci testo">A-</button>
            <span className="text-muted-foreground">/</span>
            <button onClick={() => setSize(Math.min(72, size + 4))} className="h-full rounded-r-full px-3 hover:bg-accent" aria-label="Ingrandisci testo">A+</button>
          </div>
          <button onClick={clear} disabled={empty} className={btn} aria-label="Cancella"><Trash2 className="h-4 w-4" /></button>
          <button onClick={copy} disabled={!segs.length} className={btn} aria-label="Copia"><Copy className="h-4 w-4" /></button>
          <button onClick={exportTxt} disabled={!segs.length} className={btn}><Download className="h-4 w-4" />Esporta .TXT</button>
        </div>
      </footer>
      {toast && <div className="fixed bottom-24 left-1/2 -translate-x-1/2 rounded-full bg-popover px-4 py-2 text-sm text-popover-foreground shadow-lg">{toast}</div>}
    </div>
  );
}
