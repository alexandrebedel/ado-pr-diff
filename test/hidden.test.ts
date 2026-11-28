import { describe, expect, it } from 'vitest';
import { isAttachmentUrl } from '../src/content/model/markdown';
import { hasHiddenChars } from '../src/content/ui/tokens';

const char = (code: number) => String.fromCodePoint(code);

describe('hidden characters', () => {
  it('flags line separators, fillers, format characters and tags', () => {
    for (const code of [0x0d, 0x85, 0x2028, 0x2029, 0x3164, 0x115f, 0xffa0, 0xad, 0x61c, 0x180e, 0x202e, 0xe0041]) {
      expect(hasHiddenChars(`a${char(code)}b`)).toBe(true);
    }
    expect(hasHiddenChars('plain text, accents éè and emoji 🙂')).toBe(false);
  });
});

describe('attachment images', () => {
  const base = 'https://dev.azure.com/o/p/_apis/git/repositories/r/pullRequests/1/attachments';

  it('accepts pull request attachments only', () => {
    expect(isAttachmentUrl(`${base}/shot.png`)).toBe(true);
    expect(isAttachmentUrl(`${base}/../../../../../../o/_signout`)).toBe(false);
    expect(isAttachmentUrl(`${base}/a%2f..%2fx.png`)).toBe(false);
    expect(isAttachmentUrl(`${base}/shot.png?x=1`)).toBe(false);
    expect(isAttachmentUrl('https://evil.example/o/p/_apis/git/repositories/r/pullRequests/1/attachments/a.png')).toBe(false);
  });
});
