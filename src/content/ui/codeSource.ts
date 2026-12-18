import { useEffect, useState } from 'preact/hooks';
import type { Session } from '../ado/session';
import { linesAt, writtenOn } from '../ado/versions';
import type { DiffModel } from '../model/diff';
import type { TokenLine } from '../model/highlight';
import { initialComparison } from '../model/links';
import { threadCommits, withOrigin, type Position } from '../model/tracking';
import type { BlobContent, FileChange, Thread } from '../model/types';
import { VISIBLE } from '../scheduler';
import { errorMessage } from '../util';
import { prepare } from './prepare';
import { trackerFor } from './trackedThreads';

export interface CodeSource {
  model: DiffModel;
  oldTokens: TokenLine[] | null;
  newTokens: TokenLine[] | null;
}

export type CodeState = { kind: 'loading' } | { kind: 'ready'; source: CodeSource } | { kind: 'missing' } | { kind: 'failed'; message: string; retry(): void };

const LOADING: CodeState = { kind: 'loading' };
const sources = new WeakMap<Session, Map<string, Promise<CodeSource | null>>>();

async function fileText(session: Session, path: string | null, commit: string): Promise<BlobContent> {
  const lines = path ? await linesAt(session, path, commit) : [];
  return lines ? { kind: 'text', text: lines.map((line) => `${line}\n`).join('') } : { kind: 'binary' };
}

async function loadSource(session: Session, thread: Thread, language: string | null): Promise<CodeSource | null> {
  const { iterations, commits } = await writtenOn(session, thread);
  if (!commits) return null;
  const changes = await session.changes(initialComparison(iterations, null));
  const change = changes.find((item) => item.path === thread.path);
  const fromTarget = iterations.some((item) => item.commonCommit.toLowerCase() === commits.left);
  const oldPath = !fromTarget ? thread.path : change?.kind === 'add' ? null : change?.originalPath ?? thread.path;
  const [before, after] = await Promise.all([fileText(session, oldPath, commits.left), fileText(session, thread.path, commits.right)]);
  const version: FileChange = {
    path: thread.path,
    originalPath: null,
    kind: 'edit',
    objectId: `${commits.right}:${thread.path}`,
    originalObjectId: `${commits.left}:${oldPath ?? ''}`,
    changeTrackingId: 0,
  };
  const result = await prepare(version, before, after, language, false, true, { priority: () => VISIBLE, rank: 0, cancelled: () => false });
  return result.kind === 'text' ? { model: result.model, oldTokens: result.oldTokens, newTokens: result.newTokens } : null;
}

function sharedSource(session: Session, thread: Thread, language: string | null): Promise<CodeSource | null> {
  const known = sources.get(session) ?? new Map<string, Promise<CodeSource | null>>();
  sources.set(session, known);
  const key = `${thread.context?.first}|${thread.context?.second}|${thread.path}`;
  const existing = known.get(key);
  if (existing) return existing;
  const loading = loadSource(session, thread, language);
  known.set(key, loading);
  loading.then(
    (source) => source || known.delete(key),
    () => known.delete(key),
  );
  return loading;
}

export type LatestState =
  | { kind: 'loading' }
  | { kind: 'ready'; source: CodeSource; position: Position }
  | { kind: 'written' }
  | { kind: 'gone' }
  | { kind: 'failed'; message: string; retry(): void };

type Latest = Exclude<LatestState, { kind: 'loading' } | { kind: 'failed' }>;

const WRITTEN: Latest = { kind: 'written' };
const GONE: Latest = { kind: 'gone' };
const LATEST_LOADING: LatestState = { kind: 'loading' };

async function loadLatest(session: Session, thread: Thread, language: string | null): Promise<Latest> {
  const iterations = await session.iterations();
  const target = iterations[iterations.length - 1]?.id;
  if (target === undefined || thread.side === 'file') return WRITTEN;
  const context = { first: target, second: target };
  const written = threadCommits(thread, iterations);
  const latest = threadCommits({ ...thread, context }, iterations);
  if (!written || !latest || (written.left === latest.left && written.right === latest.right)) return WRITTEN;
  const comparison = { base: 0, target };
  const [threads, source] = await Promise.all([session.threads(comparison), sharedSource(session, { ...thread, context }, language)]);
  if (!source) return GONE;
  const listed = threads.find((item) => item.id === thread.id) ?? withOrigin(thread, iterations, comparison);
  const { side, line, startOffset, endLine, endOffset, outdated } = listed.origin ? await trackerFor(source.model, session.client)(listed) : listed;
  return outdated ? GONE : { kind: 'ready', source, position: { side, line, startOffset, endLine, endOffset, outdated } };
}

export function useLatestSource(session: Session, thread: Thread, language: string | null, wanted: boolean): LatestState {
  const [state, setState] = useState<LatestState>(LATEST_LOADING);
  const [attempt, setAttempt] = useState(0);
  const { first, second } = thread.context ?? {};

  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    setState(LATEST_LOADING);
    loadLatest(session, thread, language).then(
      (latest) => alive && setState(latest),
      (error) => alive && setState({ kind: 'failed', message: errorMessage(error), retry: () => setAttempt((count) => count + 1) }),
    );
    return () => {
      alive = false;
    };
  }, [session, thread.id, thread.path, thread.side, thread.line, thread.endLine, first, second, language, wanted, attempt]);

  return state;
}

export function useCodeSource(session: Session, thread: Thread, language: string | null, wanted: boolean): CodeState {
  const [state, setState] = useState<CodeState>(LOADING);
  const [attempt, setAttempt] = useState(0);
  const { first, second } = thread.context ?? {};

  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    setState(LOADING);
    sharedSource(session, thread, language).then(
      (source) => alive && setState(source ? { kind: 'ready', source } : { kind: 'missing' }),
      (error) => alive && setState({ kind: 'failed', message: errorMessage(error), retry: () => setAttempt((count) => count + 1) }),
    );
    return () => {
      alive = false;
    };
  }, [session, thread.path, first, second, language, wanted, attempt]);

  return state;
}
