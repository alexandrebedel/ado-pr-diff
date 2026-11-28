const PREFIX = 'draft|';
const LEGACY = 'commentDrafts';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_DRAFTS = 100;
const SAVE_DELAY_MS = 400;

export interface Draft {
  text: string;
  picked: Record<string, string>;
  at: number;
}

const drafts = new Map<string, Draft>();
const dirty = new Map<string, Draft | null>();
let timer: ReturnType<typeof setTimeout> | 0 = 0;

function isDraft(value: unknown): value is Draft {
  const draft = value as Partial<Draft> | null;
  return !!draft && typeof draft.text === 'string' && typeof draft.at === 'number' && !!draft.picked && typeof draft.picked === 'object';
}

async function migrate(all: Record<string, unknown>): Promise<Record<string, unknown>> {
  const legacy = all[LEGACY];
  if (!legacy || typeof legacy !== 'object') return all;
  const moved: Record<string, Draft> = {};
  for (const [key, value] of Object.entries(legacy as Record<string, unknown>)) if (isDraft(value)) moved[`${PREFIX}${key}`] = value;
  const merged = { ...all, ...moved };
  try {
    await chrome.storage.local.set(moved);
    await chrome.storage.local.remove(LEGACY);
  } catch {
    return merged;
  }
  return merged;
}

async function readStored(): Promise<Map<string, Draft>> {
  const found = new Map<string, Draft>();
  try {
    const all = await migrate(await chrome.storage.local.get(null));
    const now = Date.now();
    const kept: Array<[string, Draft]> = [];
    const stale: string[] = [];
    for (const [key, value] of Object.entries(all)) {
      if (!key.startsWith(PREFIX)) continue;
      if (isDraft(value) && now - value.at < MAX_AGE_MS) kept.push([key, value]);
      else stale.push(key);
    }
    kept.sort((a, b) => b[1].at - a[1].at);
    for (const [key] of kept.slice(MAX_DRAFTS)) stale.push(key);
    for (const [key, draft] of kept.slice(0, MAX_DRAFTS)) found.set(key.slice(PREFIX.length), draft);
    if (stale.length) await chrome.storage.local.remove(stale);
  } catch {
    return found;
  }
  return found;
}

export const draftsReady: Promise<void> = readStored().then((stored) => {
  for (const [key, draft] of stored) if (!drafts.has(key) && !dirty.has(key)) drafts.set(key, draft);
});

async function save() {
  timer = 0;
  const changes = [...dirty];
  dirty.clear();
  const written: Record<string, Draft> = {};
  const removed: string[] = [];
  for (const [key, draft] of changes) {
    if (draft) written[`${PREFIX}${key}`] = draft;
    else removed.push(`${PREFIX}${key}`);
  }
  try {
    if (Object.keys(written).length) await chrome.storage.local.set(written);
    if (removed.length) await chrome.storage.local.remove(removed);
  } catch {
    return;
  }
}

function schedule(key: string, draft: Draft | null) {
  dirty.set(key, draft);
  if (!timer) timer = setTimeout(() => void save(), SAVE_DELAY_MS);
}

export function getDraft(key: string): Draft | undefined {
  return drafts.get(key);
}

export function setDraft(key: string, text: string, picked: Record<string, string>) {
  const draft = { text, picked, at: Date.now() };
  drafts.set(key, draft);
  schedule(key, draft);
}

export function deleteDraft(key: string) {
  if (drafts.delete(key)) schedule(key, null);
}

export function draftKeys(prefix: string): string[] {
  return [...drafts.keys()].filter((key) => key.startsWith(prefix));
}
