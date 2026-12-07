import type { FileChange } from './types';

export interface ImageSide {
  key: 'before' | 'after';
  label: string;
  objectId: string;
  tone: 'add' | 'del';
}

const IMAGE_EXTENSIONS = new Set(['png', 'apng', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico']);

// What git stores for an image kept in Git LFS: a pointer of 125 bytes plus the digits of the image's size.
const LFS_POINTER = { min: 126, max: 140 };

export function isImage(path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  const dot = name.lastIndexOf('.');
  return dot > 0 && IMAGE_EXTENSIONS.has(name.slice(dot + 1));
}

/** The size of an image from the size of its blob, or null when the blob may be a Git LFS pointer. */
export function imageSize(blobSize: unknown): number | null {
  if (typeof blobSize !== 'number') return null;
  return blobSize >= LFS_POINTER.min && blobSize <= LFS_POINTER.max ? null : blobSize;
}

export function imageSides(file: FileChange): ImageSide[] {
  if (file.kind === 'add') return file.objectId ? [{ key: 'after', label: 'Added', objectId: file.objectId, tone: 'add' }] : [];
  if (file.kind === 'delete') return file.originalObjectId ? [{ key: 'before', label: 'Deleted', objectId: file.originalObjectId, tone: 'del' }] : [];
  const sides: ImageSide[] = [];
  if (file.originalObjectId) sides.push({ key: 'before', label: 'Before', objectId: file.originalObjectId, tone: 'del' });
  if (file.objectId) sides.push({ key: 'after', label: 'After', objectId: file.objectId, tone: 'add' });
  return sides;
}
