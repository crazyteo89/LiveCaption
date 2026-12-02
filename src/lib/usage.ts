// Free-tier audio limits of the transcription service (seconds of audio).
export const AUDIO_SEC_HOUR = 7200;
export const AUDIO_SEC_DAY = 28800;

export type UsageLog = { t: number; sec: number }[];

/** Fraction 0..1 of the closest limit: requests per day (from headers) or audio seconds per hour/day. */
export function usageRatio(log: UsageLog, now: number, req?: { limit: number; remaining: number }): number {
  const sum = (ms: number) => log.filter((e) => now - e.t < ms).reduce((a, e) => a + e.sec, 0);
  const r = [sum(3600_000) / AUDIO_SEC_HOUR, sum(86400_000) / AUDIO_SEC_DAY];
  if (req && req.limit > 0) r.push(1 - req.remaining / req.limit);
  return Math.min(1, Math.max(0, ...r));
}
