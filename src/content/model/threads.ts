import { threadSpan } from './selection';
import type { CommentRange, PendingComment, Thread, ThreadStatus } from './types';

const RESOLVED: ReadonlySet<ThreadStatus> = new Set(['fixed', 'wontFix', 'closed', 'byDesign']);

export function isResolved(status: ThreadStatus): boolean {
  return RESOLVED.has(status);
}

export function isAnnouncement(thread: Thread): boolean {
  return thread.status === 'closed' && !thread.path && thread.comments.every((comment) => comment.automated);
}

export function opensByDefault(thread: Thread): boolean {
  return !isResolved(thread.status) || isAnnouncement(thread);
}

export interface Conversations {
  open: Thread[];
  resolved: Thread[];
}

export function conversations(paths: readonly string[], byPath: ReadonlyMap<string, readonly Thread[]>): Conversations {
  const open: Thread[] = [];
  const resolved: Thread[] = [];
  for (const path of paths) {
    for (const thread of byPath.get(path) ?? []) {
      if (thread.pendingId) continue;
      if (isResolved(thread.status)) resolved.push(thread);
      else open.push(thread);
    }
  }
  return { open, resolved };
}

export function openCounts(threads: readonly Thread[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const thread of threads) counts.set(thread.path, (counts.get(thread.path) ?? 0) + 1);
  return counts;
}

export function threadLines(thread: Thread): string {
  if (thread.side === 'file') return 'whole file';
  const { first, last } = threadSpan(thread);
  return last > first ? `lines ${first}–${last}` : `line ${first}`;
}

export function rangeLines(range: CommentRange): string {
  const first = range.start.line;
  const end = Math.max(first, range.end.line);
  const last = end > first && range.end.offset <= 1 ? end - 1 : end;
  return last > first ? `lines ${first}–${last}` : `line ${first}`;
}

export function pendingPlace(item: PendingComment): string {
  if (item.reply) return 'reply';
  return item.range ? rangeLines(item.range) : 'whole file';
}

export function keepUnchanged(previous: Thread[], next: Thread[]): Thread[] {
  const before = new Map(previous.map((thread) => [thread.id, thread]));
  const merged = next.map((thread) => {
    const same = before.get(thread.id);
    return same && JSON.stringify(same) === JSON.stringify(thread) ? same : thread;
  });
  return merged.length === previous.length && merged.every((thread, index) => thread === previous[index]) ? previous : merged;
}

export function threadPlace(thread: Thread, detached: boolean): string | null {
  if (!thread.path) return null;
  if (thread.side === 'file') return 'Whole file';
  const { first, last } = threadSpan(thread);
  const lines = last > first ? `Lines ${first}–${last}` : `Line ${first}`;
  if (thread.outdated || thread.origin) return `${lines} in another update`;
  return last > first || detached ? lines : null;
}
