import { diskCache } from '../cache';
import { initialComparison } from '../model/links';
import { withOrigin } from '../model/tracking';
import { buildTree, orderedFiles } from '../model/tree';
import type { Comparison, FileChange, Iteration, PrRoute, PullRequest, Thread } from '../model/types';
import { AdoClient } from './api';
import { routeKey } from './route';

const META_TTL_MS = 60_000;
const THREADS_TTL_MS = 15_000;
const VIEWED_TTL_MS = 10_000;
const MAX_SESSIONS = 4;

interface Entry<T> {
  at: number;
  value: Promise<T>;
}

export class Session {
  readonly client: AdoClient;
  private readonly entries = new Map<string, Entry<unknown>>();
  private preloaded = false;
  private gate: Promise<boolean> | null = null;

  constructor(readonly route: PrRoute) {
    this.client = new AdoClient(route);
  }

  private cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
    const entry = this.entries.get(key) as Entry<T> | undefined;
    if (entry && Date.now() - entry.at < ttl) return entry.value;
    const value = load();
    this.entries.set(key, { at: Date.now(), value });
    value.catch(() => {
      if (this.entries.get(key)?.value === value) this.entries.delete(key);
    });
    return value;
  }

  pullRequest(): Promise<PullRequest> {
    return this.cached('pr', META_TTL_MS, () => this.client.pullRequest());
  }

  iterations(): Promise<Iteration[]> {
    return this.cached('iterations', META_TTL_MS, () => this.client.iterations());
  }

  changes(comparison: Comparison): Promise<FileChange[]> {
    return this.cached(`changes:${comparison.base}:${comparison.target}`, Infinity, () =>
      this.client.changes(comparison).then((list) => orderedFiles(buildTree(list))),
    );
  }

  threads(comparison: Comparison): Promise<Thread[]> {
    return this.cached(`threads:${comparison.base}:${comparison.target}`, THREADS_TTL_MS, () =>
      Promise.all([this.client.threads(comparison), this.iterations().catch(() => [])]).then(([threads, iterations]) =>
        threads.map((thread) => withOrigin(thread, iterations, comparison)),
      ),
    );
  }

  viewed(pr: PullRequest): Promise<Set<string>> {
    return this.cached('viewed', VIEWED_TTL_MS, () => this.client.viewed(pr));
  }

  forget(prefix: 'threads' | 'viewed' | 'iterations') {
    for (const key of [...this.entries.keys()]) if (key.startsWith(prefix)) this.entries.delete(key);
  }

  openCache(): Promise<boolean> {
    if (this.gate) return this.gate;
    const gate = diskCache.open(
      routeKey(this.route),
      () => this.pullRequest().then((pr) => pr.active),
      () => this.client.currentUser(),
    );
    this.gate = gate;
    void gate.then((ok) => {
      if (!ok && this.gate === gate) this.gate = null;
    });
    return gate;
  }

  preload() {
    if (this.preloaded) return;
    this.preloaded = true;
    void this.openCache();
    void this.pullRequest()
      .then((pr) => this.viewed(pr))
      .catch(() => undefined);
    void this.iterations()
      .then((list) => {
        const comparison = initialComparison(list, this.route.comparison);
        void this.threads(comparison).catch(() => undefined);
        return this.changes(comparison).then((files) => this.client.prefetch(files, false));
      })
      .catch(() => undefined);
  }
}

const sessions = new Map<string, Session>();

export function sessionFor(route: PrRoute): Session {
  const key = routeKey(route);
  let session = sessions.get(key);
  if (session) sessions.delete(key);
  else session = new Session(route);
  sessions.set(key, session);
  if (sessions.size > MAX_SESSIONS) {
    const oldest = sessions.keys().next();
    if (!oldest.done) sessions.delete(oldest.value);
  }
  return session;
}
