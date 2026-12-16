import { threadCommits } from '../model/tracking';
import type { Thread } from '../model/types';
import { AdoError } from './api';
import type { Session } from './session';

export interface SuggestionVersions {
  shown: string[];
  latest: string[];
}

export async function linesAt(session: Session, path: string, commit: string): Promise<string[] | null> {
  try {
    return await session.client.fileAt(path, commit);
  } catch (error) {
    if (error instanceof AdoError && error.status === 404) return [];
    throw error;
  }
}

export async function writtenOn(session: Session, thread: Thread) {
  const read = async () => {
    const iterations = await session.iterations();
    return { iterations, commits: threadCommits(thread, iterations) };
  };
  const known = await read();
  if (known.commits) return known;
  session.forget('iterations');
  return read();
}

export async function writtenVersion(session: Session, thread: Thread): Promise<string | null> {
  return (await writtenOn(session, thread)).commits?.right ?? null;
}

export async function suggestionVersions(session: Session, thread: Thread): Promise<SuggestionVersions | null> {
  const { iterations, commits } = await writtenOn(session, thread);
  const tip = iterations[iterations.length - 1]?.sourceCommit;
  if (!commits || !tip) return null;
  const [shown, latest] = await Promise.all([linesAt(session, thread.path, commits.right), linesAt(session, thread.path, tip)]);
  return shown && latest ? { shown, latest } : null;
}
