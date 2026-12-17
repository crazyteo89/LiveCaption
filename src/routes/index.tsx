import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { ArrowDown, BookA, Check, Copy, Download, Merge, Mic, Pencil, Plus, Trash2, ChevronDown, Upload, Users, X } from "lucide-react";
import { transcribeChunk } from "@/lib/transcribe.functions";
import { appendPieces, dropOverlap, pauseDetector, piecesFromParts, LONG_PAUSE_MS, type Piece } from "@/lib/line-break";
import { usageDetail, type ReqQuota, type UsageDetail, type UsageLog } from "@/lib/usage";
import { bgClear, bgInterval, bgTimeout } from "@/lib/bg-timer";
import { assignVoice, forgetSpeaker, mergeVoices, moveSpeaker, removeVoice, transcriptText, voiceIds, voiceName, type Voices } from "@/lib/speakers";
import { activeGroup, carryVoices, emptyGroup, groupName, GROUPS_KEY, parseBackup, parseGroups, remapSpeakers, removeGroup, renameGroup, serializeBackup, serializeGroups, storeActive, type VoiceGroups } from "@/lib/voice-groups";
import { embedParts, loadVoiceModel } from "@/lib/voice-embed";
import { nextFollow } from "@/lib/follow-scroll";
import { fittingTerms, GLOSSARY_KEY, parseTerms, PROMPT_MAX_TOKENS, promptTokens } from "@/lib/glossary";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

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

type Seg = { text: string; at: number; speaker?: number };
type Status = "idle" | "listening" | "denied" | "unsupported" | "error";

const CHUNK_MS = 10000;
// Ogni pezzo dura 1 s in più e si sovrappone al successivo: nessuna parola tagliata al confine.
const OVERLAP_MS = 1000;

type Chunk = { start: number; peak: number; pauses: [number, number][] };

const SPEAKER_CLS = [
  "text-speaker-1", "text-speaker-2", "text-speaker-3", "text-speaker-4", "text-speaker-5",
  "text-speaker-6", "text-speaker-7", "text-speaker-8", "text-speaker-9", "text-speaker-10",
];
const noVoices = (): Voices => ({ centroids: [], counts: [] });
// Voci salvate prima dei gruppi: lette una volta e passate nel gruppo «Generale».
const VOICES_KEY = "lc-voci-salvate";

const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
const pct = (v: number) => `${Math.round(v * 100)}%`;
// Tooltip del consumo: finestre mobili, nessun reset a mezzanotte.
const usageTitle = (u: UsageDetail) => {
  const head = `Ultima ora ${pct(u.hour)} · ultime 24 ore ${pct(u.day)} · richieste ${pct(u.requests)} (finestre mobili, scende man mano).`;
  if (u.clearAt === null) return `${head} Nessun consumo nelle ultime 24 ore`;
  const at = new Date(u.clearAt);
  const time = at.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
  return `${head} Torna a zero ${at.toDateString() === new Date().toDateString() ? "" : "domani "}alle ${time}`;
};

function Index() {
  const [lang, setLang] = useState("it-IT");
  const [status, setStatus] = useState<Status>("idle");
  const [segs, setSegs] = useState<Seg[]>([]);
  // Righe aggiornate anche dentro le funzioni asincrone (caricamento backup).
  const segsRef = useRef(segs);
  segsRef.current = segs;
  const [interim, setInterim] = useState("");
  // Anteprima del browser: solo visiva, mai copiata né esportata.
  const [live, setLive] = useState("");
  const [pendingPrev, setPendingPrev] = useState<Record<number, string>>({});
  const liveFinalRef = useRef("");
  const liveInterimRef = useRef("");
  const srRef = useRef<{ stop: () => void; abort: () => void } | null>(null);
  const chunkIdRef = useRef(0);
  const [size, setSize] = useState(18);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState<number[]>(Array(9).fill(0));
  const [toast, setToast] = useState("");
  const [usageInfo, setUsageInfo] = useState<UsageDetail>({ hour: 0, day: 0, requests: 0, ratio: 0, clearAt: null });
  const usage = usageInfo.ratio;
  const reqRef = useRef<ReqQuota | undefined>(undefined);
  const logRef = useRef<UsageLog>([]);
  // Voci: impronta della voce per pezzo, raggruppata in interlocutori (solo nel browser).
  const [voicesOn, setVoicesOn] = useState(false);
  const [activeVoices, setActiveVoices] = useState<number[]>([]);
  const voiceCount = activeVoices.length;
  const voicesOnRef = useRef(false);
  const voicesRef = useRef<Voices>(noVoices());
  // Nomi dati alle voci dalla legenda: salvati con le impronte.
  const [names, setNames] = useState<string[]>([]);
  const namesRef = useRef<string[]>([]);
  const voicesFileRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<number | null>(null);
  // Voce da unire a un'altra: apre la scelta della voce che resta.
  const [merging, setMerging] = useState<number | null>(null);
  // Gruppi di voci, uno per gruppo di call: voicesRef e namesRef sono quelle del gruppo attivo.
  const groupsRef = useRef<VoiceGroups>(parseGroups(null, null));
  const [groups, setGroups] = useState<VoiceGroups>(groupsRef.current);
  // Nome del gruppo nuovo o da rinominare: apre il dialog.
  const [groupDraft, setGroupDraft] = useState<{ id: string | null; name: string } | null>(null);
  const [clearing, setClearing] = useState(false);
  const cancelEditRef = useRef(false);
  // Glossario: termini passati a Groq come prompt, salvati nel browser.
  const [glossary, setGlossary] = useState("");
  const [glossaryDraft, setGlossaryDraft] = useState<string | null>(null);
  const termsRef = useRef<string[]>([]);

  const refreshUsage = () => setUsageInfo(usageDetail(logRef.current, Date.now(), reqRef.current));
  useEffect(() => {
    try { logRef.current = JSON.parse(localStorage.getItem("lc-usage") ?? "[]"); } catch { logRef.current = []; }
    // Voci attive di default, salvo che l'utente le abbia spente.
    if (localStorage.getItem("lc-voci") !== "0") toggleVoices(true);
    // Gruppi e voci riconosciute negli avvii precedenti.
    try {
      const saved = parseGroups(localStorage.getItem(GROUPS_KEY), localStorage.getItem(VOICES_KEY));
      const g = activeGroup(saved);
      groupsRef.current = saved; setGroups(saved);
      voicesRef.current = g.voices; namesRef.current = g.names;
      setActiveVoices(voiceIds(g.voices)); setNames(g.names);
    } catch { /* ignore */ }
    try { const g = localStorage.getItem(GLOSSARY_KEY) ?? ""; setGlossary(g); termsRef.current = parseTerms(g); } catch { /* ignore */ }
    refreshUsage();
    const id = setInterval(refreshUsage, 60_000);
    return () => clearInterval(id);
  }, []);
  const storeVoices = () => {
    groupsRef.current = storeActive(groupsRef.current, voicesRef.current, namesRef.current);
    try { localStorage.setItem(GROUPS_KEY, serializeGroups(groupsRef.current)); localStorage.removeItem(VOICES_KEY); } catch { /* ignore */ }
  };
  useEffect(() => { namesRef.current = names; storeVoices(); }, [names]);
  const recordUsage = (sec: number, req: { limit: number; remaining: number }, limited: boolean) => {
    const now = Date.now();
    logRef.current = [...logRef.current.filter((e) => now - e.t < 86400_000), { t: now, sec }];
    localStorage.setItem("lc-usage", JSON.stringify(logRef.current));
    if (req.limit > 0) reqRef.current = { ...req, at: now };
    if (limited) reqRef.current = { limit: 1, remaining: 0, at: now };
    refreshUsage();
  };

  const transcribe = transcribeChunk;
  const recsRef = useRef(new Set<MediaRecorder>());
  const wantRef = useRef(false);
  const langRef = useRef("it-IT");
  const lastLoudRef = useRef(0);
  // Pezzi in registrazione (due insieme durante la sovrapposizione), con volume e pause sentite.
  const pauseRef = useRef(pauseDetector());
  const activeRef = useRef(new Set<Chunk>());
  // I risultati si applicano in ordine di pezzo, anche se Groq risponde in disordine.
  const resultsRef = useRef(new Map<number, { pieces: Piece[]; quietMs: number } | null>());
  const nextApplyRef = useRef(1);
  const prevSpeechRef = useRef(false);
  const pendingRef = useRef(0);
  const startRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef(0);
  const sampleRef = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Segue il testo nuovo solo finché l'utente resta in fondo.
  const followRef = useRef(true);
  const lastTopRef = useRef(0);
  const [follow, setFollow] = useState(true);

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
    if (el && followRef.current) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [segs, interim, size, live, pendingPrev]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const f = nextFollow(followRef.current, el.scrollTop, lastTopRef.current, el.scrollHeight, el.clientHeight);
    lastTopRef.current = el.scrollTop;
    if (f !== followRef.current) { followRef.current = f; setFollow(f); }
  };
  const toBottom = () => {
    followRef.current = true; setFollow(true);
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  };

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
    pauseRef.current = pauseDetector();
    const data = new Uint8Array(an.frequencyBinCount);
    // Il volume che decide l'invio non dipende dal disegno, fermo in secondo piano.
    sampleRef.current = bgInterval(() => {
      an.getByteFrequencyData(data);
      const lv = Array.from({ length: 9 }, (_, i) => (data[i + 1] ?? 0) / 255);
      const peak = Math.max(...lv);
      const now = Date.now();
      activeRef.current.forEach((c) => { c.peak = Math.max(c.peak, peak); });
      const { loud, pause } = pauseRef.current(peak, now);
      if (pause) activeRef.current.forEach((c) => c.pauses.push([(pause[0] - c.start) / 1000, (now - c.start) / 1000]));
      if (loud) lastLoudRef.current = now;
    }, 50);
    const loop = () => {
      setLevel(Array.from({ length: 9 }, (_, i) => (data[i + 1] ?? 0) / 255));
      rafRef.current = requestAnimationFrame(loop);
    };
    loop();
  };

  const flushResults = () => {
    const map = resultsRef.current;
    while (map.has(nextApplyRef.current)) {
      const r = map.get(nextApplyRef.current); map.delete(nextApplyRef.current); nextApplyRef.current++;
      if (!r) { prevSpeechRef.current = false; continue; }
      const contiguous = prevSpeechRef.current;
      const pieces = r.pieces.map((p, i) => (i === 0 ? { ...p, gapMs: contiguous ? r.quietMs : LONG_PAUSE_MS } : p));
      setSegs((prev) => appendPieces(prev, contiguous ? dropOverlap(prev[prev.length - 1]?.text ?? "", pieces) : pieces));
      prevSpeechRef.current = true;
    }
  };
  const setResult = (id: number, r: { pieces: Piece[]; quietMs: number } | null) => {
    resultsRef.current.set(id, r); flushResults();
  };

  const startPreview = () => {
    const w = window as unknown as Record<string, unknown>;
    const SR = (w["SpeechRecognition"] ?? w["webkitSpeechRecognition"]) as (new () => any) | undefined;
    if (!SR) return;
    const sr = new SR();
    sr.continuous = true; sr.interimResults = true; sr.lang = langRef.current;
    sr.onresult = (e: any) => {
      // Dopo lo stop il pezzo finale è già partito per Groq: i risultati tardivi non restano a schermo.
      if (srRef.current !== sr) return;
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

  // Ultima valvola: se Groq non risponde nemmeno col turbo, il blocco usa il testo del riconoscimento del browser.
  const fromBrowser = (text: string, error: string, at: number, quietMs: number) => {
    if (!text) { flash(error); return null; }
    flash("Groq non disponibile: testo dal riconoscimento del browser");
    return { pieces: [{ text, gapMs: 0, at }], quietMs };
  };

  const toggleVoices = (on: boolean) => {
    setVoicesOn(on); voicesOnRef.current = on;
    try { localStorage.setItem("lc-voci", on ? "1" : "0"); } catch { /* ignore */ }
    if (!on) return;
    flash("Carico il riconoscimento delle voci…");
    loadVoiceModel().then(() => flash("Voci pronte")).catch(() => { flash("Riconoscimento delle voci non disponibile"); setVoicesOn(false); voicesOnRef.current = false; });
  };

  // Assegna un interlocutore a ogni pezzo; se il modello non va, il testo arriva lo stesso senza colori.
  const withVoices = async (blob: Blob, parts: { start: number; end: number }[], pieces: Piece[]) => {
    if (!voicesOnRef.current || pieces.length !== parts.length) return pieces;
    try {
      const embs = await embedParts(blob, parts);
      const out = pieces.map((p, i) => {
        const e = embs[i], part = parts[i];
        if (!e || !part) return p;
        const r = assignVoice(voicesRef.current, e, part.end - part.start);
        voicesRef.current = r.voices;
        return { ...p, speaker: r.id };
      });
      setActiveVoices(voiceIds(voicesRef.current)); storeVoices();
      return out;
    } catch { return pieces; }
  };

  const sendChunk = async (blob: Blob, at: number, quietMs: number, pauses: [number, number][], id: number, browserText: string) => {
    let result: { pieces: Piece[]; quietMs: number } | null = null;
    pendingRef.current++; setInterim("…");
    try {
      const buf = new Uint8Array(await blob.arrayBuffer());
      let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      const r = await transcribe({ data: { audio: btoa(bin), mime: blob.type, lang: langRef.current.slice(0, 2), terms: termsRef.current } });
      recordUsage((CHUNK_MS + OVERLAP_MS) / 1000, r.req, r.limited);
      if (r.error) result = fromBrowser(browserText, r.error, at, quietMs);
      else result = { pieces: r.parts.length ? await withVoices(blob, r.parts, piecesFromParts(r.parts, pauses, 0, at)) : [{ text: r.text, gapMs: 0, at }], quietMs };
    } catch { result = fromBrowser(browserText, "Errore di trascrizione", at, quietMs); }
    finally {
      setResult(id, result);
      pendingRef.current--; if (!pendingRef.current) setInterim("");
      setPendingPrev((p) => { const n = { ...p }; delete n[id]; return n; });
    }
  };

  const recordChunk = (stream: MediaStream) => {
    // Il timer del pezzo precedente non deve ripartire su un microfono già chiuso.
    if (!wantRef.current || streamRef.current !== stream) return;
    const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const parts: Blob[] = []; const at = Math.floor((Date.now() - startRef.current) / 1000);
    const chunk: Chunk = { start: Date.now(), peak: 0, pauses: [] };
    const id = ++chunkIdRef.current;
    const quietMs = Date.now() - lastLoudRef.current;
    activeRef.current.add(chunk);
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    rec.onstop = () => {
      activeRef.current.delete(chunk); recsRef.current.delete(rec);
      const prev = takePreview();
      if (parts.length && chunk.peak > 0.25) {
        if (prev) setPendingPrev((p) => ({ ...p, [id]: prev }));
        void sendChunk(new Blob(parts, { type: rec.mimeType }), at, quietMs, chunk.pauses, id, prev);
      } else setResult(id, null);
    };
    recsRef.current.add(rec); rec.start();
    bgTimeout(() => recordChunk(stream), CHUNK_MS);
    bgTimeout(() => rec.state === "recording" && rec.stop(), CHUNK_MS + OVERLAP_MS);
  };

  const start = async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream; startMeter(stream);
    } catch { setStatus("denied"); return; }
    if (segs.length === 0) startRef.current = Date.now();
    else startRef.current = Date.now() - elapsed * 1000;
    wantRef.current = true; prevSpeechRef.current = false;
    try { recordChunk(stream); setStatus("listening"); startPreview(); } catch { setStatus("error"); }
  };

  const stop = () => {
    wantRef.current = false; recsRef.current.forEach((r) => r.state === "recording" && r.stop());
    stopMeter(); setStatus("idle");
    const sr = srRef.current; srRef.current = null; try { sr?.abort(); } catch { /* ignore */ }
  };

  const changeLang = (l: string) => { setLang(l); langRef.current = l; };
  // Vale dal prossimo pezzo, anche durante l'ascolto.
  const saveGlossary = (text: string) => {
    setGlossary(text); termsRef.current = parseTerms(text); setGlossaryDraft(null);
    try { localStorage.setItem(GLOSSARY_KEY, text); } catch { /* ignore */ }
  };

  const toText = () => transcriptText(segs, voiceCount, names);

  const copy = async () => { if (!segs.length) return; await navigator.clipboard.writeText(toText()); flash("Copiato negli appunti"); };
  // Svuota il testo; con keepVoices restano impronte e nomi, così le voci vengono riconosciute ancora.
  const clear = (keepVoices: boolean) => {
    setSegs([]); setInterim(""); takePreview(); setPendingPrev({});
    if (!keepVoices) {
      voicesRef.current = noVoices(); namesRef.current = []; setActiveVoices([]); setNames([]); setEditing(null);
      storeVoices();
    }
    setElapsed(0); startRef.current = Date.now(); followRef.current = true; setFollow(true);
  };
  const exportTxt = () => {
    if (!segs.length) return;
    const d = new Date();
    const head = `LiveCaption — ${d.toLocaleString("it-IT")} — ${LANGS.find((x) => x[0] === lang)?.[1]} — durata ${fmt(elapsed)}\n\n`;
    const blob = new Blob([head + toText() + "\n"], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `trascrizione-${d.toISOString().slice(0, 16).replace(/[:T]/g, "-")}.txt`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  };

  // Libera lo slot: le frasi della voce, anche quelle ancora in coda, diventano sconosciute.
  const deleteVoice = (i: number) => {
    if (!confirm(`Cancellare «${voiceName(i, names)}»? Le sue frasi tornano grigie e lo slot si libera.`)) return;
    voicesRef.current = removeVoice(voicesRef.current, i); setActiveVoices(voiceIds(voicesRef.current));
    setSegs((prev) => forgetSpeaker(prev, i));
    resultsRef.current.forEach((r, k) => { if (r) resultsRef.current.set(k, { ...r, pieces: forgetSpeaker(r.pieces, i) }); });
    setNames((n) => { const next = [...n]; next[i] = ""; return next; });
    if (editing === i) setEditing(null);
  };

  // Stessa persona riconosciuta due volte: le frasi, anche in coda, prendono il colore della voce che resta.
  const mergeVoice = (from: number, into: number) => {
    const kept = names[into] || names[from] || "";
    voicesRef.current = mergeVoices(voicesRef.current, from, into); setActiveVoices(voiceIds(voicesRef.current));
    setSegs((prev) => moveSpeaker(prev, from, into));
    resultsRef.current.forEach((r, k) => { if (r) resultsRef.current.set(k, { ...r, pieces: moveSpeaker(r.pieces, from, into) }); });
    setNames((n) => { const next = [...n]; next[into] = kept; next[from] = ""; return next; });
    setMerging(null); setEditing(null);
    flash(`Voci unite in «${kept || voiceName(into)}»`);
  };

  // Entra nel gruppo attivo di `next`: le voci del testo vengono copiate lì, così le righe restano colorate.
  const enterGroup = (next: VoiceGroups) => {
    const used = new Set<number>();
    const collect = (l: { speaker?: number }) => { if (l.speaker !== undefined && l.speaker >= 0) used.add(l.speaker); };
    segsRef.current.forEach(collect);
    resultsRef.current.forEach((r) => r?.pieces.forEach(collect));
    const r = carryVoices({ voices: voicesRef.current, names: namesRef.current }, activeGroup(next), [...used]);
    groupsRef.current = next;
    voicesRef.current = r.voices; namesRef.current = r.names;
    setActiveVoices(voiceIds(r.voices)); setNames(r.names); setEditing(null); setMerging(null);
    setSegs((prev) => remapSpeakers(prev, r.map));
    resultsRef.current.forEach((x, k) => { if (x) resultsRef.current.set(k, { ...x, pieces: remapSpeakers(x.pieces, r.map) }); });
    storeVoices(); setGroups(groupsRef.current);
  };
  const switchGroup = (id: string) => {
    if (id === groupsRef.current.active) return;
    storeVoices();
    enterGroup({ ...groupsRef.current, active: id });
    flash(`Gruppo «${groupName(groupsRef.current, id)}»`);
  };
  // Senza id crea un gruppo e lo rende attivo, altrimenti lo rinomina.
  const saveGroup = (id: string | null, name: string) => {
    setGroupDraft(null);
    if (id) {
      groupsRef.current = renameGroup(groupsRef.current, id, name); setGroups(groupsRef.current); storeVoices();
      return;
    }
    const g = emptyGroup(name.trim());
    storeVoices();
    enterGroup({ active: g.id, groups: [...groupsRef.current.groups, g] });
    flash(`Gruppo «${groupName(groupsRef.current, g.id)}» creato`);
  };

  // Cancella il gruppo attivo: si passa al primo rimasto, portandoci le voci del testo come in un cambio.
  const deleteGroup = () => {
    const id = groupsRef.current.active;
    if (groupsRef.current.groups.length < 2) return;
    if (!confirm(`Eliminare il gruppo «${groupName(groupsRef.current, id)}» e le sue voci? Il testo resta.`)) return;
    const name = groupName(groupsRef.current, id);
    enterGroup(removeGroup(groupsRef.current, id));
    flash(`Gruppo «${name}» eliminato`);
  };

  const downloadBackup = () => {
    storeVoices();
    const blob = new Blob([serializeBackup(groupsRef.current, glossary)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `livecaption-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
    flash("Backup scaricato");
  };

  // I gruppi del file sostituiscono gli attuali; un backup di prima dei gruppi si aggiunge come gruppo nuovo.
  // In entrambi i casi le voci del testo passano nel gruppo attivo. Il glossario solo se c'è.
  const loadBackup = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget; const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const loaded = parseBackup(await file.text());
    if (!loaded) { flash("File di backup non valido"); return; }
    const first = loaded.groups[0];
    if (first) {
      storeVoices();
      const hadVoices = groupsRef.current.groups.some((g) => voiceIds(g.voices).length);
      if (loaded.active) {
        if (hadVoices && !confirm("Sostituire tutti i gruppi di voci con quelli del file?")) return;
        // Il gruppo in uso è già fuori dai gruppi del file: le voci del testo si leggono da voicesRef.
        enterGroup({ active: loaded.active, groups: loaded.groups });
      } else enterGroup({ active: first.id, groups: [...groupsRef.current.groups, first] });
    }
    if (loaded.glossary.trim()) saveGlossary(loaded.glossary);
    flash("Backup caricato");
  };

  const saveName = (i: number, value: string) => {
    if (!cancelEditRef.current) setNames((n) => { const next = [...n]; next[i] = value.trim(); return next; });
    cancelEditRef.current = false; setEditing(null);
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
  const draftTerms = parseTerms(glossaryDraft ?? "");
  const draftLang = lang.slice(0, 2);
  const draftTokens = promptTokens(draftLang, draftTerms);
  const draftLeft = draftTerms.length - fittingTerms(draftLang, draftTerms).length;
  const iconChip = "inline-flex h-7 w-7 items-center justify-center rounded-full border border-border bg-secondary text-muted-foreground transition hover:bg-accent hover:text-foreground disabled:opacity-40 disabled:pointer-events-none";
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
          <div className="hidden items-center gap-2 md:flex" title={usageTitle(usageInfo)}>
            <span className="text-xs text-muted-foreground">Consumo</span>
            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-secondary">
              <div className={`h-full rounded-full ${usage >= 0.9 ? "bg-destructive" : usage >= 0.7 ? "bg-yellow-500" : "bg-primary"}`} style={{ width: `${Math.max(2, usage * 100)}%` }} />
            </div>
            <span className={`w-9 text-xs tabular-nums ${usage >= 0.9 ? "text-destructive" : "text-muted-foreground"}`}>{Math.round(usage * 100)}%</span>
          </div>
          <span className="w-12 text-right text-sm font-semibold tabular-nums">{fmt(elapsed)}</span>
        </div>
      </header>

      <main className="relative flex min-h-0 flex-1 flex-col rounded-2xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4">
          <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Trascrizione</span>
          <div className="flex flex-wrap items-center gap-1.5">
          {voicesOn && (
            // modal={false}: il dialog aperto da una voce del menu non resta bloccato.
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger title="Gruppo di voci in uso" aria-label="Gruppo di voci in uso"
                className="inline-flex h-7 items-center gap-1 rounded-full border border-border bg-secondary pl-3 pr-2 text-xs font-medium text-foreground transition hover:bg-accent">
                <Users className="h-3.5 w-3.5 text-muted-foreground" />{groupName(groups, groups.active)}<ChevronDown className="h-3 w-3 text-muted-foreground" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {groups.groups.map((g) => (
                  <DropdownMenuItem key={g.id} onSelect={() => switchGroup(g.id)}>
                    <Check className={`h-3.5 w-3.5 ${g.id === groups.active ? "" : "invisible"}`} />{groupName(groups, g.id)}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setGroupDraft({ id: null, name: "" })}><Plus className="h-3.5 w-3.5" />Nuovo gruppo</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setGroupDraft({ id: groups.active, name: activeGroup(groups).name })}><Pencil className="h-3.5 w-3.5" />Rinomina gruppo</DropdownMenuItem>
                <DropdownMenuItem disabled={groups.groups.length < 2} onSelect={deleteGroup}><Trash2 className="h-3.5 w-3.5" />Elimina gruppo</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {voiceCount > 0 && (
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Voci rilevate">
              {activeVoices.map((i) => editing === i ? (
                <Input key={i} autoFocus defaultValue={names[i] ?? ""} placeholder={`Voce ${i + 1}`} aria-label={`Nome della voce ${i + 1}`}
                  onBlur={(e) => saveName(i, e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") { cancelEditRef.current = true; e.currentTarget.blur(); }
                  }}
                  className={`h-7 w-36 rounded-full px-3 text-xs md:text-xs ${SPEAKER_CLS[i]}`} />
              ) : (
                <span key={i} className={`inline-flex h-7 items-center rounded-full border border-border bg-secondary text-xs font-medium ${SPEAKER_CLS[i]}`}>
                  <button onClick={() => setEditing(i)} title="Clic per dare un nome a questa voce" className="h-full rounded-l-full pl-3 pr-1.5 transition hover:bg-accent">
                    {voiceName(i, names)}
                  </button>
                  {voiceCount > 1 && (
                    <button onClick={() => setMerging(i)} title="Unisci a un'altra voce: è la stessa persona" aria-label={`Unisci ${voiceName(i, names)} a un'altra voce`}
                      className="h-full pl-1 pr-1 text-muted-foreground transition hover:bg-accent hover:text-foreground"><Merge className="h-3 w-3" /></button>
                  )}
                  <button onClick={() => deleteVoice(i)} title="Cancella questa voce e libera lo slot" aria-label={`Cancella ${voiceName(i, names)}`}
                    className="h-full rounded-r-full pl-1 pr-2 text-muted-foreground transition hover:bg-accent hover:text-foreground"><X className="h-3 w-3" /></button>
                </span>
              ))}
            </div>
          )}
            <button onClick={downloadBackup} disabled={!voiceCount && groups.groups.length < 2 && !glossary.trim()} title="Scarica i gruppi di voci e il glossario" aria-label="Scarica i gruppi di voci e il glossario" className={iconChip}><Download className="h-3.5 w-3.5" /></button>
            <button onClick={() => voicesFileRef.current?.click()} title="Carica voci e glossario da file" aria-label="Carica voci e glossario da file" className={iconChip}><Upload className="h-3.5 w-3.5" /></button>
            <Input ref={voicesFileRef} type="file" accept=".json,application/json" onChange={loadBackup} className="hidden" />
          </div>
        </div>
        <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto px-5 pb-10 pt-6">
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
                  <p key={i} className={`mb-5 ${voiceCount > 0 && s.speaker !== undefined && s.speaker >= 0 ? SPEAKER_CLS[s.speaker] : "text-foreground/55"}`}>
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
        {!follow && !empty && (
          <button onClick={toBottom} className={`${btn} absolute bottom-4 left-1/2 -translate-x-1/2 shadow-lg`}>
            <ArrowDown className="h-4 w-4" />Torna in fondo
          </button>
        )}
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
          <button onClick={() => toggleVoices(!voicesOn)} aria-pressed={voicesOn} title="Colora le frasi per interlocutore"
            className={`${btn} ${voicesOn ? "border-primary text-primary" : ""}`}><Users className="h-4 w-4" />Voci</button>
          <button onClick={() => setGlossaryDraft(glossary)} title="Termini da far scrivere correttamente a Groq"
            className={`${btn} ${glossary.trim() ? "border-primary text-primary" : ""}`}><BookA className="h-4 w-4" />Glossario</button>
          <button onClick={() => setClearing(true)} disabled={empty} className={btn} aria-label="Cancella"><Trash2 className="h-4 w-4" /></button>
          <button onClick={copy} disabled={!segs.length} className={btn} aria-label="Copia"><Copy className="h-4 w-4" /></button>
          <button onClick={exportTxt} disabled={!segs.length} className={btn}><Download className="h-4 w-4" />Esporta .TXT</button>
        </div>
      </footer>
      <Dialog open={glossaryDraft !== null} onOpenChange={(o) => { if (!o) setGlossaryDraft(null); }}>
        <DialogContent className="rounded-2xl border-border bg-card">
          <DialogHeader>
            <DialogTitle>Glossario</DialogTitle>
            <DialogDescription>
              Termini tecnici, nomi o sigle scritti come vuoi vederli, uno per riga o separati da virgola. Groq li usa come suggerimento: aiutano molto, ma non sono una regola rigida.
            </DialogDescription>
          </DialogHeader>
          <Textarea value={glossaryDraft ?? ""} onChange={(e) => setGlossaryDraft(e.target.value)} rows={8} aria-label="Termini del glossario"
            placeholder={"Kubernetes\nPostgreSQL\nGroq"} className="rounded-xl" />
          <p className={`text-xs ${draftLeft ? "text-destructive" : "text-muted-foreground"}`}>
            Circa {draftTokens}/{PROMPT_MAX_TOKENS} token, compresa la frase per la punteggiatura.
            {draftLeft > 0 && ` Oltre il limite di Groq: ${draftLeft === 1 ? "l'ultimo termine non verrà inviato" : `gli ultimi ${draftLeft} termini non verranno inviati`}.`}
          </p>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button variant="outline" onClick={() => setGlossaryDraft(null)} className="rounded-full">Annulla</Button>
            <Button onClick={() => saveGlossary(glossaryDraft ?? "")} className="rounded-full">Salva</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={merging !== null} onOpenChange={(o) => { if (!o) setMerging(null); }}>
        <DialogContent className="rounded-2xl border-border bg-card">
          <DialogHeader>
            <DialogTitle>Unisci «{merging !== null ? voiceName(merging, names) : ""}»</DialogTitle>
            <DialogDescription>
              Scegli la voce della stessa persona. Le frasi prendono il suo colore, le impronte si fondono così la riconosce meglio, e lo slot si libera.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2">
            {activeVoices.filter((i) => i !== merging).map((i) => (
              <button key={i} onClick={() => merging !== null && mergeVoice(merging, i)}
                className={`inline-flex h-9 items-center rounded-full border border-border bg-secondary px-4 text-sm font-medium transition hover:bg-accent ${SPEAKER_CLS[i]}`}>
                {voiceName(i, names)}
              </button>
            ))}
          </div>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button variant="outline" onClick={() => setMerging(null)} className="rounded-full">Annulla</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={groupDraft !== null} onOpenChange={(o) => { if (!o) setGroupDraft(null); }}>
        <DialogContent className="rounded-2xl border-border bg-card">
          <DialogHeader>
            <DialogTitle>{groupDraft?.id ? "Rinomina gruppo" : "Nuovo gruppo"}</DialogTitle>
            <DialogDescription>
              {groupDraft?.id ? "Il nome del gruppo di call." : "Un gruppo di voci per ogni gruppo di call. Le voci del testo aperto vengono copiate nel gruppo nuovo."}
            </DialogDescription>
          </DialogHeader>
          <Input autoFocus value={groupDraft?.name ?? ""} placeholder="Es. Team prodotto" aria-label="Nome del gruppo"
            onChange={(e) => setGroupDraft((d) => (d ? { ...d, name: e.target.value } : d))}
            onKeyDown={(e) => { if (e.key === "Enter" && groupDraft) saveGroup(groupDraft.id, groupDraft.name); }} />
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button variant="outline" onClick={() => setGroupDraft(null)} className="rounded-full">Annulla</Button>
            <Button onClick={() => groupDraft && saveGroup(groupDraft.id, groupDraft.name)} className="rounded-full">{groupDraft?.id ? "Salva" : "Crea"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={clearing} onOpenChange={setClearing}>
        <AlertDialogContent className="rounded-2xl border-border bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle>Cancellare la trascrizione?</AlertDialogTitle>
            <AlertDialogDescription>
              «Svuota testo» tiene le voci riconosciute e i loro nomi. «Reset completo» cancella anche le voci del gruppo attivo, comprese quelle salvate per i prossimi avvii.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:space-x-0">
            <AlertDialogCancel className="rounded-full">Annulla</AlertDialogCancel>
            <AlertDialogAction onClick={() => clear(true)} className={buttonVariants({ variant: "secondary", className: "rounded-full" })}>Svuota testo</AlertDialogAction>
            <AlertDialogAction onClick={() => clear(false)} className={buttonVariants({ variant: "destructive", className: "rounded-full" })}>Reset completo</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {toast && <div className="fixed bottom-24 left-1/2 -translate-x-1/2 rounded-full bg-popover px-4 py-2 text-sm text-popover-foreground shadow-lg">{toast}</div>}
    </div>
  );
}
