import { describe, expect, it } from 'vitest';
import { computeDiff } from '../src/content/model/diff';
import {
  anchorRanges,
  appliedRange,
  applySuggestion,
  coversLines,
  lineTarget,
  rangeLabel,
  rangesByLine,
  resolveTarget,
  sameRange,
  sinceReview,
  targetRange,
  targetRanges,
  targetText,
  threadAnchor,
  threadSpan,
  toggleUpdate,
} from '../src/content/model/selection';
import type { Thread } from '../src/content/model/types';

const thread = (startOffset: number, endOffset: number, endLine = 10): Thread => ({
  id: 1,
  status: 'active',
  path: '/a.cs',
  side: 'right',
  line: 10,
  startOffset,
  endLine,
  endOffset,
  comments: [],
  mentions: {},
});

describe('toggleUpdate', () => {
  const all = { from: 1, to: 5 };

  it('narrows to a single update from all changes', () => {
    expect(toggleUpdate({ from: 3, to: 3 }, 5, 5, false, null)).toEqual({ from: 3, to: 5 });
    expect(toggleUpdate(all, 3, 5, false, null)).toEqual({ from: 3, to: 3 });
  });

  it('extends a range to include an unchecked update and fills the gap', () => {
    expect(toggleUpdate({ from: 2, to: 2 }, 4, 5, false, null)).toEqual({ from: 2, to: 4 });
  });

  it('shrinks from either end and returns to all changes when the last one is unchecked', () => {
    expect(toggleUpdate({ from: 2, to: 4 }, 2, 5, false, null)).toEqual({ from: 3, to: 4 });
    expect(toggleUpdate({ from: 2, to: 4 }, 4, 5, false, null)).toEqual({ from: 2, to: 3 });
    expect(toggleUpdate({ from: 3, to: 3 }, 3, 5, false, null)).toEqual(all);
  });

  it('selects a range with shift', () => {
    expect(toggleUpdate({ from: 2, to: 2 }, 5, 5, true, 2)).toEqual({ from: 2, to: 5 });
  });

  it('picks the clicked update from all changes, first and last included', () => {
    expect(toggleUpdate(all, 5, 5, false, null)).toEqual({ from: 5, to: 5 });
    expect(toggleUpdate(all, 1, 5, false, null)).toEqual({ from: 1, to: 1 });
    expect(toggleUpdate({ from: 1, to: 1 }, 1, 1, false, null)).toEqual({ from: 1, to: 1 });
  });

  it('marks a suggestion as applied only when the commented text equals it', () => {
    const anchor = { text: 'var list = this.items.ToList();', start: 11, end: 30 };
    expect(appliedRange(anchor, 'this.items')).toBeNull();
    expect(appliedRange(anchor, 'this.items.ToList()')).toEqual([11, 30]);
    expect(appliedRange({ text: 'string? name', start: 0, end: 7 }, 'string')).toBeNull();
    expect(appliedRange({ text: 'a', start: 0, end: 1 }, 'a')).toEqual([0, 1]);
    expect(appliedRange(null, 'a')).toBeNull();
  });

  it('ignores a comment target that points past the end of the diff', () => {
    const model = computeDiff(['a', 'b'], ['a', 'c']);
    const stale = { side: 'right' as const, start: { index: 1, offset: 0 }, end: { index: 40, offset: 1 } };
    expect(() => targetRanges(model.lines, stale)).not.toThrow();
  });

  it('labels the selection', () => {
    expect(rangeLabel(all, 5)).toBe('All changes');
    expect(rangeLabel({ from: 4, to: 4 }, 5)).toBe('Update 4');
    expect(rangeLabel({ from: 2, to: 4 }, 5)).toBe('Updates 2–4');
  });
});

describe('suggestions', () => {
  const line = '    .Where(t => !t.Deleted)';

  it('anchors a thread on the selected part of its line', () => {
    expect(threadAnchor(thread(17, 27), [line])).toEqual({ text: line, start: 16, end: 26 });
  });

  it('falls back to the whole line when the range is empty or its other lines are missing', () => {
    expect(threadAnchor(thread(1, 1), [line])).toEqual({ text: line, start: 0, end: line.length });
    expect(threadAnchor(thread(5, 3, 12), [line])).toEqual({ text: line, start: 4, end: line.length });
  });

  it('anchors a thread over several lines', () => {
    const anchor = threadAnchor(thread(2, 3, 12), ['a1', 'b22', 'c333'])!;
    expect(anchor.text.slice(anchor.start, anchor.end)).toBe('1\nb22\nc3');
    expect(applySuggestion(anchor, 'X')).toEqual(['aX33']);
  });

  it('ignores an end placed at the start of the next line', () => {
    expect(threadSpan(thread(1, 1, 11))).toEqual({ first: 10, last: 10, endOffset: Number.MAX_SAFE_INTEGER });
    expect(threadAnchor(thread(1, 1, 11), ['abc'])).toEqual({ text: 'abc', start: 0, end: 3 });
  });

  it('replaces only the selected part with the suggestion', () => {
    const anchor = threadAnchor(thread(17, 27), [line])!;
    expect(applySuggestion(anchor, 't.Deleted == false')).toEqual(['    .Where(t => t.Deleted == false)']);
  });

  it('replaces whole lines when the comment covers the line', () => {
    const anchor = threadAnchor(thread(1, line.length + 1), [line])!;
    expect(applySuggestion(anchor, 'a\nb')).toEqual(['a', 'b']);
  });

  it('counts a thread as covering its lines when only spaces are left out', () => {
    expect(coversLines(threadAnchor(thread(1, 1), [line])!)).toBe(true);
    expect(coversLines(threadAnchor(thread(5, line.length + 1), [line])!)).toBe(true);
    expect(coversLines(threadAnchor(thread(5, 4, 12), [line, '', '  }'])!)).toBe(true);
    expect(coversLines(threadAnchor(thread(5, 3, 12), [line, '', '  }'])!)).toBe(false);
    expect(coversLines(threadAnchor(thread(17, 27), [line])!)).toBe(false);
  });

  it('splits a range across lines', () => {
    expect(rangesByLine(['ab', 'cde', 'f'], 1, 5)).toEqual([[[1, 2]], [[0, 2]], []]);
  });
});

describe('comment targets', () => {
  const { lines } = computeDiff(
    ['class A', '{', '    var x = 1;', '}'],
    ['class A', '{', '    var groupIds = await Query();', '    return groupIds;', '}'],
  );
  const added = lines.findIndex((l) => l.text === '    var groupIds = await Query();');
  const next = added + 1;
  const removed = lines.findIndex((l) => l.kind === 'del');
  const closing = lines.length - 1;

  it('drops the trailing space of a double-clicked word', () => {
    const target = resolveTarget(lines, null, { index: added, offset: 8 }, { index: added, offset: 17 })!;
    expect(target).toEqual({ side: 'right', start: { index: added, offset: 8 }, end: { index: added, offset: 16 } });
    expect(targetText(lines, target)).toBe('groupIds');
    expect(targetRange(lines, target)).toEqual({ side: 'right', start: { line: 3, offset: 9 }, end: { line: 3, offset: 17 } });
    expect([...targetRanges(lines, target)]).toEqual([[added, [[8, 16]]]]);
  });

  it('accepts a selection made backwards', () => {
    expect(resolveTarget(lines, null, { index: added, offset: 16 }, { index: added, offset: 8 })).toEqual(
      resolveTarget(lines, null, { index: added, offset: 8 }, { index: added, offset: 16 }),
    );
  });

  it('spans several lines', () => {
    const target = resolveTarget(lines, null, { index: added, offset: 8 }, { index: next, offset: 19 })!;
    expect(targetText(lines, target)).toBe('groupIds = await Query();\n    return groupIds');
    expect(targetRange(lines, target)).toEqual({ side: 'right', start: { line: 3, offset: 9 }, end: { line: 4, offset: 20 } });
  });

  it('pulls a selection ending at the start of the next line back to the previous one', () => {
    const target = resolveTarget(lines, null, { index: added, offset: 0 }, { index: next, offset: 0 })!;
    expect(target).toEqual({ side: 'right', start: { index: added, offset: 4 }, end: { index: added, offset: lines[added].text.length } });
  });

  it('rejects whitespace and selections mixing both sides', () => {
    expect(resolveTarget(lines, null, { index: added, offset: 0 }, { index: added, offset: 4 })).toBeNull();
    expect(resolveTarget(lines, null, { index: removed, offset: 4 }, { index: added, offset: 8 })).toBeNull();
  });

  it('uses the old line numbers on the left side', () => {
    const target = resolveTarget(lines, 'left', { index: closing, offset: 0 }, { index: closing, offset: 1 })!;
    expect(targetRange(lines, target)).toEqual({ side: 'left', start: { line: 4, offset: 1 }, end: { line: 4, offset: 2 } });
  });

  it('splits the range of a thread over its lines', () => {
    expect([...anchorRanges(lines, [added, next], threadAnchor(thread(1, 1, 12), [lines[added].text, lines[next].text])!)]).toEqual([
      [added, [[0, lines[added].text.length]]],
      [next, [[0, lines[next].text.length]]],
    ]);
    expect([...anchorRanges(lines, [added], threadAnchor(thread(9, 17), [lines[added].text])!)]).toEqual([[added, [[8, 16]]]]);
  });

  it('comments on the whole line without highlighting it', () => {
    const target = lineTarget(lines, added, 'right');
    expect(targetText(lines, target)).toBe(lines[added].text);
    expect(targetRanges(lines, target).size).toBe(0);
  });
});

describe('sinceReview', () => {
  it('covers the updates pushed after the last review', () => {
    expect(sinceReview(5, 2)).toEqual({ from: 3, to: 5 });
    expect(sinceReview(5, 4)).toEqual({ from: 5, to: 5 });
  });

  it('has nothing to show without a review, or when nothing was pushed since', () => {
    expect(sinceReview(5, null)).toBeNull();
    expect(sinceReview(5, 5)).toBeNull();
    expect(sinceReview(5, 7)).toBeNull();
    expect(sinceReview(5, 0)).toBeNull();
  });
});

describe('sameRange', () => {
  it('compares two ranges of updates', () => {
    expect(sameRange({ from: 3, to: 5 }, { from: 3, to: 5 })).toBe(true);
    expect(sameRange({ from: 3, to: 5 }, { from: 2, to: 5 })).toBe(false);
    expect(sameRange({ from: 3, to: 5 }, null)).toBe(false);
  });
});
