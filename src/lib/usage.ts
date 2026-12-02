// Free-tier audio limits of the transcription service (seconds of audio).
export const AUDIO_SEC_HOUR = 7200;
export const AUDIO_SEC_DAY = 28800;

export type UsageLog = { t: number; sec: number }[];

// Quota giornaliera di richieste letta dagli header Groq: vale per la chiave, cioè per tutti.
export type ReqQuota = { limit: number; remaining: number; resetAt: number };

/** Converte "2m59.56s", "1h2m3s" o "45s" in millisecondi. */
export function parseReset(s: string | null): number {
  if (!s) return 0;
  const n = (u: string) => Number(s.match(new RegExp(`([\\d.]+)${u}(?![a-z])`))?.[1] ?? 0);
  return Math.round((n("h") * 3600 + n("m") * 60 + n("s")) * 1000 + n("ms"));
}

/** True se la quota letta da Groq è ancora valida (non ancora azzerata). */
export const quotaFresh = (q: ReqQuota | undefined, now: number): q is ReqQuota => !!q && q.limit > 0 && now < q.resetAt;

/** Fraction 0..1 of the closest limit: global request quota (from headers) or audio seconds of this browser per hour/day. */
export function usageRatio(log: UsageLog, now: number, req?: ReqQuota): number {
  const sum = (ms: number) => log.filter((e) => now - e.t < ms).reduce((a, e) => a + e.sec, 0);
  const r = [sum(3600_000) / AUDIO_SEC_HOUR, sum(86400_000) / AUDIO_SEC_DAY];
  if (quotaFresh(req, now)) r.push(1 - req.remaining / req.limit);
  return Math.min(1, Math.max(0, ...r));
}
