import type { ThreadStatus } from './types';

const RESOLVED: ReadonlySet<ThreadStatus> = new Set(['fixed', 'wontFix', 'closed', 'byDesign']);

export function isResolved(status: ThreadStatus): boolean {
  return RESOLVED.has(status);
}
