import type { DiffLine, Range } from './diff';
import type { CommentRange, Side, Thread } from './types';

export interface UpdateRange {
  from: number;
  to: number;
}

export function toggleUpdate(range: UpdateRange, id: number, last: number, extend: boolean, anchor: number | null): UpdateRange {
  if (extend && anchor !== null) return { from: Math.min(anchor, id), to: Math.max(anchor, id) };
  if (last > 1 && range.from <= 1 && range.to >= last) return { from: id, to: id };
  const inside = id >= range.from && id <= range.to;
  if (!inside) return { from: Math.min(range.from, id), to: Math.max(range.to, id) };
  if (range.from === range.to) return { from: 1, to: last };
  if (id === range.from) return { from: id + 1, to: range.to };
  if (id === range.to) return { from: range.from, to: id - 1 };
  return { from: id, to: id };
}

export function rangeLabel(range: UpdateRange, last: number): string {
  if (range.from <= 1 && range.to >= last) return 'All changes';
  if (range.from === range.to) return `Update ${range.to}`;
  return `Updates ${range.from}–${range.to}`;
}

export function sinceReview(last: number, reviewed: number | null): UpdateRange | null {
  if (reviewed === null || reviewed < 1 || reviewed >= last) return null;
  return { from: reviewed + 1, to: last };
}

export function sameRange(a: UpdateRange, b: UpdateRange | null): boolean {
  return !!b && a.from === b.from && a.to === b.to;
}

export interface Anchor {
  text: string;
  start: number;
  end: number;
}

const WHOLE_LINE = Number.MAX_SAFE_INTEGER;
const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));

export function threadSpan(thread: Thread): { first: number; last: number; endOffset: number } {
  const last = Math.max(thread.line, thread.endLine);
  if (last > thread.line && thread.endOffset <= 1) return { first: thread.line, last: last - 1, endOffset: WHOLE_LINE };
  return { first: thread.line, last, endOffset: thread.endOffset };
}

export function threadAnchor(thread: Thread, texts: string[] | null): Anchor | null {
  if (!texts || texts.length === 0) return null;
  const span = threadSpan(thread);
  const complete = texts.length === span.last - span.first + 1;
  const text = texts.join('\n');
  const lastText = texts[texts.length - 1];
  const start = clamp(thread.startOffset - 1, texts[0].length);
  const end = text.length - lastText.length + clamp((complete ? span.endOffset : WHOLE_LINE) - 1, lastText.length);
  if (end <= start) return { text, start: 0, end: text.length };
  return { text, start, end };
}

export function isPartial(anchor: Anchor): boolean {
  return anchor.start > 0 || anchor.end < anchor.text.length;
}

export function coversLines(anchor: Anchor): boolean {
  return !/\S/.test(anchor.text.slice(0, anchor.start)) && !/\S/.test(anchor.text.slice(anchor.end));
}

export function appliedRange(anchor: Anchor | null, value: string): [number, number] | null {
  if (!anchor || !value.trim()) return null;
  if (!isPartial(anchor)) return anchor.text === value ? [0, value.length] : null;
  return anchor.text.slice(anchor.start, anchor.end) === value ? [anchor.start, anchor.end] : null;
}

export function applySuggestion(anchor: Anchor, suggestion: string): string[] {
  if (!isPartial(anchor)) return suggestion.split('\n');
  return `${anchor.text.slice(0, anchor.start)}${suggestion}${anchor.text.slice(anchor.end)}`.split('\n');
}

export function rangesByLine(texts: string[], start: number, end: number): Range[][] {
  let base = 0;
  return texts.map((text) => {
    const from = Math.max(start, base) - base;
    const to = Math.min(end, base + text.length) - base;
    base += text.length + 1;
    return to > from ? [[from, to] as Range] : [];
  });
}

export interface LinePoint {
  index: number;
  offset: number;
}

export interface CommentTarget {
  side: Side;
  start: LinePoint;
  end: LinePoint;
}

export function onSide(line: DiffLine, side: Side): boolean {
  return side === 'left' ? line.kind !== 'add' : line.kind !== 'del';
}

function sideOf(line: DiffLine): Side | null {
  return line.kind === 'del' ? 'left' : line.kind === 'add' ? 'right' : null;
}

function targetIndexes(lines: DiffLine[], target: CommentTarget): number[] {
  const indexes: number[] = [];
  for (let i = target.start.index; i <= target.end.index; i++) if (lines[i] && onSide(lines[i], target.side)) indexes.push(i);
  return indexes;
}

export function lineTarget(lines: DiffLine[], index: number, side: Side): CommentTarget {
  return { side, start: { index, offset: 0 }, end: { index, offset: lines[index].text.length } };
}

export function resolveTarget(lines: DiffLine[], side: Side | null, from: LinePoint, to: LinePoint): CommentTarget | null {
  const forward = from.index < to.index || (from.index === to.index && from.offset <= to.offset);
  const [a, b] = forward ? [from, to] : [to, from];
  if (!lines[a.index] || !lines[b.index]) return null;
  let resolved = side;
  if (!resolved) {
    const first = sideOf(lines[a.index]);
    const last = sideOf(lines[b.index]);
    if (first && last && first !== last) return null;
    resolved = first ?? last ?? 'right';
  }
  const indexes = targetIndexes(lines, { side: resolved, start: a, end: b });
  if (indexes.length === 0) return null;
  const texts = indexes.map((i) => lines[i].text);
  const bases: number[] = [];
  let total = 0;
  for (const text of texts) {
    bases.push(total);
    total += text.length + 1;
  }
  const lastIndex = indexes.length - 1;
  const joined = texts.join('\n');
  let start = indexes[0] === a.index ? clamp(a.offset, texts[0].length) : 0;
  let end = bases[lastIndex] + (indexes[lastIndex] === b.index ? clamp(b.offset, texts[lastIndex].length) : texts[lastIndex].length);
  while (start < end && /\s/.test(joined[start])) start++;
  while (end > start && /\s/.test(joined[end - 1])) end--;
  if (end <= start) return null;
  let first = 0;
  while (first < lastIndex && bases[first + 1] <= start) first++;
  let last = lastIndex;
  while (last > 0 && bases[last] >= end) last--;
  return {
    side: resolved,
    start: { index: indexes[first], offset: start - bases[first] },
    end: { index: indexes[last], offset: end - bases[last] },
  };
}

export function targetAnchor(lines: DiffLine[], target: CommentTarget): Anchor {
  const indexes = targetIndexes(lines, target);
  const texts = indexes.map((i) => lines[i].text);
  const text = texts.join('\n');
  const lastText = texts[texts.length - 1] ?? '';
  return { text, start: clamp(target.start.offset, texts[0]?.length ?? 0), end: text.length - lastText.length + clamp(target.end.offset, lastText.length) };
}

export function targetText(lines: DiffLine[], target: CommentTarget): string {
  const anchor = targetAnchor(lines, target);
  return anchor.text.slice(anchor.start, anchor.end);
}

export function anchorRanges(lines: DiffLine[], indexes: number[], anchor: Anchor): Map<number, Range[]> {
  const ranges = new Map<number, Range[]>();
  rangesByLine(
    indexes.map((i) => lines[i].text),
    anchor.start,
    anchor.end,
  ).forEach((list, k) => {
    if (list.length) ranges.set(indexes[k], list);
  });
  return ranges;
}

export function targetRanges(lines: DiffLine[], target: CommentTarget): Map<number, Range[]> {
  const anchor = targetAnchor(lines, target);
  return isPartial(anchor) ? anchorRanges(lines, targetIndexes(lines, target), anchor) : new Map();
}

export function targetRange(lines: DiffLine[], target: CommentTarget): CommentRange | null {
  const key = target.side === 'left' ? 'oldNo' : 'newNo';
  const startLine = lines[target.start.index]?.[key];
  const endLine = lines[target.end.index]?.[key];
  if (startLine == null || endLine == null) return null;
  return {
    side: target.side,
    start: { line: startLine, offset: target.start.offset + 1 },
    end: { line: endLine, offset: target.end.offset + 1 },
  };
}
