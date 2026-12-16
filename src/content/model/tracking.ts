import { diffArrays } from 'diff';
import type { Comparison, Iteration, Side, Thread } from './types';

const TRACK_OPTIONS = { timeout: 300, comparator: (a: string, b: string) => a.trim() === b.trim() };

function commitOf(iterations: Iteration[], first: number, second: number, side: Side): string | null {
  const at = (id: number) => iterations.find((item) => item.id === id);
  // Comparing an iteration with itself (or with 0) means comparing it with the common commit.
  const commit = side === 'right' ? at(second)?.sourceCommit : first === second || first === 0 ? at(second)?.commonCommit : at(first)?.sourceCommit;
  return commit ? commit.toLowerCase() : null;
}

export function threadCommits(thread: Thread, iterations: Iteration[]): Record<Side, string> | null {
  const latest = iterations[iterations.length - 1]?.id ?? 0;
  const { first, second } = thread.context ?? { first: latest, second: latest };
  const left = commitOf(iterations, first, second, 'left');
  const right = commitOf(iterations, first, second, 'right');
  return left && right ? { left, right } : null;
}

/**
 * Azure DevOps returns positions in the file version a thread was written on, and only tracks them for some
 * comparisons. Marks the threads whose position refers to another version than the one displayed.
 */
export function withOrigin(thread: Thread, iterations: Iteration[], comparison: Comparison): Thread {
  if (!thread.context || thread.side === 'file') return thread;
  const from = commitOf(iterations, thread.context.first, thread.context.second, thread.side);
  const shown = commitOf(iterations, comparison.base === 0 ? comparison.target : comparison.base, comparison.target, thread.side);
  return from && shown && from !== shown ? { ...thread, origin: from } : thread;
}

/** For each line of `from`, its 0-based index in `to`, or -1 when it changed. Null when the diff gives up. */
export function lineMap(from: string[], to: string[]): Int32Array | null {
  const changes = diffArrays(from, to, TRACK_OPTIONS);
  if (!changes) return null;
  const map = new Int32Array(from.length).fill(-1);
  let i = 0;
  let j = 0;
  for (const change of changes) {
    const count = change.count ?? change.value.length;
    if (change.added) j += count;
    else if (change.removed) i += count;
    else {
      for (let k = 0; k < count; k++) map[i + k] = j + k;
      i += count;
      j += count;
    }
  }
  return map;
}

export type Position = Pick<Thread, 'side' | 'line' | 'startOffset' | 'endLine' | 'endOffset' | 'outdated'>;

export interface TrackedLines {
  origin: string[];
  shown: Record<Side, string[]>;
}

const indentOf = (line = '') => line.length - line.trimStart().length;

function shiftOffset(offset: number, from: string | undefined, to: string | undefined): number {
  const before = indentOf(from);
  const after = indentOf(to);
  return offset > before ? offset + after - before : Math.min(offset, after + 1);
}

export function positionKey(thread: Thread): string {
  return [thread.id, thread.origin, thread.path, thread.side, thread.line, thread.endLine, thread.endOffset].join('|');
}

export function moveThreads(threads: Thread[], moved: ReadonlyMap<string, Position>): Thread[] {
  return threads.flatMap((thread) => {
    if (!thread.origin) return [thread];
    const position = moved.get(positionKey(thread));
    return position ? [{ ...thread, ...position, origin: undefined, written: thread }] : [];
  });
}

/** Moves a thread to the same lines in the displayed versions, its own side first, or marks it outdated. */
export function trackThread(thread: Thread, maps: Record<Side, Int32Array | null>, lines: TrackedLines): Thread {
  const span = Math.max(0, thread.endLine - thread.line);
  const order: Side[] = thread.side === 'left' ? ['left', 'right'] : ['right', 'left'];
  for (const side of order) {
    const map = maps[side];
    const start = map?.[thread.line - 1] ?? -1;
    if (!map || start < 0) continue;
    let contiguous = true;
    for (let k = 1; k <= span && contiguous; k++) {
      const next = map[thread.line - 1 + k];
      // A selection that ends at the start of the line after the last one.
      contiguous = next === undefined ? k === span && thread.endOffset <= 1 : next === start + k;
    }
    if (!contiguous) continue;
    const shown = lines.shown[side];
    const endsOnNextLine = span > 0 && thread.endOffset <= 1;
    return {
      ...thread,
      side,
      line: start + 1,
      startOffset: shiftOffset(thread.startOffset, lines.origin[thread.line - 1], shown[start]),
      endLine: start + 1 + span,
      endOffset: endsOnNextLine ? thread.endOffset : shiftOffset(thread.endOffset, lines.origin[thread.line - 1 + span], shown[start + span]),
      origin: undefined,
    };
  }
  return { ...thread, origin: undefined, outdated: true };
}
