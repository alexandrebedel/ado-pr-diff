import { DAY_MS, type CacheStats } from '../cache/plan';
import type { CacheRequest } from '../cache/protocol';
import type { BlobContent } from './model/types';
import { loadSettings } from './settings';

const CHECKED_AT = 'cacheCheckedAt';

let setting: Promise<boolean> = loadSettings().then(
  (loaded) => loaded.cache,
  () => false,
);
const gates = new Map<string, Promise<boolean>>();
let hits = 0;

function incognito(): boolean {
  try {
    return chrome.extension?.inIncognitoContext === true;
  } catch {
    return false;
  }
}

async function allowed(pr: string): Promise<boolean> {
  return (await setting) && (await (gates.get(pr) ?? false));
}

function send<T>(message: CacheRequest): Promise<T | null> {
  try {
    return chrome.runtime.sendMessage(message).then(
      (value: unknown) => (value ?? null) as T | null,
      () => null,
    );
  } catch {
    return Promise.resolve(null);
  }
}

export const diskCache = {
  setSetting(value: boolean) {
    setting = Promise.resolve(value);
  },
  open(pr: string, active: () => Promise<boolean>, user: () => Promise<string | null>): Promise<boolean> {
    const gate = (async () => {
      if (!(await setting) || incognito() || !(await active())) return false;
      const who = await user();
      if (!who) return false;
      return (await send<boolean>({ type: 'cache:open', pr, user: who })) === true;
    })().catch(() => false);
    gates.set(pr, gate);
    return gate;
  },
  hits: () => hits,
  async get(id: string, pr: string): Promise<BlobContent | null> {
    if (!(await allowed(pr))) return null;
    const content = await send<BlobContent>({ type: 'cache:get', id, pr });
    if (content) hits++;
    return content;
  },
  async getMany(ids: string[], pr: string): Promise<Map<string, BlobContent>> {
    if (ids.length === 0 || !(await allowed(pr))) return new Map();
    const found = (await send<Record<string, BlobContent>>({ type: 'cache:getMany', ids, pr })) ?? {};
    const entries = Object.entries(found);
    hits += entries.length;
    return new Map(entries);
  },
  put(id: string, content: BlobContent, pr: string) {
    void allowed(pr).then((ok) => {
      if (ok) void send({ type: 'cache:put', id, content, pr });
    });
  },
  stats: (pr: string | null) => send<CacheStats>({ type: 'cache:stats', pr }),
  forget: (prs: string[]) => send({ type: 'cache:forget', prs }),
  clear: () => send({ type: 'cache:clear' }),
};

export async function maintainDiskCache(
  current: string,
  active: boolean,
  opened: boolean,
  stateOf: (key: string) => Promise<'active' | 'closed' | 'unknown'>,
) {
  if (incognito()) return;
  if (!active) {
    await diskCache.forget([current]);
    return;
  }
  if (!opened) return;
  const stored = await chrome.storage.local.get(CHECKED_AT);
  if (Date.now() - Number(stored[CHECKED_AT] ?? 0) < DAY_MS) return;
  await chrome.storage.local.set({ [CHECKED_AT]: Date.now() });
  const others = ((await send<string[]>({ type: 'cache:prs' })) ?? []).filter((key) => key !== current);
  const closed: string[] = [];
  for (const key of others) if ((await stateOf(key)) === 'closed') closed.push(key);
  if (closed.length) await diskCache.forget(closed);
}
