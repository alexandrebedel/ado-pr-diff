import { beforeEach, describe, expect, it } from 'vitest';

const store = new Map<string, unknown>();
const local = {
  get: async (key: string) => (store.has(key) ? { [key]: store.get(key) } : {}),
  set: async (items: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(items)) store.set(key, value);
  },
};

(globalThis as unknown as { chrome: unknown }).chrome = { storage: { local } };

const { loadReviewed, mergeReviewed, storeReviewed } = await import('../src/content/reviewed');

beforeEach(() => store.clear());

describe('mergeReviewed', () => {
  it('records the update a review was submitted on', () => {
    expect(mergeReviewed({}, 'org/p/r/1', 3, 100)).toEqual({ 'org/p/r/1': { update: 3, at: 100 } });
  });

  it('never moves the mark of a pull request backwards', () => {
    const all = mergeReviewed({ 'org/p/r/1': { update: 5, at: 100 } }, 'org/p/r/1', 2, 200);
    expect(all['org/p/r/1']).toEqual({ update: 5, at: 200 });
  });

  it('drops the pull requests reviewed the longest ago beyond the limit', () => {
    const all = { a: { update: 1, at: 10 }, b: { update: 1, at: 30 }, c: { update: 1, at: 20 } };
    expect(Object.keys(mergeReviewed(all, 'd', 1, 40, 3)).sort()).toEqual(['b', 'c', 'd']);
  });
});

describe('storeReviewed', () => {
  it('keeps one mark per pull request', async () => {
    await storeReviewed('org/p/r/1', 2, 100);
    await storeReviewed('org/p/r/2', 7, 200);
    expect(await loadReviewed('org/p/r/1')).toEqual({ update: 2, at: 100 });
    expect(await loadReviewed('org/p/r/2')).toEqual({ update: 7, at: 200 });
    expect(await loadReviewed('org/p/r/3')).toBeNull();
  });

  it('ignores what it cannot read back', async () => {
    store.set('reviewedUpdates', { 'org/p/r/1': { update: 'x', at: 1 }, 'org/p/r/2': { update: 4, at: 2 } });
    expect(await loadReviewed('org/p/r/1')).toBeNull();
    expect(await loadReviewed('org/p/r/2')).toEqual({ update: 4, at: 2 });
  });

  it('answers nothing when the storage fails', async () => {
    const get = local.get;
    local.get = async () => {
      throw new Error('Extension context invalidated.');
    };
    expect(await loadReviewed('org/p/r/1')).toBeNull();
    expect(await storeReviewed('org/p/r/1', 2, 100)).toBeNull();
    local.get = get;
  });
});
