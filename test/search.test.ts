import { describe, expect, it } from 'vitest';
import { findMatches, findRanges, MAX_MATCHES, normalizeQuery, stepMatch } from '../src/content/model/search';

describe('search', () => {
  it('ignores queries shorter than two characters and case', () => {
    expect(normalizeQuery(' a ')).toBe('');
    expect(normalizeQuery(' Vendor ')).toBe('vendor');
  });

  it('finds every occurrence in a line without overlapping', () => {
    expect(findRanges('aaaa Vendor vendor', 'vendor')).toEqual([
      [5, 11],
      [12, 18],
    ]);
    expect(findRanges('aaaa', 'aa')).toEqual([
      [0, 2],
      [2, 4],
    ]);
    expect(findRanges('text', '')).toEqual([]);
  });

  it('lists matches in file and line order', () => {
    const files = [
      { path: '/a.cs', lines: [{ text: 'using Vendor;' }, { text: 'class A {}' }] },
      { path: '/b.cs', lines: [{ text: 'no match' }, { text: 'var vendor = 1;' }] },
    ];
    expect(findMatches(files, 'vendor')).toEqual([
      { path: '/a.cs', index: 0 },
      { path: '/b.cs', index: 1 },
    ]);
  });

  it('keeps the matches of shown files within the limit, in file order', () => {
    const lines = (count: number) => Array.from({ length: count }, () => ({ text: 'vendor' }));
    const files = [
      { path: '/hidden.cs', lines: lines(MAX_MATCHES), hidden: true },
      { path: '/shown.cs', lines: lines(3) },
    ];
    const matches = findMatches(files, 'vendor');
    expect(matches).toHaveLength(MAX_MATCHES);
    expect(matches[0]).toEqual({ path: '/hidden.cs', index: 0 });
    expect(matches.filter((match) => match.path === '/shown.cs')).toHaveLength(3);
    expect(matches.at(-1)).toEqual({ path: '/shown.cs', index: 2 });
  });

  it('steps from the current match, even when it left the list', () => {
    const order = new Map([
      ['/a.cs', 0],
      ['/b.cs', 1],
      ['/c.cs', 2],
    ]);
    const matches = [
      { path: '/a.cs', index: 1 },
      { path: '/b.cs', index: 4 },
      { path: '/c.cs', index: 2 },
    ];
    expect(stepMatch(matches, null, 1, order)).toBe(0);
    expect(stepMatch(matches, null, -1, order)).toBe(2);
    expect(stepMatch(matches, { path: '/b.cs', index: 4 }, 1, order)).toBe(2);
    expect(stepMatch(matches, { path: '/b.cs', index: 4 }, -1, order)).toBe(0);
    expect(stepMatch(matches, { path: '/c.cs', index: 2 }, 1, order)).toBe(0);
    expect(stepMatch(matches, { path: '/a.cs', index: 1 }, -1, order)).toBe(2);
    expect(stepMatch(matches, { path: '/b.cs', index: 2 }, 1, order)).toBe(1);
    expect(stepMatch(matches, { path: '/b.cs', index: 2 }, -1, order)).toBe(0);
    expect(stepMatch(matches, { path: '/b.cs', index: 9 }, 1, order)).toBe(2);
    expect(stepMatch(matches, { path: '/c.cs', index: 5 }, 1, order)).toBe(0);
    expect(stepMatch(matches, { path: '/a.cs', index: 0 }, -1, order)).toBe(2);
    expect(stepMatch(matches, { path: '/gone.cs', index: 3 }, 1, order)).toBe(0);
  });
});
