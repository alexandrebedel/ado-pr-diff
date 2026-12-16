import type { DiffLine, Range } from './diff';
import { spanIndexes } from './links';
import { anchorRanges, coversLines, onSide, threadAnchor, threadSpan, type Anchor } from './selection';
import type { Thread } from './types';

const CONTEXT = 3;
const MOST = 12;

export interface Snippet {
  first: number;
  last: number;
  anchor: Anchor | null;
  whole: ReadonlySet<number>;
  parts: ReadonlyMap<number, Range[]>;
}

export function snippetOf(lines: DiffLine[], thread: Thread): Snippet | null {
  if (thread.side === 'file') return null;
  const { side } = thread;
  const span = threadSpan(thread);
  const found = spanIndexes(lines, { side, start: span.first, end: span.last });
  if (!found) return null;
  const indexes: number[] = [];
  for (let index = found.first; index <= found.last; index++) if (onSide(lines[index], side)) indexes.push(index);
  const anchor = threadAnchor(
    thread,
    indexes.map((index) => lines[index].text),
  );
  const whole = !anchor || coversLines(anchor);
  return {
    ...found,
    anchor,
    whole: new Set(whole ? indexes : []),
    parts: anchor && !whole ? anchorRanges(lines, indexes, anchor) : new Map(),
  };
}

export function snippetWindow(total: number, snippet: Pick<Snippet, 'first' | 'last'>, up: number, down: number): { from: number; to: number } {
  const start = Math.min(snippet.last, Math.max(snippet.first - CONTEXT, snippet.last - MOST + 1));
  return { from: Math.max(0, start - up), to: Math.min(total, snippet.last + 1 + down) };
}

export function snippetRows(thread: Thread): number {
  if (thread.side === 'file') return 0;
  const { first, last } = threadSpan(thread);
  return Math.min(MOST, last - first + 1 + Math.min(CONTEXT, Math.max(0, first - 1)));
}
