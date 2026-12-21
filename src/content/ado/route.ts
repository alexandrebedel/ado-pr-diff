import { parseComparison, parseLineSpan } from '../model/links';
import type { PrRoute } from '../model/types';
import { legacyOrg } from './hosts';

const DISCUSSION = /^\d{1,10}$/;
const PR_PATH = /^\/([^/]+)\/([^/]+)\/_git\/([^/]+)\/pullrequest\/(\d+)\/?$/i;
const LEGACY_PR_PATH = /^(?:\/DefaultCollection)?\/([^/]+)\/_git\/([^/]+)\/pullrequest\/(\d+)\/?$/i;

export function parsePrRoute(href: string): PrRoute | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const legacy = legacyOrg(url.hostname);
  const match = legacy ? LEGACY_PR_PATH.exec(url.pathname) : url.hostname === 'dev.azure.com' ? PR_PATH.exec(url.pathname) : null;
  if (!match) return null;
  const [org, project, repo, id] = legacy ? [legacy, ...match.slice(1)] : match.slice(1);
  return {
    origin: url.origin,
    base: legacy ? '' : `/${org}`,
    org,
    project,
    repo,
    prId: Number(id),
    tab: (url.searchParams.get('_a') ?? 'overview').toLowerCase(),
    path: url.searchParams.get('path'),
    comparison: parseComparison(url.searchParams.get('iteration'), url.searchParams.get('base')),
    line: parseLineSpan(url.searchParams.get('line')),
    discussion: parseDiscussion(url.searchParams.get('discussionId')),
  };
}

function parseDiscussion(value: string | null): number | null {
  const id = value && DISCUSSION.test(value) ? Number(value) : 0;
  return id > 0 ? id : null;
}

export function routeKey(route: PrRoute): string {
  return `${route.org}/${route.project}/${route.repo}/${route.prId}`;
}
