import type { BlobContent } from '../content/model/types';
import { MAX_BYTES, planForget, planMaintenance, summarize, type CacheEntry, type CacheStats, type PrRecord } from './plan';
import type { CacheRequest } from './protocol';

const DB_NAME = 'ado-pr-diff-cache';
const DB_VERSION = 2;
const ENTRIES = 'entries';
const CONTENTS = 'contents';
const PRS = 'prs';
const OWNERS = 'cacheOwners';
const MAINTENANCE_EVERY_MS = 60_000;
const TOUCH_DELAY_MS = 1000;
const MARKER_SIZE = 64;
const MAX_RESPONSE_CHARS = 16 * 1024 * 1024;
const CHECKED_AT = 'cacheCheckedAt';

interface Preferences {
  enabled: boolean;
  days: number;
}

interface Hit {
  id: string;
  content: BlobContent;
}

let database: Promise<IDBDatabase> | null = null;
let lastMaintenance = 0;
let cachedPreferences: Preferences | null = null;
let storedBytes: number | null = null;
let touchTimer: ReturnType<typeof setTimeout> | 0 = 0;
const touches = new Map<string, Set<string>>();

function open(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      if (event.oldVersion < 1) {
        request.result.createObjectStore(ENTRIES, { keyPath: 'id' });
        request.result.createObjectStore(CONTENTS);
        request.result.createObjectStore(PRS, { keyPath: 'key' });
        return;
      }
      for (const name of [ENTRIES, CONTENTS, PRS]) request.transaction?.objectStore(name).clear();
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      database = null;
      reject(request.error);
    };
  });
  return database;
}

function read<T>(request: IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result as T);
    request.onerror = () => reject(request.error);
  });
}

function done(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function toPreferences(settings: unknown): Preferences {
  const value = settings as { cache?: boolean; cacheDays?: number } | undefined;
  return { enabled: value?.cache === true, days: value?.cacheDays ?? 14 };
}

async function preferences(): Promise<Preferences> {
  if (cachedPreferences) return cachedPreferences;
  const { settings } = await chrome.storage.local.get('settings');
  cachedPreferences = toPreferences(settings);
  return cachedPreferences;
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings) cachedPreferences = toPreferences(changes.settings.newValue);
});

function orgOf(pr: string): string {
  return pr.slice(0, pr.indexOf('/')).toLowerCase();
}

function scoped(id: string, pr: string): string {
  return `${orgOf(pr)}/${id.toLowerCase()}`;
}

function sizeOf(content: BlobContent): number {
  return content.kind === 'text' ? content.text.length : MARKER_SIZE;
}

function apply(transaction: IDBTransaction, plan: { remove: string[]; update: CacheEntry[] }) {
  for (const id of plan.remove) {
    transaction.objectStore(ENTRIES).delete(id);
    transaction.objectStore(CONTENTS).delete(id);
  }
  for (const entry of plan.update) transaction.objectStore(ENTRIES).put(entry);
}

async function maintain(days: number, force = false) {
  const now = Date.now();
  if (!force && now - lastMaintenance < MAINTENANCE_EVERY_MS) return;
  lastMaintenance = now;
  const transaction = (await open()).transaction([ENTRIES, CONTENTS, PRS], 'readwrite');
  const entries = await read<CacheEntry[]>(transaction.objectStore(ENTRIES).getAll());
  const prs = await read<PrRecord[]>(transaction.objectStore(PRS).getAll());
  const plan = planMaintenance(entries, prs, now, days, MAX_BYTES);
  apply(transaction, plan);
  for (const key of plan.removePrs) transaction.objectStore(PRS).delete(key);
  await done(transaction);
  const removed = new Set(plan.remove);
  storedBytes = entries.reduce((sum, entry) => (removed.has(entry.id) ? sum : sum + entry.size), 0);
}

async function link(transaction: IDBTransaction, entry: CacheEntry, pr: string, now: number) {
  transaction.objectStore(ENTRIES).put({ ...entry, lastUsed: now, prs: entry.prs.includes(pr) ? entry.prs : [...entry.prs, pr] });
  const record = await read<PrRecord | undefined>(transaction.objectStore(PRS).get(pr));
  if (!record) transaction.objectStore(PRS).put({ key: pr, lastOpened: now });
}

async function lookup(ids: string[]): Promise<Array<Hit | null>> {
  const transaction = (await open()).transaction([ENTRIES, CONTENTS], 'readonly');
  const entries = ids.map((id) => read<CacheEntry | undefined>(transaction.objectStore(ENTRIES).get(id)));
  const contents = ids.map((id) => read<BlobContent | undefined>(transaction.objectStore(CONTENTS).get(id)));
  const [foundEntries, foundContents] = await Promise.all([Promise.all(entries), Promise.all(contents)]);
  return ids.map((id, i) => {
    const content = foundContents[i];
    return foundEntries[i] && content ? { id, content } : null;
  });
}

async function flushTouches(): Promise<void> {
  if (touches.size === 0) return;
  const batch = [...touches];
  touches.clear();
  const now = Date.now();
  const transaction = (await open()).transaction([ENTRIES, PRS], 'readwrite');
  const entries = await Promise.all(batch.map(([id]) => read<CacheEntry | undefined>(transaction.objectStore(ENTRIES).get(id))));
  const keys = new Set<string>();
  batch.forEach(([, prs], i) => {
    const entry = entries[i];
    if (!entry) return;
    for (const pr of prs) keys.add(pr);
    transaction.objectStore(ENTRIES).put({ ...entry, lastUsed: now, prs: [...new Set([...entry.prs, ...prs])] });
  });
  const list = [...keys];
  const records = await Promise.all(list.map((key) => read<PrRecord | undefined>(transaction.objectStore(PRS).get(key))));
  list.forEach((key, i) => {
    if (!records[i]) transaction.objectStore(PRS).put({ key, lastOpened: now });
  });
  await done(transaction);
}

function touch(id: string, pr: string) {
  const prs = touches.get(id) ?? new Set<string>();
  prs.add(pr);
  touches.set(id, prs);
  if (touchTimer) return;
  touchTimer = setTimeout(() => {
    touchTimer = 0;
    void enqueue(flushTouches);
  }, TOUCH_DELAY_MS);
}

async function get(objectId: string, pr: string): Promise<BlobContent | null> {
  if (!(await preferences()).enabled) return null;
  const [hit] = await lookup([scoped(objectId, pr)]);
  if (!hit) return null;
  touch(hit.id, pr);
  return hit.content;
}

async function getMany(objectIds: string[], pr: string): Promise<Record<string, BlobContent>> {
  const found: Record<string, BlobContent> = {};
  if (!(await preferences()).enabled || objectIds.length === 0) return found;
  const hits = await lookup(objectIds.map((objectId) => scoped(objectId, pr)));
  let total = 0;
  hits.forEach((hit, i) => {
    if (!hit) return;
    const size = sizeOf(hit.content);
    if (total + size > MAX_RESPONSE_CHARS) return;
    total += size;
    found[objectIds[i]] = hit.content;
    touch(hit.id, pr);
  });
  return found;
}

async function put(objectId: string, content: BlobContent, pr: string): Promise<void> {
  const { enabled, days } = await preferences();
  if (!enabled) return;
  const id = scoped(objectId, pr);
  const now = Date.now();
  const transaction = (await open()).transaction([ENTRIES, CONTENTS, PRS], 'readwrite');
  const existing = await read<CacheEntry | undefined>(transaction.objectStore(ENTRIES).get(id));
  if (!existing) transaction.objectStore(CONTENTS).put(content, id);
  await link(transaction, existing ?? { id, size: sizeOf(content), lastUsed: now, prs: [] }, pr, now);
  await done(transaction);
  if (!existing && storedBytes !== null) storedBytes += sizeOf(content);
  await maintain(days, storedBytes !== null && storedBytes > MAX_BYTES);
}

async function purgeOrg(org: string): Promise<void> {
  const prefix = `${org}/`;
  const transaction = (await open()).transaction([ENTRIES, CONTENTS, PRS], 'readwrite');
  const entries = await read<CacheEntry[]>(transaction.objectStore(ENTRIES).getAll());
  const prs = await read<PrRecord[]>(transaction.objectStore(PRS).getAll());
  apply(transaction, { remove: entries.filter((entry) => entry.id.startsWith(prefix)).map((entry) => entry.id), update: [] });
  for (const record of prs) if (record.key.toLowerCase().startsWith(prefix)) transaction.objectStore(PRS).delete(record.key);
  await done(transaction);
  storedBytes = null;
}

async function checkOwner(org: string, user: string): Promise<void> {
  const stored = await chrome.storage.local.get(OWNERS);
  const owners = (stored[OWNERS] ?? {}) as Record<string, string>;
  if (owners[org] === user) return;
  if (owners[org]) await purgeOrg(org);
  await chrome.storage.local.set({ [OWNERS]: { ...owners, [org]: user } });
}

async function openPr(pr: string, user: string | null): Promise<boolean> {
  const { enabled, days } = await preferences();
  if (!enabled || !user) return false;
  await checkOwner(orgOf(pr), user);
  const transaction = (await open()).transaction(PRS, 'readwrite');
  transaction.objectStore(PRS).put({ key: pr, lastOpened: Date.now() });
  await done(transaction);
  void enqueue(() => maintain(days, true));
  return true;
}

async function listPrs(): Promise<string[]> {
  const transaction = (await open()).transaction(PRS, 'readonly');
  const records = await read<PrRecord[]>(transaction.objectStore(PRS).getAll());
  return records.map((record) => record.key);
}

async function forget(prs: string[]): Promise<void> {
  const transaction = (await open()).transaction([ENTRIES, CONTENTS, PRS], 'readwrite');
  const entries = await read<CacheEntry[]>(transaction.objectStore(ENTRIES).getAll());
  apply(transaction, planForget(entries, new Set(prs)));
  for (const key of prs) transaction.objectStore(PRS).delete(key);
  await done(transaction);
  storedBytes = null;
}

async function stats(pr: string | null): Promise<CacheStats> {
  const transaction = (await open()).transaction(ENTRIES, 'readonly');
  return summarize(await read<CacheEntry[]>(transaction.objectStore(ENTRIES).getAll()), pr);
}

async function clear(): Promise<void> {
  touches.clear();
  const transaction = (await open()).transaction([ENTRIES, CONTENTS, PRS], 'readwrite');
  for (const name of [ENTRIES, CONTENTS, PRS]) transaction.objectStore(name).clear();
  await done(transaction);
  storedBytes = 0;
  await chrome.storage.local.remove([OWNERS, CHECKED_AT]);
}

let pending: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = pending.then(task);
  pending = run.catch(() => undefined);
  return run;
}

export function handleCache(request: CacheRequest): Promise<unknown> {
  if (request.type === 'cache:get' || request.type === 'cache:getMany') return dispatch(request);
  return enqueue(() => dispatch(request));
}

export function maintainOnStartup(): Promise<void> {
  return enqueue(async () => {
    const { enabled, days } = await preferences();
    if (enabled) await maintain(days, true);
  });
}

function dispatch(request: CacheRequest): Promise<unknown> {
  switch (request.type) {
    case 'cache:get':
      return get(request.id, request.pr);
    case 'cache:getMany':
      return getMany(request.ids, request.pr);
    case 'cache:put':
      return put(request.id, request.content, request.pr);
    case 'cache:open':
      return openPr(request.pr, request.user);
    case 'cache:prs':
      return listPrs();
    case 'cache:forget':
      return forget(request.prs);
    case 'cache:stats':
      return stats(request.pr);
    case 'cache:clear':
      return clear();
  }
}
