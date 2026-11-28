import { describe, expect, it } from 'vitest';
import { enforceBudget, type Body } from '../src/content/ui/budget';

function body(rows: number, keep = false, busy = false, accept = true) {
  const value: Body & { released: boolean } = {
    keep,
    rows,
    busy,
    released: false,
    release: () => {
      value.released = accept;
      return accept;
    },
  };
  return value;
}

describe('row budget', () => {
  it('keeps every body while the total fits', () => {
    const list = [body(3000), body(5000)];
    enforceBudget(list, 8000);
    expect(list.map((item) => item.released)).toEqual([false, false]);
  });

  it('releases the largest far bodies first and never near or busy ones', () => {
    const list = [body(2000), body(5000, true), body(4000, false, true), body(3000), body(1000)];
    enforceBudget(list, 10000);
    expect(list.map((item) => item.released)).toEqual([true, false, false, true, false]);
  });

  it('moves on when a body refuses to be released', () => {
    const list = [body(6000, false, false, false), body(3000), body(500, true)];
    enforceBudget(list, 6000);
    expect(list.map((item) => item.released)).toEqual([false, true, false]);
  });
});
