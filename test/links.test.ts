import { describe, expect, it } from 'vitest';
import type { DiffLine } from '../src/content/model/diff';
import { formatLineSpan, initialComparison, lineLink, parseComparison, parseLineSpan, spanIndexes, spanLabel } from '../src/content/model/links';
import type { Iteration } from '../src/content/model/types';

const route = { origin: 'https://dev.azure.com', base: '/org', org: 'org', project: 'Project%20One', repo: 'repo', prId: 7, tab: 'files', path: null, comparison: null, line: null, discussion: null };
const iterations = [1, 2, 3].map((id): Iteration => ({ id, sourceCommit: '', commonCommit: '', date: '', description: '' }));

describe('line spans', () => {
  it('reads single lines and ranges on either side', () => {
    expect(parseLineSpan('R42')).toEqual({ side: 'right', start: 42, end: 42 });
    expect(parseLineSpan('l7-3')).toEqual({ side: 'left', start: 3, end: 7 });
    expect(parseLineSpan('R10-R12')).toEqual({ side: 'right', start: 10, end: 12 });
  });

  it('rejects anything else', () => {
    for (const value of [null, '', '42', 'X1', 'R0', 'R', 'R1-', 'R1-2-3', 'R99999999']) expect(parseLineSpan(value)).toBeNull();
  });

  it('writes spans back in the same format', () => {
    expect(formatLineSpan({ side: 'right', start: 42, end: 42 })).toBe('R42');
    expect(formatLineSpan({ side: 'left', start: 3, end: 7 })).toBe('L3-7');
    expect(spanLabel({ side: 'left', start: 3, end: 7 })).toBe('lines 3-7');
  });
});

describe('comparisons from the URL', () => {
  it('reads the updates Azure DevOps puts in its links', () => {
    expect(parseComparison('5', '2')).toEqual({ base: 2, target: 5 });
    expect(parseComparison('5', null)).toEqual({ base: 0, target: 5 });
    expect(parseComparison('5', '7')).toEqual({ base: 0, target: 5 });
    expect(parseComparison('0', '0')).toBeNull();
    expect(parseComparison('x', '1')).toBeNull();
  });

  it('keeps a linked comparison only when its updates exist', () => {
    expect(initialComparison(iterations, { base: 1, target: 2 })).toEqual({ base: 1, target: 2 });
    expect(initialComparison(iterations, { base: 0, target: 4 })).toEqual({ base: 0, target: 3 });
    expect(initialComparison(iterations, { base: 9, target: 2 })).toEqual({ base: 0, target: 3 });
    expect(initialComparison(iterations, null)).toEqual({ base: 0, target: 3 });
  });
});

describe('lineLink', () => {
  it('builds a link that the native view also understands', () => {
    expect(lineLink(route, { base: 1, target: 3 }, '/src/a b&c.cs', { side: 'right', start: 4, end: 6 })).toBe(
      'https://dev.azure.com/org/Project%20One/_git/repo/pullrequest/7?_a=files&path=/src/a%20b%26c.cs&iteration=3&base=1&line=R4-6',
    );
  });
});

describe('spanIndexes', () => {
  const lines: DiffLine[] = [
    { kind: 'ctx', oldNo: 1, newNo: 1, text: 'a', marks: null },
    { kind: 'del', oldNo: 2, newNo: null, text: 'b', marks: null },
    { kind: 'add', oldNo: null, newNo: 2, text: 'c', marks: null },
    { kind: 'ctx', oldNo: 3, newNo: 3, text: 'd', marks: null },
  ];

  it('finds the diff lines of a span on its side', () => {
    expect(spanIndexes(lines, { side: 'right', start: 2, end: 3 })).toEqual({ first: 2, last: 3 });
    expect(spanIndexes(lines, { side: 'left', start: 2, end: 2 })).toEqual({ first: 1, last: 1 });
    expect(spanIndexes(lines, { side: 'right', start: 8, end: 9 })).toBeNull();
  });
});
