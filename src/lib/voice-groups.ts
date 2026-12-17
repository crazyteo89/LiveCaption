// Gruppi di voci, uno per gruppo di call: il riconoscimento usa solo quello attivo.
import { MAX_VOICES, SAME_VOICE, UNKNOWN_VOICE, cosine, normalize, readVoices, serializeVoices, voiceIds, type RawVoices, type Voices } from "@/lib/speakers";

export type VoiceGroup = { id: string; name: string; voices: Voices; names: string[] };
export type VoiceGroups = { active: string; groups: VoiceGroup[] };

export const GROUPS_KEY = "lc-gruppi-voci";
export const FIRST_GROUP = "Generale";

export const newGroupId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export const emptyGroup = (name: string): VoiceGroup => ({ id: newGroupId(), name, voices: { centroids: [], counts: [] }, names: [] });

export const activeGroup = (g: VoiceGroups) => g.groups.find((x) => x.id === g.active) ?? g.groups[0]!;

/** Nome mostrato: quello dato dall'utente, altrimenti «Gruppo N». */
export const groupName = (g: VoiceGroups, id: string) => {
  const i = g.groups.findIndex((x) => x.id === id);
  return g.groups[i]?.name.trim() || `Gruppo ${i + 1}`;
};

/** Il gruppo attivo prende voci e nomi in uso. */
export const storeActive = (g: VoiceGroups, voices: Voices, names: string[]): VoiceGroups => ({
  ...g, groups: g.groups.map((x) => (x.id === g.active ? { ...x, voices, names } : x)),
});

export const renameGroup = (g: VoiceGroups, id: string, name: string): VoiceGroups => ({
  ...g, groups: g.groups.map((x) => (x.id === id ? { ...x, name: name.trim() } : x)),
});

/** Toglie un gruppo; se era l'attivo diventa attivo il primo rimasto. L'ultimo gruppo non si toglie. */
export function removeGroup(g: VoiceGroups, id: string): VoiceGroups {
  const groups = g.groups.filter((x) => x.id !== id);
  if (!groups.length) return g;
  return { active: groups.some((x) => x.id === g.active) ? g.active : groups[0]!.id, groups };
}

const toJson = (g: VoiceGroups) => ({
  active: g.active,
  groups: g.groups.map((x) => ({ id: x.id, name: x.name, ...JSON.parse(serializeVoices(x.voices, x.names)) })),
});

export const serializeGroups = (g: VoiceGroups) => JSON.stringify(toJson(g));

/** Legge i gruppi; null se mancano o sono rovinati. */
type RawGroup = { id?: unknown; name?: unknown } & NonNullable<RawVoices>;

export function readGroups(d: { active?: unknown; groups?: unknown } | null | undefined): VoiceGroups | null {
  if (!d || !Array.isArray(d.groups) || !d.groups.length) return null;
  const groups: VoiceGroup[] = (d.groups as (RawGroup | null)[]).map((x) => ({
    id: typeof x?.id === "string" && x.id ? x.id : newGroupId(),
    name: typeof x?.name === "string" ? x.name : "",
    ...readVoices(x),
  }));
  const active = groups.find((x) => x.id === d.active)?.id ?? groups[0]!.id;
  return { active, groups };
}

/** Gruppi salvati; al primo avvio le voci salvate prima dei gruppi diventano «Generale». */
export function parseGroups(json: string | null, legacy: string | null): VoiceGroups {
  try { const g = readGroups(JSON.parse(json ?? "")); if (g) return g; } catch { /* ignore */ }
  let first = emptyGroup(FIRST_GROUP);
  try { first = { ...first, ...readVoices(JSON.parse(legacy ?? "")) }; } catch { /* ignore */ }
  return { active: first.id, groups: [first] };
}

/**
 * Copia nel gruppo `to` le voci `ids` di `from`: una voce uguale a una già presente si unisce a lei,
 * altrimenti prende uno slot libero; senza slot resta sconosciuta. `map` dice il nuovo numero di ogni voce.
 */
export function carryVoices(from: { voices: Voices; names: string[] }, to: { voices: Voices; names: string[] }, ids: number[]) {
  const centroids = [...to.voices.centroids]; const counts = [...to.voices.counts]; const names = [...to.names];
  const map: Record<number, number> = {};
  for (const id of ids) {
    const c = from.voices.centroids[id];
    if (!c) { map[id] = UNKNOWN_VOICE; continue; }
    const n = from.voices.counts[id] || 1;
    const sims = centroids.map((t) => (t ? cosine(t, c) : -Infinity));
    const best = sims.indexOf(Math.max(...sims));
    const t = centroids[best];
    if (t && (sims[best] ?? 0) >= SAME_VOICE) {
      // Stesso tetto di assignVoice: una voce molto sentita non schiaccia l'altra.
      const na = Math.min(counts[best] || 1, 20); const nb = Math.min(n, 20);
      centroids[best] = normalize(t.map((x, i) => (x * na + (c[i] ?? 0) * nb) / (na + nb)));
      counts[best] = (counts[best] ?? 0) + n;
      if (!names[best]?.trim() && from.names[id]?.trim()) names[best] = from.names[id]!;
      map[id] = best;
      continue;
    }
    const free = centroids.indexOf(null);
    const slot = free >= 0 ? free : centroids.length < MAX_VOICES ? centroids.length : -1;
    if (slot < 0) { map[id] = UNKNOWN_VOICE; continue; }
    centroids[slot] = c; counts[slot] = n; names[slot] = from.names[id] ?? "";
    map[id] = slot;
  }
  return { voices: { centroids, counts }, names: Array.from(names, (n) => n ?? ""), map };
}

/** Rinumera le voci delle righe in un colpo solo (moveSpeaker in fila si pesterebbe i piedi). */
export const remapSpeakers = <T extends { speaker?: number }>(lines: T[], map: Record<number, number>): T[] =>
  lines.map((l) => (l.speaker !== undefined && l.speaker in map ? { ...l, speaker: map[l.speaker] } : l));

/** Backup su file: tutti i gruppi e il glossario grezzo. */
export const serializeBackup = (g: VoiceGroups, glossary: string) => JSON.stringify({ ...toJson(g), glossary });

/**
 * Rilegge un backup. Con i gruppi li restituisce tutti col loro attivo; un backup di prima dei gruppi
 * diventa un gruppo solo, senza attivo. null se è rovinato o non ha né voci né glossario.
 */
export function parseBackup(json: string): { groups: VoiceGroup[]; active?: string | undefined; glossary: string } | null {
  try {
    const d = JSON.parse(json);
    const glossary = typeof d?.glossary === "string" ? d.glossary : "";
    const g = readGroups(d);
    const groups = g ? g.groups : Array.isArray(d?.centroids) ? [{ ...emptyGroup("Backup importato"), ...readVoices(d) }] : [];
    const hasVoices = groups.some((x) => voiceIds(x.voices).length);
    return hasVoices || glossary.trim() ? { groups: hasVoices ? groups : [], active: g?.active, glossary } : null;
  } catch { return null; }
}
