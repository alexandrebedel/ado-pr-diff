import { describe, expect, it } from 'vitest';
import { imageSides, imageSize, isImage } from '../src/content/model/images';
import type { ChangeKind, FileChange } from '../src/content/model/types';

const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);

const change = (kind: ChangeKind, originalObjectId: string | null, objectId: string | null): FileChange => ({
  path: '/assets/logo.png',
  originalPath: kind === 'rename' ? '/assets/old-logo.png' : null,
  kind,
  objectId,
  originalObjectId,
  changeTrackingId: 1,
});

describe('isImage', () => {
  it('recognizes the image formats browsers display', () => {
    for (const path of ['/web/assets/logo.png', '/web/assets/Photo.JPG', '/web/assets/bg.jpeg', '/favicon.ico', '/a/b.webp', '/a/b.avif', '/a/b.apng']) {
      expect(isImage(path)).toBe(true);
    }
  });

  it('ignores other files, hidden names and object keys', () => {
    for (const path of ['/icon.svg', '/scan.tiff', '/src/a.ts', '/README', '/a/.png', '/a/x.constructor', '/a/x.__proto__', '/png/readme']) {
      expect(isImage(path)).toBe(false);
    }
  });
});

describe('imageSize', () => {
  it('does not take a Git LFS pointer for the image', () => {
    const pointer = (size: number) => `version https://git-lfs.github.com/spec/v1\noid sha256:${'e'.repeat(64)}\nsize ${size}\n`.length;
    expect(imageSize(pointer(1))).toBeNull();
    expect(imageSize(pointer(2_400_000_000))).toBeNull();
    expect(imageSize(43)).toBe(43);
    expect(imageSize(2048)).toBe(2048);
    expect(imageSize(undefined)).toBeNull();
  });
});

describe('imageSides', () => {
  it('shows only the new image of an added file', () => {
    expect(imageSides(change('add', null, NEW))).toEqual([{ key: 'after', label: 'Added', objectId: NEW, tone: 'add' }]);
  });

  it('shows only the old image of a deleted file', () => {
    expect(imageSides(change('delete', OLD, null))).toEqual([{ key: 'before', label: 'Deleted', objectId: OLD, tone: 'del' }]);
  });

  it('shows before and after for an edit or a rename with changes', () => {
    const expected = [
      { key: 'before', label: 'Before', objectId: OLD, tone: 'del' },
      { key: 'after', label: 'After', objectId: NEW, tone: 'add' },
    ];
    expect(imageSides(change('edit', OLD, NEW))).toEqual(expected);
    expect(imageSides(change('rename', OLD, NEW))).toEqual(expected);
  });

  it('skips a side without an object id', () => {
    expect(imageSides(change('add', null, null))).toEqual([]);
    expect(imageSides(change('edit', null, NEW))).toEqual([{ key: 'after', label: 'After', objectId: NEW, tone: 'add' }]);
  });
});
