import type { CommentRange, PendingComment, PendingReply } from './model/types';

const PREFIX = 'pending|';
const LEGACY = 'pendingReviews';
export const MAX_PENDING = 200;

const isPosition = (value: unknown) => {
  const position = value as { line?: unknown; offset?: unknown } | null;
  return !!position && Number.isInteger(position.line) && Number.isInteger(position.offset);
};

const isRange = (value: unknown) => {
  const range = value as Partial<CommentRange> | null;
  return !!range && (range.side === 'left' || range.side === 'right') && isPosition(range.start) && isPosition(range.end);
};

const isReply = (value: unknown) => {
  const reply = value as Partial<PendingReply> | null;
  return !!reply && Number.isInteger(reply.thread) && Number.isInteger(reply.parent);
};

function isPending(value: unknown): value is PendingComment {
  const item = value as Partial<PendingComment> | null;
  return (
    !!item &&
    typeof item.id === 'string' &&
    typeof item.path === 'string' &&
    typeof item.content === 'string' &&
    (item.range == null ? item.reply === undefined || isReply(item.reply) : item.reply === undefined && isRange(item.range)) &&
    !!item.comparison &&
    Number.isInteger(item.comparison.base) &&
    Number.isInteger(item.comparison.target) &&
    Number.isInteger(item.changeTrackingId) &&
    Number.isFinite(item.created)
  );
}

const prefixOf = (pr: string) => `${PREFIX}${pr}|`;

async function migrate(all: Record<string, unknown>): Promise<Record<string, unknown>> {
  const legacy = all[LEGACY];
  if (!legacy || typeof legacy !== 'object') return all;
  const moved: Record<string, unknown> = {};
  for (const [pr, list] of Object.entries(legacy as Record<string, unknown>)) {
    if (Array.isArray(list)) for (const item of list) if (isPending(item)) moved[`${prefixOf(pr)}${item.id}`] = item;
  }
  const merged = { ...all, ...moved };
  try {
    await chrome.storage.local.set(moved);
    await chrome.storage.local.remove(LEGACY);
  } catch {
    return merged;
  }
  return merged;
}

export async function loadPending(pr: string): Promise<PendingComment[]> {
  try {
    const all = await migrate(await chrome.storage.local.get(null));
    const prefix = prefixOf(pr);
    return Object.entries(all)
      .flatMap(([key, value]) => (key.startsWith(prefix) && isPending(value) ? [value] : []))
      .map((item) => ({ ...item, range: item.range ?? null, mentions: item.mentions && typeof item.mentions === 'object' ? item.mentions : {} }))
      .sort((a, b) => a.created - b.created);
  } catch {
    return [];
  }
}

export async function storePending(pr: string, item: PendingComment): Promise<void> {
  await chrome.storage.local.set({ [`${prefixOf(pr)}${item.id}`]: item });
}

export async function removePending(pr: string, ids: string[]): Promise<void> {
  if (ids.length) await chrome.storage.local.remove(ids.map((id) => `${prefixOf(pr)}${id}`));
}

export function watchPending(pr: string, onChange: () => void): () => void {
  const prefix = prefixOf(pr);
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && Object.keys(changes).some((key) => key.startsWith(prefix))) onChange();
  };
  chrome.storage.onChanged.addListener(listener);
  return () => {
    if (chrome.runtime?.id) chrome.storage.onChanged.removeListener(listener);
  };
}
