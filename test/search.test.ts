import { describe, expect, it } from 'vitest';
import { findMatches, findRanges, normalizeQuery } from '../src/content/model/search';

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
});
