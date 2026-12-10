import { describe, expect, it } from 'vitest';
import { formatDate } from '../src/content/util';

describe('comment dates', () => {
  it('formats the date for people, not as an ISO string', () => {
    const text = formatDate('2026-12-09T10:42:00.000Z');
    expect(text).toContain('December');
    expect(text).toContain('2026');
    expect(text).not.toContain('T10:42');
  });

  it('gives nothing for an invalid date', () => {
    expect(formatDate('not a date')).toBe('');
  });
});
