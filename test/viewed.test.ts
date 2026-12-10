import { describe, expect, it } from 'vitest';
import { nextUnviewed, viewedJump } from '../src/content/model/viewed';

const files = ['a', 'b', 'c', 'd', 'e'].map((path) => ({ path }));
const seen = (...paths: string[]) => (file: { path: string }) => paths.includes(file.path);

describe('next unviewed file', () => {
  it('skips the viewed files after the current one', () => {
    expect(nextUnviewed(files, 'b', seen('a', 'c', 'd'))?.path).toBe('e');
  });

  it('goes back to a file left unviewed earlier when none follows', () => {
    expect(nextUnviewed(files, 'd', seen('a', 'c', 'e'))?.path).toBe('b');
  });

  it('never returns the current file', () => {
    expect(nextUnviewed(files, 'c', seen('a', 'b', 'd', 'e'))).toBeNull();
  });

  it('starts from the top when the current file is not in the list', () => {
    expect(nextUnviewed(files, 'z', seen('a'))?.path).toBe('b');
  });
});

describe('jump after toggling viewed', () => {
  it('goes to the next unviewed file when marking', () => {
    expect(viewedJump(files, 'b', true, seen('a', 'c'))?.path).toBe('d');
  });

  it('stays put when unmarking', () => {
    expect(viewedJump(files, 'b', false, seen('a', 'b'))).toBeNull();
  });

  it('leaves the move to the caller when every other file is viewed', () => {
    expect(viewedJump(files, 'c', true, seen('a', 'b', 'd', 'e'))).toBeNull();
  });
});
