import { diffArrays, diffWordsWithSpace } from 'diff';

export type LineKind = 'ctx' | 'add' | 'del';
export type Range = [number, number];

export interface DiffLine {
  kind: LineKind;
  oldNo: number | null;
  newNo: number | null;
  text: string;
  marks: Range[] | null;
}

export interface DiffModel {
  lines: DiffLine[];
  added: number;
  deleted: number;
}

export interface Expansion {
  top: number;
  bottom: number;
}

export type LayoutItem =
  | { type: 'hunk'; key: number; hidden: number; up: boolean; down: boolean; header: string }
  | { type: 'line'; index: number };

export type SplitRow = { type: 'hunk'; item: Extract<LayoutItem, { type: 'hunk' }> } | { type: 'pair'; left: number | null; right: number | null };

interface Part {
  kind: LineKind;
  count: number;
}

interface ArrayChange {
  added?: boolean;
  removed?: boolean;
  count?: number;
  value: unknown[];
}

export const CONTEXT_LINES = 3;
const WHITESPACE = /\s+/g;
const MAX_WORD_DIFF = 1000;
const WORD_DIFF_OPTIONS = { maxEditLength: 300, timeout: 40 };
const WORD_DIFF_BUDGET_MS = 250;
const DECLARATION =
  /^\s*(?:(?:public|private|protected|internal|static|async|export|default|abstract|sealed|partial|override|virtual|readonly|unsafe|extern|new)\s+)*(?:class|interface|struct|record|enum|namespace|function|module|def|func)\b/;
const SIGNATURE = /^\s*(?:public|private|protected|internal|static|async|export|override|virtual)\b[^;=]*\(/;
const TOP_LEVEL = /^[A-Za-z_$]/;

const squash = (value: string) => value.replace(WHITESPACE, '');

export function splitLines(text: string): string[] {
  if (text.length === 0) return [];
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = body.split('\n');
  for (let i = 0; i < lines.length; i++) if (lines[i].endsWith('\r')) lines[i] = lines[i].slice(0, -1);
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function fallback(a: string[], b: string[]): Part[] {
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < a.length - prefix && suffix < b.length - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++;
  const parts: Part[] = [];
  if (prefix) parts.push({ kind: 'ctx', count: prefix });
  if (a.length - prefix - suffix) parts.push({ kind: 'del', count: a.length - prefix - suffix });
  if (b.length - prefix - suffix) parts.push({ kind: 'add', count: b.length - prefix - suffix });
  if (suffix) parts.push({ kind: 'ctx', count: suffix });
  return parts;
}

function align(oldLines: string[], newLines: string[], ignoreWhitespace: boolean): Part[] {
  const comparator = ignoreWhitespace ? (a: string, b: string) => squash(a) === squash(b) : undefined;
  const changes = diffArrays(oldLines, newLines, { timeout: 600, comparator }) as ArrayChange[] | undefined;
  if (!changes) return fallback(oldLines, newLines);
  return changes.map((change) => ({
    kind: change.added ? 'add' : change.removed ? 'del' : 'ctx',
    count: change.count ?? change.value.length,
  }));
}

function merge(ranges: Range[]): Range[] {
  const out: Range[] = [];
  for (const [start, end] of ranges) {
    const last = out[out.length - 1];
    if (last && last[1] >= start) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}

function markPair(removedLine: DiffLine, addedLine: DiffLine) {
  if (removedLine.text.length > MAX_WORD_DIFF || addedLine.text.length > MAX_WORD_DIFF) return;
  const removed: Range[] = [];
  const inserted: Range[] = [];
  let a = 0;
  let b = 0;
  let same = 0;
  const parts = diffWordsWithSpace(removedLine.text, addedLine.text, WORD_DIFF_OPTIONS);
  if (!parts) return;
  for (const part of parts) {
    const length = part.value.length;
    if (part.added) {
      inserted.push([b, b + length]);
      b += length;
    } else if (part.removed) {
      removed.push([a, a + length]);
      a += length;
    } else {
      a += length;
      b += length;
      same += length;
    }
  }
  const total = removedLine.text.length + addedLine.text.length;
  if (total === 0 || (2 * same) / total < 0.4) return;
  removedLine.marks = merge(removed);
  addedLine.marks = merge(inserted);
}

function markWords(lines: DiffLine[]) {
  const deadline = performance.now() + WORD_DIFF_BUDGET_MS;
  let i = 0;
  while (i < lines.length && performance.now() < deadline) {
    if (lines[i].kind !== 'del') {
      i++;
      continue;
    }
    const delStart = i;
    while (i < lines.length && lines[i].kind === 'del') i++;
    const addStart = i;
    while (i < lines.length && lines[i].kind === 'add') i++;
    const pairs = Math.min(addStart - delStart, i - addStart);
    for (let k = 0; k < pairs && performance.now() < deadline; k++) markPair(lines[delStart + k], lines[addStart + k]);
  }
}

export function lineStats(oldLines: string[], newLines: string[]): { added: number; deleted: number } {
  let added = 0;
  let deleted = 0;
  for (const part of align(oldLines, newLines, false)) {
    if (part.kind === 'add') added += part.count;
    else if (part.kind === 'del') deleted += part.count;
  }
  return { added, deleted };
}

export function computeDiff(oldLines: string[], newLines: string[], ignoreWhitespace = false): DiffModel {
  const lines: DiffLine[] = [];
  let o = 0;
  let n = 0;
  let added = 0;
  let deleted = 0;
  for (const part of align(oldLines, newLines, ignoreWhitespace)) {
    for (let k = 0; k < part.count; k++) {
      if (part.kind === 'del') {
        lines.push({ kind: 'del', oldNo: o + 1, newNo: null, text: oldLines[o], marks: null });
        o++;
        deleted++;
      } else if (part.kind === 'add') {
        lines.push({ kind: 'add', oldNo: null, newNo: n + 1, text: newLines[n], marks: null });
        n++;
        added++;
      } else {
        lines.push({ kind: 'ctx', oldNo: o + 1, newNo: n + 1, text: newLines[n], marks: null });
        o++;
        n++;
      }
    }
  }
  markWords(lines);
  return { lines, added, deleted };
}

function clip(value: string): string {
  return value.length > 80 ? value.slice(0, 80) : value;
}

function contextFor(lines: DiffLine[], start: number): string {
  let topLevel = '';
  for (let i = start - 1; i >= 0 && i >= start - 400; i--) {
    const text = lines[i].text;
    if (DECLARATION.test(text) || SIGNATURE.test(text)) return clip(text.trim());
    if (!topLevel && TOP_LEVEL.test(text)) topLevel = text.trim();
  }
  return clip(topLevel);
}

function lastNumber(lines: DiffLine[], before: number, key: 'oldNo' | 'newNo'): number {
  for (let i = before - 1; i >= 0; i--) {
    const value = lines[i][key];
    if (value !== null) return value;
  }
  return 0;
}

export function hunkHeader(lines: DiffLine[], start: number, end: number): string {
  let oldStart = 0;
  let newStart = 0;
  let oldCount = 0;
  let newCount = 0;
  for (let i = start; i < end; i++) {
    const line = lines[i];
    if (line.oldNo !== null) {
      if (oldCount === 0) oldStart = line.oldNo;
      oldCount++;
    }
    if (line.newNo !== null) {
      if (newCount === 0) newStart = line.newNo;
      newCount++;
    }
  }
  if (oldCount === 0) oldStart = lastNumber(lines, start, 'oldNo');
  if (newCount === 0) newStart = lastNumber(lines, start, 'newNo');
  const context = contextFor(lines, start);
  return `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@${context ? ` ${context}` : ''}`;
}

export function hidesLines(lines: DiffLine[]): boolean {
  return layout(lines, CONTEXT_LINES, new Set(), new Map()).some((item) => item.type === 'hunk' && item.hidden > 0);
}

export function layout(
  lines: DiffLine[],
  context: number,
  pinned: ReadonlySet<number>,
  expanded: ReadonlyMap<number, Expansion>,
): LayoutItem[] {
  const n = lines.length;
  const show = new Uint8Array(n);
  let changed = false;
  for (let i = 0; i < n; i++) {
    if (lines[i].kind === 'ctx' && !pinned.has(i)) continue;
    changed = true;
    if (context >= n) {
      show.fill(1);
      break;
    }
    const to = Math.min(n - 1, i + context);
    for (let k = Math.max(0, i - context); k <= to; k++) show[k] = 1;
  }
  if (!changed) return [];

  const gaps: Array<[number, number]> = [];
  for (let i = 0; i < n; ) {
    if (show[i]) {
      i++;
      continue;
    }
    const start = i;
    while (i < n && !show[i]) i++;
    gaps.push([start, i]);
  }

  const items: LayoutItem[] = [];
  const pushLines = (from: number, to: number) => {
    for (let i = from; i < to; i++) items.push({ type: 'line', index: i });
  };
  if (gaps.length === 0 || gaps[0][0] > 0) {
    items.push({ type: 'hunk', key: -1, hidden: 0, up: false, down: false, header: hunkHeader(lines, 0, gaps.length ? gaps[0][0] : n) });
  }
  let cursor = 0;
  gaps.forEach(([start, end], g) => {
    pushLines(cursor, start);
    const expansion = expanded.get(start);
    const top = Math.min(expansion?.top ?? 0, end - start);
    const bottom = Math.min(expansion?.bottom ?? 0, end - start - top);
    pushLines(start, start + top);
    const hiddenFrom = start + top;
    const hiddenTo = end - bottom;
    if (hiddenTo > hiddenFrom) {
      const atEnd = end === n;
      const next = g + 1 < gaps.length ? gaps[g + 1][0] : n;
      items.push({
        type: 'hunk',
        key: start,
        hidden: hiddenTo - hiddenFrom,
        up: !atEnd,
        down: start !== 0,
        header: atEnd ? '' : hunkHeader(lines, hiddenTo, next),
      });
    }
    pushLines(hiddenTo, end);
    cursor = end;
  });
  pushLines(cursor, n);
  return items;
}

export function lastMarkedRow(rows: ReadonlyArray<LayoutItem | SplitRow>, lines: DiffLine[], pinned: ReadonlySet<number>): number {
  const marked = (index: number | null) => index !== null && (lines[index].kind !== 'ctx' || pinned.has(index));
  for (let row = rows.length - 1; row >= 0; row--) {
    const item = rows[row];
    if (item.type === 'line' ? marked(item.index) : item.type === 'pair' && (marked(item.left) || marked(item.right))) return row;
  }
  return -1;
}

export function toSplitRows(items: LayoutItem[], lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let k = 0;
  const kindAt = (index: number) => {
    const item = items[index];
    return item && item.type === 'line' ? lines[item.index].kind : null;
  };
  while (k < items.length) {
    const item = items[k];
    if (item.type === 'hunk') {
      rows.push({ type: 'hunk', item });
      k++;
      continue;
    }
    if (lines[item.index].kind === 'ctx') {
      rows.push({ type: 'pair', left: item.index, right: item.index });
      k++;
      continue;
    }
    const removed: number[] = [];
    const added: number[] = [];
    while (kindAt(k) === 'del') removed.push((items[k++] as { index: number }).index);
    while (kindAt(k) === 'add') added.push((items[k++] as { index: number }).index);
    for (let j = 0; j < Math.max(removed.length, added.length); j++) {
      rows.push({ type: 'pair', left: removed[j] ?? null, right: added[j] ?? null });
    }
  }
  return rows;
}
