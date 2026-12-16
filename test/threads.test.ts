import { describe, expect, it } from 'vitest';
import { isResolved, opensByDefault, threadPlace } from '../src/content/model/threads';
import type { Thread, ThreadStatus } from '../src/content/model/types';

describe('isResolved', () => {
  it('treats fixed, wontFix, closed and byDesign threads as resolved', () => {
    const resolved: ThreadStatus[] = ['fixed', 'wontFix', 'closed', 'byDesign'];
    const open: ThreadStatus[] = ['active', 'pending', 'unknown'];
    expect(resolved.every(isResolved)).toBe(true);
    expect(open.some(isResolved)).toBe(false);
  });
});

describe('opensByDefault', () => {
  const thread = (status: ThreadStatus, path: string, automated: boolean[]) =>
    ({ status, path, comments: automated.map((value) => ({ automated: value })) }) as unknown as Thread;

  it('folds resolved conversations only', () => {
    expect(opensByDefault(thread('active', '', [false]))).toBe(true);
    expect(opensByDefault(thread('fixed', '', [false]))).toBe(false);
    expect(opensByDefault(thread('closed', '', [false]))).toBe(false);
  });

  it('shows the closed general messages of service accounts', () => {
    expect(opensByDefault(thread('closed', '', [true]))).toBe(true);
    expect(opensByDefault(thread('fixed', '', [true]))).toBe(false);
    expect(opensByDefault(thread('closed', '/a.cs', [true]))).toBe(false);
    expect(opensByDefault(thread('closed', '', [true, false]))).toBe(false);
  });
});

describe('threadPlace', () => {
  const thread = (over: Partial<Thread>): Thread => ({
    id: 1,
    status: 'active',
    path: '/a.cs',
    side: 'right',
    line: 4,
    startOffset: 1,
    endLine: 4,
    endOffset: 8,
    comments: [],
    mentions: {},
    ...over,
  });

  it('says nothing about a single line the thread already sits under', () => {
    expect(threadPlace(thread({}), false)).toBeNull();
    expect(threadPlace(thread({}), true)).toBe('Line 4');
  });

  it('names the lines of a longer thread, without the line it only touches', () => {
    expect(threadPlace(thread({ endLine: 6 }), false)).toBe('Lines 4–6');
    expect(threadPlace(thread({ endLine: 6, endOffset: 1 }), false)).toBe('Lines 4–5');
    expect(threadPlace(thread({ endLine: 5, endOffset: 1 }), false)).toBeNull();
  });

  it('has no place for a general comment', () => {
    expect(threadPlace(thread({ path: '', side: 'file', line: 0, endLine: 0 }), true)).toBeNull();
  });

  it('tells file threads and outdated lines apart', () => {
    expect(threadPlace(thread({ side: 'file', line: 0, endLine: 0 }), false)).toBe('Whole file');
    expect(threadPlace(thread({ outdated: true }), true)).toBe('Line 4 in another update');
    expect(threadPlace(thread({ outdated: true, endLine: 6 }), true)).toBe('Lines 4–6 in another update');
    expect(threadPlace(thread({ origin: 's1' }), true)).toBe('Line 4 in another update');
  });
});
