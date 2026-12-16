import { describe, expect, it } from 'vitest';
import { commonIndent, cutTokens, shiftRanges } from '../src/content/model/indent';

describe('commonIndent', () => {
  it('finds the indentation every line shares, blank lines aside', () => {
    expect(commonIndent(['    a', '', '      b', '  '])).toBe(4);
    expect(commonIndent(['\t\ta', '\tb'])).toBe(1);
    expect(commonIndent(['a', '  b'])).toBe(0);
  });

  it('never mixes tabs and spaces', () => {
    expect(commonIndent(['\ta', '    b'])).toBe(0);
    expect(commonIndent(['\t  a', '\t\tb'])).toBe(1);
  });

  it('leaves hidden characters in place', () => {
    expect(commonIndent(['\ufeffvar a'])).toBe(0);
    expect(commonIndent(['  \ufeff', '    a'])).toBe(2);
  });

  it('is zero without any text', () => {
    expect(commonIndent([])).toBe(0);
    expect(commonIndent(['', '   '])).toBe(0);
  });
});

describe('cutTokens', () => {
  it('drops the leading characters across tokens', () => {
    const tokens = [
      { t: '  ', c: null },
      { t: '  var', c: 'k' },
      { t: ' a', c: null },
    ];
    expect(cutTokens(tokens, 4)).toEqual([
      { t: 'var', c: 'k' },
      { t: ' a', c: null },
    ]);
    expect(cutTokens(tokens, 0)).toEqual(tokens);
    expect(cutTokens([{ t: '  ', c: null }], 4)).toEqual([]);
  });
});

describe('shiftRanges', () => {
  it('moves the ranges and drops what the cut removed', () => {
    expect(
      shiftRanges(
        [
          [0, 3],
          [2, 6],
          [8, 10],
        ],
        4,
      ),
    ).toEqual([
      [0, 2],
      [4, 6],
    ]);
  });
});
