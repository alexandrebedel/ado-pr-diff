import { describe, expect, it } from 'vitest';
import { conversations, isResolved, keepUnchanged, openCounts, opensByDefault, pendingPlace, rangeLines, threadLines, threadPlace } from '../src/content/model/threads';
import type { PendingComment, Thread, ThreadStatus } from '../src/content/model/types';

describe('pendingPlace', () => {
  const pending = (place: Partial<PendingComment>) => ({ range: null, ...place }) as PendingComment;

  it('names the lines, the whole file or a reply', () => {
    expect(pendingPlace(pending({ range: { side: 'right', start: { line: 4, offset: 1 }, end: { line: 6, offset: 3 } } }))).toBe('lines 4–6');
    expect(pendingPlace(pending({}))).toBe('whole file');
    expect(pendingPlace(pending({ reply: { thread: 12, parent: 1 } }))).toBe('reply');
  });
});

describe('keepUnchanged', () => {
  const thread = (id: number, status: ThreadStatus, comments: string[]) =>
    ({ id, status, path: '/a.cs', comments: comments.map((content, index) => ({ id: index + 1, content })) }) as unknown as Thread;

  it('returns the list it had when nothing changed', () => {
    const before = [thread(1, 'active', ['a']), thread(2, 'fixed', ['b'])];
    expect(keepUnchanged(before, [thread(1, 'active', ['a']), thread(2, 'fixed', ['b'])])).toBe(before);
  });

  it('keeps the threads that did not change and takes the others', () => {
    const before = [thread(1, 'active', ['a']), thread(2, 'active', ['b'])];
    const after = [thread(1, 'active', ['a']), thread(2, 'active', ['b', 'reply']), thread(3, 'active', ['new'])];
    const merged = keepUnchanged(before, after);
    expect(merged[0]).toBe(before[0]);
    expect(merged[1]).toBe(after[1]);
    expect(merged[2]).toBe(after[2]);
  });

  it('drops the threads that are gone and follows a status change', () => {
    const before = [thread(1, 'active', ['a']), thread(2, 'active', ['b'])];
    const merged = keepUnchanged(before, [thread(2, 'fixed', ['b'])]);
    expect(merged.map((item) => `${item.id}:${item.status}`)).toEqual(['2:fixed']);
  });
});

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

describe('conversations', () => {
  const thread = (id: number, path: string, status: ThreadStatus, pendingId?: string) => ({ id, path, status, pendingId }) as unknown as Thread;
  const byPath = new Map([
    ['/b.cs', [thread(1, '/b.cs', 'fixed'), thread(2, '/b.cs', 'active')]],
    ['/a.cs', [thread(3, '/a.cs', 'pending'), thread(4, '/a.cs', 'active', 'draft')]],
    ['/hidden.cs', [thread(5, '/hidden.cs', 'active')]],
  ]);

  it('splits the threads of the listed files, in the order of the files', () => {
    const talk = conversations(['/a.cs', '/b.cs', '/none.cs'], byPath);
    expect(talk.open.map((item) => item.id)).toEqual([3, 2]);
    expect(talk.resolved.map((item) => item.id)).toEqual([1]);
  });

  it('counts the open conversations of each file', () => {
    const talk = conversations(['/a.cs', '/b.cs', '/hidden.cs'], byPath);
    expect([...openCounts(talk.open)]).toEqual([
      ['/a.cs', 1],
      ['/b.cs', 1],
      ['/hidden.cs', 1],
    ]);
    expect(openCounts([]).size).toBe(0);
  });
});

describe('threadLines', () => {
  const thread = (over: Partial<Thread>) => ({ side: 'right', line: 4, endLine: 4, endOffset: 8, ...over }) as Thread;

  it('names the lines a conversation sits on', () => {
    expect(threadLines(thread({}))).toBe('line 4');
    expect(threadLines(thread({ endLine: 6 }))).toBe('lines 4–6');
    expect(threadLines(thread({ endLine: 6, endOffset: 1 }))).toBe('lines 4–5');
    expect(threadLines(thread({ side: 'file', line: 0, endLine: 0 }))).toBe('whole file');
  });
});

describe('rangeLines', () => {
  const range = (line: number, endLine: number, endOffset: number) => ({ side: 'right' as const, start: { line, offset: 1 }, end: { line: endLine, offset: endOffset } });

  it('names the lines of a pending comment, without the line it only touches', () => {
    expect(rangeLines(range(9, 9, 20))).toBe('line 9');
    expect(rangeLines(range(9, 12, 20))).toBe('lines 9–12');
    expect(rangeLines(range(9, 12, 1))).toBe('lines 9–11');
    expect(rangeLines(range(9, 10, 1))).toBe('line 9');
  });
});
