import type { BuildIssue } from './types';

export const MAX_ISSUES = 500;

const PREFIX = /^.*?\(\d+(?:,\d+)*\):\s*/;
const KIND = /^(?:error|warning)\s+[A-Z]+\d+\s*:\s*/i;
const PROJECT = /\s*\[[^\]]*\.(?:cs|vb|fs|sql)proj\]\s*$/i;

export function cleanMessage(message: string): string {
  return message.replace(PREFIX, '').replace(KIND, '').replace(PROJECT, '').trim();
}

export function normalizeSource(source: string): string {
  return `/${source.replace(/\\/g, '/').replace(/^(?:\.\/|\/)+/, '')}`.toLowerCase();
}

export function issuesByPath(issues: BuildIssue[], paths: string[]): Map<string, BuildIssue[]> {
  const byPath = new Map<string, BuildIssue[]>();
  const lowered = paths.map((path) => ({ path, key: path.toLowerCase() }));
  for (const issue of issues) {
    const source = normalizeSource(issue.source);
    let best: string | null = null;
    let length = 0;
    for (const { path, key } of lowered) {
      if (key.length > length && (source.endsWith(key) || key.endsWith(source))) {
        best = path;
        length = key.length;
      }
    }
    if (!best) continue;
    const list = byPath.get(best);
    if (list) list.push(issue);
    else byPath.set(best, [issue]);
  }
  return byPath;
}

export function dedupeIssues(issues: BuildIssue[]): BuildIssue[] {
  const seen = new Set<string>();
  const out: BuildIssue[] = [];
  for (const issue of issues) {
    const key = `${normalizeSource(issue.source)}|${issue.line}|${issue.code}|${issue.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(issue);
    if (out.length >= MAX_ISSUES) break;
  }
  return out;
}
