export const DAY_MS = 86_400_000;
export const MAX_BYTES = 100 * 1024 * 1024;

export interface CacheEntry {
  id: string;
  size: number;
  lastUsed: number;
  prs: string[];
}

export interface PrRecord {
  key: string;
  lastOpened: number;
}

export interface CacheStats {
  bytes: number;
  files: number;
  prBytes: number;
  prFiles: number;
}

export interface ForgetPlan {
  remove: string[];
  update: CacheEntry[];
}

export interface MaintenancePlan extends ForgetPlan {
  removePrs: string[];
}

export function planForget(entries: CacheEntry[], prs: ReadonlySet<string>): ForgetPlan {
  const remove: string[] = [];
  const update: CacheEntry[] = [];
  for (const entry of entries) {
    if (!entry.prs.some((pr) => prs.has(pr))) continue;
    const rest = entry.prs.filter((pr) => !prs.has(pr));
    if (rest.length === 0) remove.push(entry.id);
    else update.push({ ...entry, prs: rest });
  }
  return { remove, update };
}

export function planEviction(entries: CacheEntry[], now: number, days: number, maxBytes: number): string[] {
  const cutoff = now - days * DAY_MS;
  const evicted = new Set(entries.filter((entry) => entry.lastUsed < cutoff).map((entry) => entry.id));
  let total = entries.reduce((sum, entry) => (evicted.has(entry.id) ? sum : sum + entry.size), 0);
  if (total <= maxBytes) return [...evicted];
  const target = maxBytes * 0.9;
  const oldestFirst = entries.filter((entry) => !evicted.has(entry.id)).sort((a, b) => a.lastUsed - b.lastUsed);
  for (const entry of oldestFirst) {
    if (total <= target) break;
    evicted.add(entry.id);
    total -= entry.size;
  }
  return [...evicted];
}

export function planMaintenance(entries: CacheEntry[], prs: PrRecord[], now: number, days: number, maxBytes: number): MaintenancePlan {
  const cutoff = now - days * DAY_MS;
  const removePrs = prs.filter((pr) => pr.lastOpened < cutoff).map((pr) => pr.key);
  const forgotten = planForget(entries, new Set(removePrs));
  const removed = new Set(forgotten.remove);
  const updated = new Map(forgotten.update.map((entry) => [entry.id, entry]));
  const remaining = entries.filter((entry) => !removed.has(entry.id)).map((entry) => updated.get(entry.id) ?? entry);
  for (const id of planEviction(remaining, now, days, maxBytes)) {
    removed.add(id);
    updated.delete(id);
  }
  return { remove: [...removed], update: [...updated.values()], removePrs };
}

export function summarize(entries: CacheEntry[], pr: string | null): CacheStats {
  const stats: CacheStats = { bytes: 0, files: entries.length, prBytes: 0, prFiles: 0 };
  for (const entry of entries) {
    stats.bytes += entry.size;
    if (pr && entry.prs.includes(pr)) {
      stats.prBytes += entry.size;
      stats.prFiles++;
    }
  }
  return stats;
}
