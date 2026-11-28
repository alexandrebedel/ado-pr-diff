import { describe, expect, it } from 'vitest';
import { DAY_MS, planEviction, planForget, planMaintenance, summarize, type CacheEntry } from '../src/cache/plan';

const NOW = 100 * DAY_MS;
const entry = (id: string, size: number, ageDays: number, prs: string[]): CacheEntry => ({ id, size, lastUsed: NOW - ageDays * DAY_MS, prs });

describe('planForget', () => {
  it('removes files used only by the forgotten pull requests and keeps shared ones', () => {
    const plan = planForget([entry('a', 10, 0, ['pr1']), entry('b', 10, 0, ['pr1', 'pr2']), entry('c', 10, 0, ['pr2'])], new Set(['pr1']));
    expect(plan.remove).toEqual(['a']);
    expect(plan.update).toEqual([entry('b', 10, 0, ['pr2'])]);
  });
});

describe('planEviction', () => {
  it('drops files unused for longer than the delay', () => {
    expect(planEviction([entry('old', 10, 15, ['p']), entry('recent', 10, 3, ['p'])], NOW, 14, 1000)).toEqual(['old']);
  });

  it('drops the least recently used files until the cache is back under 90% of its cap', () => {
    const entries = [entry('a', 40, 5, ['p']), entry('b', 40, 1, ['p']), entry('c', 40, 3, ['p'])];
    expect(planEviction(entries, NOW, 14, 100)).toEqual(['a']);
    expect(planEviction(entries, NOW, 14, 70).sort()).toEqual(['a', 'c']);
  });
});

describe('planMaintenance', () => {
  it('forgets pull requests not opened within the delay, then applies the age and size limits', () => {
    const entries = [entry('a', 10, 20, ['stale']), entry('b', 10, 1, ['stale', 'open']), entry('c', 10, 1, ['open'])];
    const prs = [
      { key: 'stale', lastOpened: NOW - 20 * DAY_MS },
      { key: 'open', lastOpened: NOW - DAY_MS },
    ];
    const plan = planMaintenance(entries, prs, NOW, 14, 1000);
    expect(plan.removePrs).toEqual(['stale']);
    expect(plan.remove).toEqual(['a']);
    expect(plan.update).toEqual([entry('b', 10, 1, ['open'])]);
  });
});

describe('summarize', () => {
  it('reports the whole cache and the share of one pull request', () => {
    expect(summarize([entry('a', 30, 0, ['p1']), entry('b', 20, 0, ['p1', 'p2']), entry('c', 50, 0, ['p2'])], 'p1')).toEqual({
      bytes: 100,
      files: 3,
      prBytes: 50,
      prFiles: 2,
    });
  });
});
