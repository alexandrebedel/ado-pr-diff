const KEY = 'reviewedUpdates';
export const MAX_REVIEWED = 300;

export interface Reviewed {
  update: number;
  at: number;
}

function isReviewed(value: unknown): value is Reviewed {
  const item = value as Partial<Reviewed> | null;
  return !!item && Number.isInteger(item.update) && (item.update ?? 0) > 0 && Number.isFinite(item.at);
}

export function mergeReviewed(all: Record<string, Reviewed>, pr: string, update: number, now: number, max = MAX_REVIEWED): Record<string, Reviewed> {
  const next = { update: Math.max(update, all[pr]?.update ?? 0), at: now };
  const kept = Object.entries({ ...all, [pr]: next })
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, max);
  return Object.fromEntries(kept);
}

async function readAll(): Promise<Record<string, Reviewed>> {
  const stored = await chrome.storage.local.get(KEY);
  const all = stored[KEY];
  if (!all || typeof all !== 'object') return {};
  return Object.fromEntries(Object.entries(all as Record<string, unknown>).filter((entry): entry is [string, Reviewed] => isReviewed(entry[1])));
}

export async function loadReviewed(pr: string): Promise<Reviewed | null> {
  try {
    return (await readAll())[pr] ?? null;
  } catch {
    return null;
  }
}

export async function storeReviewed(pr: string, update: number, now = Date.now()): Promise<Reviewed | null> {
  try {
    const all = mergeReviewed(await readAll(), pr, update, now);
    await chrome.storage.local.set({ [KEY]: all });
    return all[pr] ?? null;
  } catch {
    return null;
  }
}
