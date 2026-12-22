import { beforeEach, describe, expect, it } from 'vitest';
import type { PendingComment } from '../src/content/model/types';

type Listener = (changes: Record<string, { newValue?: unknown }>, area: string) => void;

const store = new Map<string, unknown>();
const listeners = new Set<Listener>();
const notify = (changes: Record<string, { newValue?: unknown }>) => listeners.forEach((listener) => listener(changes, 'local'));

const runtime: { id?: string } = { id: 'extension' };
const onChanged = { addListener: (listener: Listener) => listeners.add(listener), removeListener: (listener: Listener) => listeners.delete(listener) };

(globalThis as unknown as { chrome: unknown }).chrome = {
  runtime,
  storage: {
    local: {
      get: async (keys: string | null) => (keys === null ? Object.fromEntries(store) : store.has(keys) ? { [keys]: store.get(keys) } : {}),
      set: async (items: Record<string, unknown>) => {
        for (const [key, value] of Object.entries(items)) store.set(key, value);
        notify(Object.fromEntries(Object.entries(items).map(([key, value]) => [key, { newValue: value }])));
      },
      remove: async (keys: string | string[]) => {
        const list = Array.isArray(keys) ? keys : [keys];
        for (const key of list) store.delete(key);
        notify(Object.fromEntries(list.map((key) => [key, {}])));
      },
    },
    get onChanged() {
      if (!runtime.id) throw new Error('Extension context invalidated.');
      return onChanged;
    },
  },
};

const { loadPending, removePending, storePending, watchPending } = await import('../src/content/review');

const PR = 'org/project/repo/7';
const comment = (id: string, created: number): PendingComment => ({
  id,
  path: '/a.cs',
  range: { side: 'right', start: { line: 1, offset: 1 }, end: { line: 1, offset: 1 } },
  content: id,
  mentions: {},
  changeTrackingId: 1,
  comparison: { base: 0, target: 2 },
  created,
});

describe('pending review storage', () => {
  beforeEach(() => {
    store.clear();
    listeners.clear();
  });

  it('keeps the comments of two tabs on the same pull request', async () => {
    await storePending(PR, comment('b', 2));
    await storePending(PR, comment('a', 1));
    await storePending('org/project/repo/70', comment('other', 3));
    expect((await loadPending(PR)).map((item) => item.id)).toEqual(['a', 'b']);
    await removePending(PR, ['a']);
    expect((await loadPending(PR)).map((item) => item.id)).toEqual(['b']);
    expect((await loadPending('org/project/repo/70')).map((item) => item.id)).toEqual(['other']);
  });

  it('moves comments saved in the former single key and drops invalid ones', async () => {
    store.set('pendingReviews', { [PR]: [comment('old', 1), { ...comment('broken', 2), created: 'x' }] });
    expect((await loadPending(PR)).map((item) => item.id)).toEqual(['old']);
    expect(store.has('pendingReviews')).toBe(false);
  });

  it('keeps replies and whole file comments, and drops a reply without its thread', async () => {
    const reply: PendingComment = { ...comment('reply', 1), range: null, reply: { thread: 12, parent: 1 } };
    const whole: PendingComment = { ...comment('whole', 2), range: null };
    await storePending(PR, reply);
    await storePending(PR, whole);
    store.set(`pending|${PR}|broken`, { ...comment('broken', 3), range: null, reply: { thread: 'x', parent: 1 } });
    store.set(`pending|${PR}|both`, { ...comment('both', 4), reply: { thread: 12, parent: 1 } });
    const stored = await loadPending(PR);
    expect(stored.map((item) => item.id)).toEqual(['reply', 'whole']);
    expect(stored[0].reply).toEqual({ thread: 12, parent: 1 });
    expect(stored[1].range).toBeNull();
  });

  it('tells a tab when another one changes its pull request', async () => {
    const seen: string[] = [];
    const stop = watchPending(PR, () => seen.push('changed'));
    await storePending('org/project/repo/70', comment('other', 1));
    await storePending(PR, comment('a', 1));
    stop();
    await storePending(PR, comment('b', 2));
    expect(seen).toEqual(['changed']);
  });

  it('stops watching quietly once the extension was reloaded', () => {
    const stop = watchPending(PR, () => undefined);
    runtime.id = undefined;
    try {
      expect(stop).not.toThrow();
    } finally {
      runtime.id = 'extension';
      listeners.clear();
    }
  });
});
