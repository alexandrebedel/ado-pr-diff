import { useEffect, useState } from 'preact/hooks';
import { AdoError } from '../ado/api';
import type { Session } from '../ado/session';
import type { DiffModel } from '../model/diff';
import type { TokenLine } from '../model/highlight';
import { initialComparison } from '../model/links';
import { threadCommits } from '../model/tracking';
import type { BlobContent, FileChange, Thread } from '../model/types';
import { VISIBLE } from '../scheduler';
import { errorMessage } from '../util';
import { prepare } from './prepare';

export interface CodeSource {
  model: DiffModel;
  oldTokens: TokenLine[] | null;
  newTokens: TokenLine[] | null;
}

export type CodeState = { kind: 'loading' } | { kind: 'ready'; source: CodeSource } | { kind: 'missing' } | { kind: 'failed'; message: string; retry(): void };

const LOADING: CodeState = { kind: 'loading' };
const sources = new WeakMap<Session, Map<string, Promise<CodeSource | null>>>();

async function fileText(session: Session, path: string | null, commit: string): Promise<BlobContent> {
  if (!path) return { kind: 'text', text: '' };
  try {
    const lines = await session.client.fileAt(path, commit);
    return lines ? { kind: 'text', text: lines.map((line) => `${line}\n`).join('') } : { kind: 'binary' };
  } catch (error) {
    if (error instanceof AdoError && error.status === 404) return { kind: 'text', text: '' };
    throw error;
  }
}

async function loadSource(session: Session, thread: Thread, language: string | null): Promise<CodeSource | null> {
  let iterations = await session.iterations();
  let commits = threadCommits(thread, iterations);
  if (!commits) {
    session.forget('iterations');
    iterations = await session.iterations();
    commits = threadCommits(thread, iterations);
  }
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
