import type { DiffLine } from './diff';
import type { Comparison, Iteration, LineSpan, PrRoute } from './types';

const LINE = /^([LR])(\d{1,7})(?:-[LR]?(\d{1,7}))?$/i;
const ITERATION = /^\d{1,6}$/;

export function parseLineSpan(value: string | null): LineSpan | null {
  const match = value ? LINE.exec(value.trim()) : null;
  if (!match) return null;
  const first = Number(match[2]);
  const second = match[3] ? Number(match[3]) : first;
  if (first < 1 || second < 1) return null;
  return { side: match[1].toUpperCase() === 'L' ? 'left' : 'right', start: Math.min(first, second), end: Math.max(first, second) };
}

export function formatLineSpan(span: LineSpan): string {
  const side = span.side === 'left' ? 'L' : 'R';
  return span.end > span.start ? `${side}${span.start}-${span.end}` : `${side}${span.start}`;
}

export function parseComparison(iteration: string | null, base: string | null): Comparison | null {
  if (!iteration || !ITERATION.test(iteration)) return null;
  const target = Number(iteration);
  const from = base && ITERATION.test(base) ? Number(base) : 0;
  return target > 0 ? { base: from < target ? from : 0, target } : null;
}

export function initialComparison(iterations: Iteration[], wanted: Comparison | null): Comparison {
  const ids = new Set(iterations.map((item) => item.id));
  if (wanted && ids.has(wanted.target) && (wanted.base === 0 || (ids.has(wanted.base) && wanted.base < wanted.target))) return wanted;
  return { base: 0, target: iterations[iterations.length - 1]?.id ?? 1 };
}

export function lineLink(route: PrRoute, comparison: Comparison, path: string, span: LineSpan): string {
  const query = [
    '_a=files',
    `path=${encodeURIComponent(path).replace(/%2F/g, '/')}`,
    `iteration=${comparison.target}`,
    `base=${comparison.base}`,
    `line=${formatLineSpan(span)}`,
  ].join('&');
  return `${pullRequestLink(route)}?${query}`;
}

export function pullRequestLink(route: PrRoute): string {
  return `https://dev.azure.com/${route.org}/${route.project}/_git/${route.repo}/pullrequest/${route.prId}`;
}

export function threadLink(route: PrRoute, path: string, threadId: number): string {
  if (!path) return `${pullRequestLink(route)}?discussionId=${threadId}`;
  return `${pullRequestLink(route)}?_a=files&path=${encodeURIComponent(path).replace(/%2F/g, '/')}&discussionId=${threadId}`;
}

export function spanIndexes(lines: DiffLine[], span: LineSpan): { first: number; last: number } | null {
  const key = span.side === 'left' ? 'oldNo' : 'newNo';
  let first = -1;
  let last = -1;
  lines.forEach((line, index) => {
    const number = line[key];
    if (number === null || number < span.start || number > span.end) return;
    if (first < 0) first = index;
    last = index;
  });
  return first < 0 ? null : { first, last };
}

export function spanLabel(span: LineSpan): string {
  return span.end > span.start ? `lines ${span.start}-${span.end}` : `line ${span.start}`;
}
