import { describe, expect, it } from 'vitest';
import { computeDiff, hidesLines, hunkHeader, lastMarkedRow, layout, lineStats, splitLines, toSplitRows } from '../src/content/model/diff';

const numbered = (count: number, prefix = 'line') => Array.from({ length: count }, (_, i) => `${prefix} ${i + 1}`);

describe('splitLines', () => {
  it('strips the BOM, carriage returns and the trailing newline', () => {
    expect(splitLines('﻿a\r\nb\r\n')).toEqual(['a', 'b']);
  });

  it('keeps inner empty lines', () => {
    expect(splitLines('a\n\nb')).toEqual(['a', '', 'b']);
  });

  it('returns nothing for an empty file', () => {
    expect(splitLines('')).toEqual([]);
  });
});

describe('computeDiff', () => {
  it('counts additions and deletions with line numbers on both sides', () => {
    const model = computeDiff(['a', 'b', 'c'], ['a', 'B', 'c', 'd']);
    expect(model.added).toBe(2);
    expect(model.deleted).toBe(1);
    expect(model.lines.map((l) => [l.kind, l.oldNo, l.newNo])).toEqual([
      ['ctx', 1, 1],
      ['del', 2, null],
      ['add', null, 2],
      ['ctx', 3, 3],
      ['add', null, 4],
    ]);
  });

  it('highlights only the changed words of a modified line', () => {
    const before = '    coalesce(sum(igt.BettingTaxAmount), 0) as TotalBettingTax';
    const model = computeDiff([before], [`${before},`]);
    const removed = model.lines.find((l) => l.kind === 'del');
    const added = model.lines.find((l) => l.kind === 'add');
    expect(removed?.marks).not.toBeNull();
    expect(added?.marks?.some(([start, end]) => added.text.slice(start, end).includes(','))).toBe(true);
    expect(added?.marks?.every(([start, end]) => end - start < before.length)).toBe(true);
  });

  it('does not highlight words when lines are unrelated', () => {
    const model = computeDiff(['public int Count { get; set; }'], ['return results.Where(x => x.IsValid);']);
    expect(model.lines.every((l) => l.marks === null)).toBe(true);
  });

  it('treats whitespace-only changes as context when asked to', () => {
    const model = computeDiff(['if (a) {', '  b();', '}'], ['if (a) {', '    b();', '}'], true);
    expect(model.added).toBe(0);
    expect(model.deleted).toBe(0);
    expect(model.lines[1].text).toBe('    b();');
  });
});

describe('lineStats', () => {
  it('counts added and deleted lines like the full diff', () => {
    const before = ['a', 'b', 'c', 'd'];
    const after = ['a', 'B', 'c', 'd', 'e'];
    const model = computeDiff(before, after);
    expect(lineStats(before, after)).toEqual({ added: model.added, deleted: model.deleted });
    expect(lineStats([], ['x', 'y'])).toEqual({ added: 2, deleted: 0 });
    expect(lineStats(['x'], [])).toEqual({ added: 0, deleted: 1 });
  });
});

describe('computeDiff guards', () => {
  it('bounds the word diff on dense lines', () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const dense = () => Array.from({ length: 950 }, () => '(){}[];,.=+-*/<>!?'[Math.floor(random() * 18)]).join('');
    const before = Array.from({ length: 40 }, dense);
    const after = Array.from({ length: 40 }, dense);
    const start = performance.now();
    const model = computeDiff(before, after);
    expect(performance.now() - start).toBeLessThan(2000);
    expect(model.lines.filter((line) => line.kind !== 'ctx')).toHaveLength(80);
  });
});

describe('layout', () => {
  it('shows three lines of context and collapses the rest', () => {
    const before = numbered(40);
    const after = [...before];
    after[19] = 'changed';
    const model = computeDiff(before, after);
    const items = layout(model.lines, 3, new Set(), new Map());
    const lines = items.filter((i) => i.type === 'line');
    expect(lines).toHaveLength(8);
    const hunks = items.filter((i) => i.type === 'hunk');
    expect(hunks).toHaveLength(2);
    expect(hunks[0]).toMatchObject({ type: 'hunk', up: true, down: false });
    expect(hunks[0].type === 'hunk' && hunks[0].header.startsWith('@@ -17,7 +17,7 @@')).toBe(true);
    expect(hunks[1]).toMatchObject({ type: 'hunk', up: false, down: true, header: '' });
  });

  it('reveals hidden lines when a gap is expanded', () => {
    const before = numbered(60);
    const after = [...before];
    after[49] = 'changed';
    const model = computeDiff(before, after);
    const collapsed = layout(model.lines, 3, new Set(), new Map());
    const gap = collapsed.find((i) => i.type === 'hunk' && i.hidden > 0);
    expect(gap?.type === 'hunk' && gap.hidden).toBe(46);
    const expanded = layout(model.lines, 3, new Set(), new Map([[0, { top: 0, bottom: 20 }]]));
    expect(expanded.filter((i) => i.type === 'line').length).toBe(collapsed.filter((i) => i.type === 'line').length + 20);
  });

  it('keeps commented context lines visible', () => {
    const before = numbered(40);
    const after = [...before];
    after[0] = 'changed';
    const model = computeDiff(before, after);
    const pinnedIndex = model.lines.findIndex((l) => l.newNo === 30);
    const items = layout(model.lines, 3, new Set([pinnedIndex]), new Map());
    expect(items.some((i) => i.type === 'line' && i.index === pinnedIndex)).toBe(true);
  });

  it('returns no items when nothing changed', () => {
    const model = computeDiff(['a'], ['a']);
    expect(layout(model.lines, 3, new Set(), new Map())).toEqual([]);
  });

  it('shows every line of the file with unlimited context', () => {
    const before = numbered(60);
    const after = [...before];
    after[29] = 'changed';
    const model = computeDiff(before, after);
    const items = layout(model.lines, Infinity, new Set(), new Map());
    expect(items.filter((i) => i.type === 'line')).toHaveLength(model.lines.length);
    expect(items.filter((i) => i.type === 'hunk')).toEqual([expect.objectContaining({ hidden: 0, header: expect.stringMatching(/^@@ -1,60 \+1,60 @@/) })]);
  });
});

describe('lastMarkedRow', () => {
  it('finds the last changed or pinned row of the whole file', () => {
    const before = numbered(60);
    const after = [...before];
    after[9] = 'changed';
    const model = computeDiff(before, after);
    const items = layout(model.lines, Infinity, new Set(), new Map());
    const changed = items.findIndex((i) => i.type === 'line' && model.lines[i.index].kind === 'add');
    expect(lastMarkedRow(items, model.lines, new Set())).toBe(changed);
    const pinned = model.lines.findIndex((l) => l.newNo === 50);
    expect(lastMarkedRow(items, model.lines, new Set([pinned]))).toBe(items.findIndex((i) => i.type === 'line' && i.index === pinned));
    const rows = toSplitRows(items, model.lines);
    expect(rows[lastMarkedRow(rows, model.lines, new Set())]).toMatchObject({ type: 'pair', right: model.lines.findIndex((l) => l.kind === 'add') });
  });
});

describe('hidesLines', () => {
  it('tells whether the diff collapses unchanged lines', () => {
    const before = numbered(40);
    const long = [...before];
    long[19] = 'changed';
    expect(hidesLines(computeDiff(before, long).lines)).toBe(true);
    const short = before.slice(0, 5);
    const edited = [...short];
    edited[2] = 'changed';
    expect(hidesLines(computeDiff(short, edited).lines)).toBe(false);
    expect(hidesLines(computeDiff(['a'], ['a']).lines)).toBe(false);
  });
});

describe('hunkHeader', () => {
  it('describes a brand new file', () => {
    const model = computeDiff([], ['a', 'b', 'c']);
    expect(hunkHeader(model.lines, 0, model.lines.length)).toBe('@@ -0,0 +1,3 @@');
  });

  it('adds the enclosing declaration as context', () => {
    const before = ['public class Handler', '{', ...numbered(10, '    x'), '}'];
    const after = [...before];
    after[9] = '    changed';
    const model = computeDiff(before, after);
    const items = layout(model.lines, 3, new Set(), new Map());
    const header = items.find((i) => i.type === 'hunk' && i.header);
    expect(header?.type === 'hunk' && header.header.endsWith('public class Handler')).toBe(true);
  });
});

describe('toSplitRows', () => {
  it('pairs removed and added lines side by side', () => {
    const model = computeDiff(['a', 'b', 'c'], ['a', 'x', 'y', 'c']);
    const rows = toSplitRows(layout(model.lines, 3, new Set(), new Map()), model.lines).filter((r) => r.type === 'pair');
    expect(rows.map((r) => (r.type === 'pair' ? [r.left !== null, r.right !== null] : null))).toEqual([
      [true, true],
      [true, true],
      [false, true],
      [true, true],
    ]);
  });
});
