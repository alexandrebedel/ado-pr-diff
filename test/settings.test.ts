import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, TAB_SIZES, tabSizeOf } from '../src/content/settings';

describe('tab size', () => {
  it('keeps each size offered in the menu', () => {
    for (const tabSize of TAB_SIZES) expect(tabSizeOf({ tabSize })).toBe(tabSize);
  });

  it('falls back to the default on a stored value that is not offered', () => {
    expect(tabSizeOf({ tabSize: 3 })).toBe(DEFAULT_SETTINGS.tabSize);
    expect(tabSizeOf({ tabSize: 0 })).toBe(DEFAULT_SETTINGS.tabSize);
    expect(tabSizeOf({ tabSize: undefined as unknown as number })).toBe(DEFAULT_SETTINGS.tabSize);
    expect(tabSizeOf({ tabSize: '8' as unknown as number })).toBe(DEFAULT_SETTINGS.tabSize);
  });
});
