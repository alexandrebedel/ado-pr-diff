import { useEffect, useMemo, useState } from 'preact/hooks';
import type { AdoClient } from '../ado/api';
import type { DiffModel } from '../model/diff';
import { lineMap, moveThreads, positionKey, trackThread, type Position } from '../model/tracking';
import type { Side, Thread } from '../model/types';

interface Tracked {
  model: DiffModel;
  moved: ReadonlyMap<string, Position>;
}

const NOT_MOVED: ReadonlyMap<string, Position> = new Map();

/**
 * Moves the threads written on another version of the file to the displayed lines. Until their old version
 * is loaded they are held back, so they never show up on the wrong line.
 */
export function useTrackedThreads(threads: Thread[], model: DiffModel | null, client: AdoClient): Thread[] {
  const [tracked, setTracked] = useState<Tracked | null>(null);
  const moving = threads.filter((thread) => thread.origin);
  const movingKey = moving.map(positionKey).join('\n');

  useEffect(() => {
    if (!movingKey || !model) return;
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
      moving.map(async (thread): Promise<[string, Position]> => {
        const found = await mapsFor(thread, thread.origin ?? '');
        const { side, line, endLine, outdated } = found ? trackThread(thread, found) : { ...thread, outdated: true };
        return [positionKey(thread), { side, line, endLine, outdated }];
      }),
    ).then((entries) => {
      if (alive) setTracked({ model, moved: new Map(entries) });
    });
    return () => {
      alive = false;
    };
  }, [movingKey, model, client]);

  const moved = tracked?.model === model ? tracked.moved : NOT_MOVED;
  return useMemo(() => (movingKey && model ? moveThreads(threads, moved) : threads), [threads, movingKey, model, moved]);
}
