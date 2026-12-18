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

const WORD = /\w+/g;

function resembles(from = '', to = ''): boolean {
  const words = new Set(from.match(WORD) ?? []);
  const found = new Set(to.match(WORD) ?? []);
  if (words.size === 0) return found.size === 0;
  let shared = 0;
  for (const word of words) if (found.has(word)) shared++;
  return shared * 2 >= words.size;
}

function replacedBy(map: Int32Array, index: number, origin: string[], shown: string[]): number {
  if (map[index] >= 0) return map[index];
  let before = index - 1;
  while (before >= 0 && map[before] < 0) before--;
  let after = index + 1;
  while (after < map.length && map[after] < 0) after++;
  const first = before < 0 ? 0 : map[before] + 1;
  const end = after < map.length ? map[after] : shown.length;
  const target = first < end ? Math.min(first + index - before - 1, end - 1) : -1;
  return target >= 0 && resembles(origin[index], shown[target]) ? target : -1;
}

function placeOn(thread: Thread, map: Int32Array, origin: string[], shown: string[], inPlace: boolean): number {
  const at = (index: number) => (inPlace ? replacedBy(map, index, origin, shown) : map[index]);
  const span = Math.max(0, thread.endLine - thread.line);
  const start = thread.line >= 1 && thread.line <= map.length ? at(thread.line - 1) : -1;
  if (start < 0) return -1;
  for (let k = 1; k <= span; k++) {
    const index = thread.line - 1 + k;
    // A selection that ends at the start of the line after the last one.
    if (index >= map.length) return k === span && thread.endOffset <= 1 ? start : -1;
    if (at(index) !== start + k) return -1;
  }
  return start;
}

const selected = (text: string | undefined, from: number, to: number) => (text ?? '').slice(Math.max(0, from - 1), Math.max(0, to - 1));

function offsetsOnNewText(thread: Thread, origin: string[], shown: string[], start: number, moved: Pick<Thread, 'startOffset' | 'endOffset'>): Pick<Thread, 'startOffset' | 'endOffset'> {
  const span = Math.max(0, thread.endLine - thread.line);
  const last = shown[start + span] ?? '';
  const keepsStart =
    span === 0
      ? selected(origin[thread.line - 1], thread.startOffset, thread.endOffset) === selected(shown[start], moved.startOffset, moved.endOffset)
      : selected(origin[thread.line - 1], thread.startOffset, Infinity) === selected(shown[start], moved.startOffset, Infinity);
  const keepsEnd =
    span === 0 ? keepsStart : thread.endOffset <= 1 || selected(origin[thread.line - 1 + span], 1, thread.endOffset) === selected(last, 1, moved.endOffset);
  return { startOffset: keepsStart ? moved.startOffset : 1, endOffset: keepsEnd ? moved.endOffset : last.length + 1 };
}

/** Moves a thread to the same lines in the displayed versions, its own side first, or marks it outdated. */
export function trackThread(thread: Thread, maps: Record<Side, Int32Array | null>, lines: TrackedLines): Thread {
  const span = Math.max(0, thread.endLine - thread.line);
  const order: Side[] = thread.side === 'left' ? ['left', 'right'] : ['right', 'left'];
  const attempts = [...order.map((side) => ({ side, inPlace: false })), { side: order[0], inPlace: true }];
  for (const { side, inPlace } of attempts) {
    const map = maps[side];
    const shown = lines.shown[side];
    const start = map ? placeOn(thread, map, lines.origin, shown, inPlace) : -1;
    if (start < 0) continue;
    const endsOnNextLine = span > 0 && thread.endOffset <= 1;
    const moved = {
      startOffset: shiftOffset(thread.startOffset, lines.origin[thread.line - 1], shown[start]),
      endOffset: endsOnNextLine ? thread.endOffset : shiftOffset(thread.endOffset, lines.origin[thread.line - 1 + span], shown[start + span]),
    };
    return {
      ...thread,
      side,
      line: start + 1,
      ...(inPlace ? offsetsOnNewText(thread, lines.origin, shown, start, moved) : moved),
      endLine: start + 1 + span,
      origin: undefined,
    };
  }
  return { ...thread, origin: undefined, outdated: true };
}
