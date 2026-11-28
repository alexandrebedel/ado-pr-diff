import { describe, expect, it } from 'vitest';
import { Lru } from '../src/content/model/lru';
import { BACKGROUND, NEAR, schedule, VISIBLE } from '../src/content/scheduler';

describe('schedule', () => {
  it('runs the most urgent jobs first, then by rank', async () => {
    const order: string[] = [];
    const jobs = [
      schedule(() => order.push('background'), () => BACKGROUND, 0),
      schedule(() => order.push('near-2'), () => NEAR, 2),
      schedule(() => order.push('visible'), () => VISIBLE, 9),
      schedule(() => order.push('near-1'), () => NEAR, 1),
    ];
    await Promise.all(jobs);
    expect(order).toEqual(['visible', 'near-1', 'near-2', 'background']);
  });

  it('drops cancelled jobs and reports errors', async () => {
    let ran = false;
    void schedule(
      () => {
        ran = true;
      },
      () => NEAR,
      0,
      () => true,
    );
    await expect(schedule(() => JSON.parse('{'), () => NEAR, 0)).rejects.toThrow();
    expect(ran).toBe(false);
  });
});

describe('Lru', () => {
  it('evicts the least recently used entry', () => {
    const cache = new Lru<number>(2);
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.get('a')).toBe(1);
    cache.set('c', 3);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
    expect(cache.size).toBe(2);
  });
});

describe('Lru weights', () => {
  it('evicts the oldest entries when the total weight is exceeded', () => {
    const cache = new Lru<string>(10, 5, (value) => value.length);
    cache.set('a', 'xx');
    cache.set('b', 'xx');
    cache.set('c', 'xx');
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBe('xx');
    expect(cache.get('c')).toBe('xx');
  });

  it('keeps a single entry heavier than the limit', () => {
    const cache = new Lru<string>(10, 1, (value) => value.length);
    cache.set('a', 'xxxx');
    expect(cache.get('a')).toBe('xxxx');
  });
});
