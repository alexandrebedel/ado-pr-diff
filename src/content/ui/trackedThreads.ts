import { useEffect, useState } from 'preact/hooks';
import type { AdoClient } from '../ado/api';
import type { DiffModel } from '../model/diff';
import { lineMap, trackThread } from '../model/tracking';
import type { Side, Thread } from '../model/types';

interface Tracked {
  threads: Thread[];
  model: DiffModel;
  out: Thread[];
}

/**
 * Moves the threads written on another version of the file to the displayed lines. Until their old version
 * is loaded they are held back, so they never show up on the wrong line.
 */
export function useTrackedThreads(threads: Thread[], model: DiffModel | null, client: AdoClient): Thread[] {
  const [tracked, setTracked] = useState<Tracked | null>(null);
  const moving = threads.some((thread) => thread.origin);

  useEffect(() => {
    if (!moving || !model) return;
    let alive = true;
    const shown: Record<Side, string[]> = { left: [], right: [] };
    for (const line of model.lines) {
      if (line.oldNo !== null) shown.left.push(line.text);
      if (line.newNo !== null) shown.right.push(line.text);
    }
    const maps = new Map<string, Promise<Record<Side, Int32Array | null> | null>>();
    const mapsFor = (thread: Thread, origin: string) => {
      const key = `${origin}:${thread.path}`;
      let found = maps.get(key);
      if (!found) {
        found = client.fileAt(thread.path, origin).then(
          (lines) => (lines ? { left: lineMap(lines, shown.left), right: lineMap(lines, shown.right) } : null),
          () => null,
        );
        maps.set(key, found);
      }
      return found;
    };
    void Promise.all(
      threads.map(async (thread) => {
        if (!thread.origin) return thread;
        const found = await mapsFor(thread, thread.origin);
        return found ? trackThread(thread, found) : { ...thread, origin: undefined, outdated: true };
      }),
    ).then((out) => {
      if (alive) setTracked({ threads, model, out });
    });
    return () => {
      alive = false;
    };
  }, [moving, threads, model, client]);

  if (!moving || !model) return threads;
  if (tracked && tracked.threads === threads && tracked.model === model) return tracked.out;
  return threads.filter((thread) => !thread.origin);
}
