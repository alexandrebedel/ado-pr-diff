import { threadSpan } from './selection';
import type { Thread, ThreadStatus } from './types';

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

export function threadPlace(thread: Thread, detached: boolean): string | null {
  if (!thread.path) return null;
  if (thread.side === 'file') return 'Whole file';
  const { first, last } = threadSpan(thread);
  const lines = last > first ? `Lines ${first}–${last}` : `Line ${first}`;
  if (thread.outdated || thread.origin) return `${lines} in another update`;
  return last > first || detached ? lines : null;
}
