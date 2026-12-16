import { describe, expect, it } from 'vitest';
import { revisionOf, threadIdOf } from '../src/content/ado/feed';

const link = (id: string) => `https://dev.azure.com/org/p/_git/r/pullrequest/7?_a=files&path=%2Fa.cs&discussionId=${id}`;

describe('threadIdOf', () => {
  it('reads the id from the reply field', () => {
    expect(threadIdOf('threadId-5120 bolt-textfield-input flex-grow', null)).toBe(5120);
    expect(threadIdOf('flex-grow threadId-12', link('99'))).toBe(12);
  });

  it('falls back to the file link', () => {
    expect(threadIdOf(undefined, link('5120'))).toBe(5120);
    expect(threadIdOf('flex-grow', `${link('5120')}&x=1`)).toBe(5120);
  });

  it('ignores anything else', () => {
    expect(threadIdOf('xthreadId-12 threadId-12a', link('12a'))).toBeNull();
    expect(threadIdOf(null, null)).toBeNull();
  });
});

describe('revisionOf', () => {
  it('counts the edits of a comment, not its first display', () => {
    const known = new Map<string, { text: string; count: number }>();
    expect(revisionOf(known, '1:a', '')).toBe(0);
    expect(revisionOf(known, '1:a', 'Rename to X')).toBe(0);
    expect(revisionOf(known, '1:a', '')).toBe(0);
    expect(revisionOf(known, '1:a', 'Rename to X')).toBe(0);
    expect(revisionOf(known, '1:a', 'Rename to Y')).toBe(1);
    expect(revisionOf(known, '1:b', 'Rename to Y')).toBe(0);
  });
});
