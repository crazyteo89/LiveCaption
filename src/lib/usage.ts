// Free-tier audio limits of the transcription service (seconds of audio).
export const AUDIO_SEC_HOUR = 7200;
export const AUDIO_SEC_DAY = 28800;
// Richieste al giorno del piano gratuito.
export const REQ_DAY = 2000;
// Gli header di Groq valgono solo se letti da poco.
export const REQ_FRESH_MS = 600_000;

export type UsageLog = { t: number; sec: number }[];
export type ReqQuota = { limit: number; remaining: number; at?: number };
export type UsageDetail = { hour: number; day: number; requests: number; ratio: number; clearAt: number | null };

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** Consumo su finestre mobili di 1 h e 24 h; ogni voce del log è una richiesta. */
export function usageDetail(log: UsageLog, now: number, req?: ReqQuota): UsageDetail {
  const recent = (ms: number) => log.filter((e) => now - e.t < ms);
  const sum = (ms: number) => recent(ms).reduce((a, e) => a + e.sec, 0);
  const dayLog = recent(86400_000);
  let requests = dayLog.length / REQ_DAY;
  // Header recente (o 429): fa da minimo, poi scade da solo.
  if (req && req.limit > 0 && (req.at === undefined || now - req.at < REQ_FRESH_MS)) {
    requests = Math.max(requests, 1 - req.remaining / req.limit);
  }
  const hour = clamp(sum(3600_000) / AUDIO_SEC_HOUR);
  const day = clamp(sum(86400_000) / AUDIO_SEC_DAY);
  requests = clamp(requests);
  const last = dayLog.reduce((m, e) => Math.max(m, e.t), -Infinity);
  return { hour, day, requests, ratio: Math.max(hour, day, requests), clearAt: dayLog.length ? last + 86400_000 : null };
}

/** Fraction 0..1 of the closest limit. */
export function usageRatio(log: UsageLog, now: number, req?: ReqQuota): number {
  return usageDetail(log, now, req).ratio;
}
