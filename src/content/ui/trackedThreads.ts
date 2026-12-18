import { useEffect, useMemo, useState } from 'preact/hooks';
import type { AdoClient } from '../ado/api';
import type { DiffModel } from '../model/diff';
import { lineMap, moveThreads, positionKey, trackThread, type Position, type TrackedLines } from '../model/tracking';
import type { Side, Thread } from '../model/types';

interface Tracked {
  model: DiffModel;
  moved: ReadonlyMap<string, Position>;
}

type Maps = { maps: Record<Side, Int32Array | null>; lines: TrackedLines } | null;

const NOT_MOVED: ReadonlyMap<string, Position> = new Map();

export function trackerFor(model: DiffModel, client: AdoClient): (thread: Thread) => Promise<Position> {
  const shown: Record<Side, string[]> = { left: [], right: [] };
  for (const line of model.lines) {
    if (line.oldNo !== null) shown.left.push(line.text);
    if (line.newNo !== null) shown.right.push(line.text);
  }
  const maps = new Map<string, Promise<Maps>>();
  const mapsFor = (thread: Thread, commit: string) => {
    const key = `${commit}:${thread.path}`;
    let found = maps.get(key);
    if (!found) {
      found = client.fileAt(thread.path, commit).then(
        (origin) => (origin ? { maps: { left: lineMap(origin, shown.left), right: lineMap(origin, shown.right) }, lines: { origin, shown } } : null),
        () => null,
      );
      maps.set(key, found);
    }
    return found;
  };
  return async (thread) => {
    const found = await mapsFor(thread, thread.origin ?? '');
    const { side, line, startOffset, endLine, endOffset, outdated } = found ? trackThread(thread, found.maps, found.lines) : { ...thread, outdated: true };
    return { side, line, startOffset, endLine, endOffset, outdated };
  };
}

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
    const track = trackerFor(model, client);
    void Promise.all(moving.map(async (thread): Promise<[string, Position]> => [positionKey(thread), await track(thread)])).then((entries) => {
      if (alive) setTracked({ model, moved: new Map(entries) });
    });
    return () => {
      alive = false;
    };
  }, [movingKey, model, client]);

  const moved = tracked?.model === model ? tracked.moved : NOT_MOVED;
  return useMemo(() => (movingKey && model ? moveThreads(threads, moved) : threads), [threads, movingKey, model, moved]);
}
