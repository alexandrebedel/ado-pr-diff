import { describe, expect, it } from 'vitest';
import { computeDiff } from '../src/content/model/diff';
import { snippetOf, snippetRows, snippetWindow } from '../src/content/model/snippet';
import type { Thread } from '../src/content/model/types';

const before = ['one', 'two', 'three', 'four', 'five', 'six'];
const after = ['one', 'two', 'three', 'FOUR', 'five', 'six'];
const { lines } = computeDiff(before, after);

const thread = (over: Partial<Thread>): Thread => ({
  id: 1,
  status: 'active',
  path: '/a.cs',
  side: 'right',
  line: 4,
  startOffset: 1,
  endLine: 4,
  endOffset: 5,
  comments: [],
  mentions: {},
  ...over,
});

const texts = (indexes: Iterable<number>) => [...indexes].map((index) => lines[index].text);

describe('snippetOf', () => {
  it('points to the commented lines of the right side', () => {
    const snippet = snippetOf(lines, thread({ endLine: 5 }));
    expect(texts(snippet?.whole ?? [])).toEqual(['FOUR', 'five']);
    expect(snippet?.anchor).not.toBeNull();
  });

  it('reads left-side threads in the old version', () => {
    expect(texts(snippetOf(lines, thread({ side: 'left' }))?.whole ?? [])).toEqual(['four']);
  });

  it('marks the part a thread was written on instead of the whole line', () => {
    const snippet = snippetOf(lines, thread({ startOffset: 2, endOffset: 4 }));
    expect(snippet?.whole.size).toBe(0);
    expect([...(snippet?.parts.values() ?? [])]).toHaveLength(1);
  });

  it('has nothing to show for file threads and lines that are not there', () => {
    expect(snippetOf(lines, thread({ side: 'file', line: 0, endLine: 0 }))).toBeNull();
    expect(snippetOf(lines, thread({ line: 40, endLine: 41 }))).toBeNull();
  });
});

describe('snippetWindow', () => {
  it('shows three lines before the commented ones', () => {
    expect(snippetWindow(100, { first: 20, last: 21 }, 0, 0)).toEqual({ from: 17, to: 22 });
    expect(snippetWindow(100, { first: 1, last: 1 }, 0, 0)).toEqual({ from: 0, to: 2 });
  });

  it('keeps the end of a long range', () => {
    expect(snippetWindow(100, { first: 20, last: 60 }, 0, 0)).toEqual({ from: 49, to: 61 });
  });

  it('expands up and down within the file', () => {
    expect(snippetWindow(100, { first: 20, last: 21 }, 10, 5)).toEqual({ from: 7, to: 27 });
    expect(snippetWindow(30, { first: 20, last: 21 }, 40, 40)).toEqual({ from: 0, to: 30 });
  });
});

describe('snippetRows', () => {
  it('reserves the height of the excerpt before it loads', () => {
    expect(snippetRows(thread({ line: 20, endLine: 21 }))).toBe(5);
    expect(snippetRows(thread({ line: 1, endLine: 1 }))).toBe(1);
    expect(snippetRows(thread({ line: 20, endLine: 80 }))).toBe(12);
    expect(snippetRows(thread({ side: 'file', line: 0, endLine: 0 }))).toBe(0);
  });
});
