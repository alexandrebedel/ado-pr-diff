import { parseComparison, parseLineSpan } from '../model/links';
import type { PrRoute } from '../model/types';

const PR_PATH = /^\/([^/]+)\/([^/]+)\/_git\/([^/]+)\/pullrequest\/(\d+)\/?$/i;

export function parsePrRoute(href: string): PrRoute | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.hostname !== 'dev.azure.com') return null;
  const match = PR_PATH.exec(url.pathname);
  if (!match) return null;
  return {
    org: match[1],
    project: match[2],
    repo: match[3],
    prId: Number(match[4]),
    tab: (url.searchParams.get('_a') ?? 'overview').toLowerCase(),
    path: url.searchParams.get('path'),
    comparison: parseComparison(url.searchParams.get('iteration'), url.searchParams.get('base')),
    line: parseLineSpan(url.searchParams.get('line')),
  };
}

export function routeKey(route: PrRoute): string {
  return `${route.org}/${route.project}/${route.repo}/${route.prId}`;
}
