import { describe, expect, it } from 'vitest';
import { isAttachmentUrl } from '../src/content/model/markdown';
import { hasHiddenChars } from '../src/content/ui/tokens';

const char = (code: number) => String.fromCodePoint(code);

describe('hidden characters', () => {
  it('flags line separators, fillers, format characters and tags', () => {
    for (const code of [0x0d, 0x85, 0x2028, 0x2029, 0x3164, 0x115f, 0xffa0, 0xad, 0x61c, 0x180e, 0x202e, 0xe0041, 0xfe00, 0xfe0f, 0xe0100, 0x34f, 0x180b, 0x1d173, 0x00, 0x1b, 0x7f]) {
      expect(hasHiddenChars(`a${char(code)}b`)).toBe(true);
    }
    expect(hasHiddenChars('plain text, accents éè and emoji 🙂')).toBe(false);
    expect(hasHiddenChars('a\tb\nc')).toBe(false);
  });

  it('accepts the variation selector of an emoji, not the same one in a name', () => {
    expect(hasHiddenChars(`done ${char(0x2714)}${char(0xfe0f)}, step 1${char(0xfe0f)}${char(0x20e3)}`)).toBe(false);
    expect(hasHiddenChars(`user.disabled${char(0xfe0f)}`)).toBe(true);
    expect(hasHiddenChars(`${char(0x2714)}${char(0xfe0f)}${char(0xfe0f)}`)).toBe(true);
  });
});

describe('attachment images', () => {
  const base = 'https://dev.azure.com/o/p/_apis/git/repositories/r/pullRequests/1/attachments';

  it('accepts pull request attachments only', () => {
    expect(isAttachmentUrl(`${base}/shot.png`)).toBe(true);
    expect(isAttachmentUrl(`${base}/../../../../../../o/_signout`)).toBe(false);
    expect(isAttachmentUrl(`${base}/a%2f..%2fx.png`)).toBe(false);
    expect(isAttachmentUrl(`${base}/shot.png?x=1`)).toBe(false);
    expect(isAttachmentUrl('https://contoso.visualstudio.com/p/_apis/git/repositories/r/pullRequests/1/attachments/a.png')).toBe(true);
    expect(isAttachmentUrl('https://evil.example/o/p/_apis/git/repositories/r/pullRequests/1/attachments/a.png')).toBe(false);
  });
});
