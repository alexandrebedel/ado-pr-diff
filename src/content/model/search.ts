import type { Range } from './diff';

export const MIN_QUERY = 2;
export const MAX_MATCHES = 2000;

export interface Match {
  path: string;
  index: number;
}

export function normalizeQuery(query: string): string {
  const value = query.trim().toLowerCase();
  return value.length >= MIN_QUERY ? value : '';
}

export function findRanges(text: string, needle: string): Range[] {
  if (!needle) return [];
  const haystack = text.toLowerCase();
  const ranges: Range[] = [];
  for (let at = haystack.indexOf(needle); at !== -1 && ranges.length < 100; at = haystack.indexOf(needle, at + needle.length)) {
    ranges.push([at, at + needle.length]);
  }
  return ranges;
}

export function findMatches(files: Array<{ path: string; lines: Array<{ text: string }>; hidden?: boolean }>, needle: string): Match[] {
  if (!needle) return [];
  const found: Match[][] = files.map(() => []);
  let left = MAX_MATCHES;
  for (const hidden of [false, true]) {
    files.forEach((file, rank) => {
      if (!!file.hidden !== hidden) return;
      for (let index = 0; index < file.lines.length && left > 0; index++) {
        if (!file.lines[index].text.toLowerCase().includes(needle)) continue;
        found[rank].push({ path: file.path, index });
        left--;
      }
    });
  }
  return found.flat();
}
