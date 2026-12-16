import { describe, expect, it } from 'vitest';
import { isResolved } from '../src/content/model/threads';
import type { ThreadStatus } from '../src/content/model/types';

describe('isResolved', () => {
  it('treats fixed, wontFix, closed and byDesign threads as resolved', () => {
    const resolved: ThreadStatus[] = ['fixed', 'wontFix', 'closed', 'byDesign'];
    const open: ThreadStatus[] = ['active', 'pending', 'unknown'];
    expect(resolved.every(isResolved)).toBe(true);
    expect(open.some(isResolved)).toBe(false);
  });
});
