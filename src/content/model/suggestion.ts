import { lineMap } from './tracking';

export interface SuggestedEdit {
  start: number;
  before: string[];
  after: string[];
}

export type SuggestionPlace = { kind: 'ready'; at: number } | { kind: 'present' } | { kind: 'changed' };

const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);
const CONTEXT_LINES = 3;

function sameLines(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((line, i) => line === b[i]);
}

function occursOnce(lines: string[], block: string[]): boolean {
  let seen = 0;
  for (let i = 0; i + block.length <= lines.length && seen < 2; i++) {
    if (block.every((line, k) => lines[i + k].trim() === line.trim())) seen++;
  }
  return seen === 1;
}

function locate(from: string[], to: string[], start: number, count: number): { at: number; unique: boolean } | null {
  const first = Math.max(0, start - CONTEXT_LINES);
  const last = Math.min(from.length, start + count + CONTEXT_LINES);
  const found = lineMap(from, to)?.slice(first, last);
  if (!found || found[0] < 0 || last - first <= count) return null;
  const unchanged = found.every((index, i) => index === found[0] + i && to[index] === from[first + i]);
  if (!unchanged) return null;
  const block = from.slice(first, last);
  return { at: found[0] + start - first, unique: occursOnce(from, block) && occursOnce(to, block) };
}

export function placeSuggestion(shown: string[], latest: string[], { start, before, after }: SuggestedEdit): SuggestionPlace {
  if (start < 0 || before.length === 0 || !sameLines(shown.slice(start, start + before.length), before)) return { kind: 'changed' };
  if (sameLines(shown, latest)) return { kind: 'ready', at: start };
  const applied = [...shown.slice(0, start), ...after, ...shown.slice(start + before.length)];
  const original = locate(shown, latest, start, before.length);
  const present = locate(applied, latest, start, after.length);
  if (present) return present.unique && !original ? { kind: 'present' } : { kind: 'changed' };
  return original?.unique ? { kind: 'ready', at: original.at } : { kind: 'changed' };
}

export function replaceLines(text: string, start: number, count: number, lines: string[]): string {
  const mark = text.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : '';
  const rows = text.slice(mark.length).split('\n');
  const ending = rows.length > 1 && rows[Math.min(start, rows.length - 2)].endsWith('\r') ? '\r' : '';
  const closing = rows[start + count - 1].endsWith('\r') ? '\r' : '';
  const next = lines.map((line, i) => `${line}${i < lines.length - 1 ? ending : closing}`);
  return `${mark}${[...rows.slice(0, start), ...next, ...rows.slice(start + count)].join('\n')}`;
}
