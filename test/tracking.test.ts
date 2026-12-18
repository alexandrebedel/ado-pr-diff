import { describe, expect, it } from 'vitest';
import { lineMap, moveThreads, positionKey, threadCommits, trackThread, withOrigin } from '../src/content/model/tracking';
import type { Iteration, Thread } from '../src/content/model/types';

const iteration = (id: number, common = 'base'): Iteration => ({ id, sourceCommit: `S${id}`, commonCommit: common, date: '', description: '' });
const iterations = [iteration(1), iteration(2), iteration(3, 'base2')];

const thread = (patch: Partial<Thread>): Thread => ({
  id: 1,
  status: 'active',
  path: '/a.ts',
  side: 'right',
  line: 2,
  startOffset: 1,
  endLine: 2,
  endOffset: 5,
  comments: [],
  mentions: {},
  ...patch,
});

describe('withOrigin', () => {
  it('leaves threads written on the displayed versions alone', () => {
    expect(withOrigin(thread({ context: { first: 3, second: 3 } }), iterations, { base: 0, target: 3 }).origin).toBeUndefined();
    expect(withOrigin(thread({ side: 'left', context: { first: 2, second: 3 } }), iterations, { base: 2, target: 3 }).origin).toBeUndefined();
  });

  it('points a right-side thread to the source commit it was written on', () => {
    expect(withOrigin(thread({ context: { first: 1, second: 1 } }), iterations, { base: 0, target: 3 }).origin).toBe('s1');
  });

  it('points a left-side thread to the common commit when an iteration was compared with itself', () => {
    expect(withOrigin(thread({ side: 'left', context: { first: 1, second: 1 } }), iterations, { base: 0, target: 3 }).origin).toBe('base');
    expect(withOrigin(thread({ side: 'left', context: { first: 1, second: 1 } }), iterations, { base: 0, target: 2 }).origin).toBeUndefined();
  });

  it('ignores file threads and threads without iterations', () => {
    expect(withOrigin(thread({ side: 'file', context: { first: 1, second: 1 } }), iterations, { base: 0, target: 3 }).origin).toBeUndefined();
    expect(withOrigin(thread({}), iterations, { base: 0, target: 3 }).origin).toBeUndefined();
  });
});

describe('threadCommits', () => {
  it('gives the versions a thread was written on', () => {
    expect(threadCommits(thread({ context: { first: 1, second: 2 } }), iterations)).toEqual({ left: 's1', right: 's2' });
    expect(threadCommits(thread({ context: { first: 3, second: 3 } }), iterations)).toEqual({ left: 'base2', right: 's3' });
  });

  it('reads a thread without iterations in the latest update', () => {
    expect(threadCommits(thread({}), iterations)).toEqual({ left: 'base2', right: 's3' });
    expect(threadCommits(thread({}), [])).toBeNull();
  });

  it('gives nothing for an update it does not know', () => {
    expect(threadCommits(thread({ context: { first: 8, second: 9 } }), iterations)).toBeNull();
  });
});

describe('lineMap', () => {
  it('maps unchanged lines and marks changed ones', () => {
    expect([...(lineMap(['a', 'b', 'c'], ['x', 'a', 'c']) ?? [])]).toEqual([1, -1, 2]);
  });

  it('ignores indentation changes', () => {
    expect([...(lineMap(['  a', 'b'], ['a', '    b']) ?? [])]).toEqual([0, 1]);
  });
});

describe('trackThread', () => {
  const origin = ['one', 'two', 'three', 'four'];
  const track = (item: Thread, right: string[] | null, left: string[] | null = null, from = origin) =>
    trackThread(item, { left: left && lineMap(from, left), right: right && lineMap(from, right) }, { origin: from, shown: { left: left ?? [], right: right ?? [] } });

  it('follows lines that moved on the same side', () => {
    const moved = track(thread({ line: 2, endLine: 3 }), ['zero', 'one', 'two', 'three', 'four']);
    expect(moved).toMatchObject({ side: 'right', line: 3, endLine: 4 });
    expect(moved.outdated).toBeUndefined();
  });

  it('moves to the old side when the line was deleted', () => {
    expect(track(thread({ line: 2 }), ['one', 'four'], ['one', 'two', 'four'])).toMatchObject({ side: 'left', line: 2, endLine: 2 });
  });

  it('marks a thread outdated when its lines exist in neither version', () => {
    expect(track(thread({ line: 2 }), ['one', 'four'], ['one'])).toMatchObject({ outdated: true, origin: undefined });
  });

  it('keeps a range only when it stays in one piece', () => {
    expect(track(thread({ line: 2, endLine: 3 }), ['one', 'two', 'new', 'three', 'four']).outdated).toBe(true);
  });

  it('accepts a selection that ends at the start of the line after the last one', () => {
    expect(track(thread({ line: 4, endLine: 5, endOffset: 1 }), ['zero', ...origin])).toMatchObject({ side: 'right', line: 5, endLine: 6, endOffset: 1 });
  });

  it('keeps the next line out of a selection that ends at its start', () => {
    const from = ['a();', 'b();', 'end();'];
    const item = thread({ line: 1, endLine: 3, startOffset: 1, endOffset: 1 });
    expect(track(item, ['if (x) {', '  a();', '  b();', '  end();', '}'], null, from)).toMatchObject({ line: 2, endLine: 4, endOffset: 1 });
  });

  it('follows a line changed in place, on the same characters', () => {
    const from = ['var partner = Get();', '        if (partner == null)', '        {'];
    const part = thread({ line: 2, endLine: 2, startOffset: 13, endOffset: 20 });
    const fixed = ['var partner = Get();', '        if (partner == null || string.IsNullOrWhiteSpace(partner.Secret))', '        {'];
    const moved = track(part, fixed, null, from);
    expect(moved).toMatchObject({ side: 'right', line: 2, endLine: 2, startOffset: 13, endOffset: 20 });
    expect(moved.outdated).toBeUndefined();
  });

  it('follows a range changed in place after lines were added above', () => {
    expect(track(thread({ line: 2, endLine: 3 }), ['zero', 'one', 'two(x)', 'three(x)', 'four'])).toMatchObject({ side: 'right', line: 3, endLine: 4 });
  });

  it('prefers the unchanged line on the old side to the line that replaced it', () => {
    expect(track(thread({ line: 2 }), ['one', 'two(x)', 'three', 'four'], origin)).toMatchObject({ side: 'left', line: 2 });
  });

  it('puts a line on the last line of a shorter replacement', () => {
    expect(track(thread({ line: 3 }), ['one', 'two(three)', 'four'])).toMatchObject({ side: 'right', line: 2 });
    expect(track(thread({ line: 2, endLine: 3 }), ['one', 'two(three)', 'four']).outdated).toBe(true);
  });

  it('leaves a comment outdated when the line that replaced it is unrelated', () => {
    expect(track(thread({ line: 2 }), ['one', 'return compute(x);', 'three', 'four']).outdated).toBe(true);
  });

  it('follows a changed line on its own side only', () => {
    const from = ['a();', 'call(x);', 'b();'];
    expect(track(thread({ line: 2 }), ['a();', 'b();'], ['a();', 'call(y);', 'b();'], from).outdated).toBe(true);
  });

  it('covers the whole line when the selected characters changed', () => {
    const from = ['if (a) {', '    foo();', '}'];
    const part = thread({ line: 2, endLine: 2, startOffset: 5, endOffset: 11 });
    expect(track(part, ['if (a) {', '    foo(bar);', '}'], null, from)).toMatchObject({ line: 2, endLine: 2, startOffset: 1, endOffset: 14 });
  });

  it('keeps the unchanged end of a range whose first line changed', () => {
    const from = ['x = 1;', 'call(a, b);', 'done();'];
    const range = thread({ line: 2, endLine: 3, startOffset: 6, endOffset: 5 });
    expect(track(range, ['x = 1;', 'call(c, a, b);', 'done();'], null, from)).toMatchObject({ line: 2, endLine: 3, startOffset: 1, endOffset: 5 });
  });

  it('keeps a selection on the same characters when its line is indented again', () => {
    const from = ['if (a) {', '    foo();', '}'];
    const part = thread({ line: 2, endLine: 2, startOffset: 5, endOffset: 11 });
    expect(track(part, ['if (a) {', '        foo();', '}'], null, from)).toMatchObject({ line: 2, startOffset: 9, endOffset: 15 });
    expect(track(part, ['if (a) {', '  foo();', '}'], null, from)).toMatchObject({ line: 2, startOffset: 3, endOffset: 9 });
  });
});

describe('moveThreads', () => {
  const written = thread({ id: 7, origin: 's1' });
  const moved = new Map([[positionKey(written), { side: 'right' as const, line: 9, endLine: 9, startOffset: written.startOffset, endOffset: written.endOffset, outdated: undefined }]]);

  it('keeps the found position when the comments or the status change', () => {
    const answered: Thread = { ...written, status: 'fixed', mentions: { a: 'b' } };
    expect(moveThreads([answered], moved)).toEqual([{ ...answered, line: 9, endLine: 9, origin: undefined, written: answered }]);
  });

  it('holds back a thread until its position is known', () => {
    const other = thread({ id: 8 });
    expect(moveThreads([thread({ id: 9, origin: 's1' }), other], moved)).toEqual([other]);
    expect(moveThreads([{ ...written, line: 3 }], moved)).toEqual([]);
  });
});
