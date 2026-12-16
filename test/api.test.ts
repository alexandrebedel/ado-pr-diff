import { describe, expect, it } from 'vitest';
import { mapChange, mapConversation, mapThread, namesFromPicker, toKind, viewedKey } from '../src/content/ado/api';
import type { FileChange } from '../src/content/model/types';

describe('toKind', () => {
  it('maps ADO change types', () => {
    expect(toKind('edit')).toBe('edit');
    expect(toKind('add')).toBe('add');
    expect(toKind('delete, sourceRename')).toBe('delete');
    expect(toKind('rename, edit')).toBe('rename');
    expect(toKind(undefined)).toBe('edit');
  });
});

describe('mapChange', () => {
  it('skips folders and keeps the right object ids', () => {
    const oldId = 'a'.repeat(40);
    const newId = 'b'.repeat(40);
    expect(mapChange({ changeType: 'add', item: { path: '/src', isFolder: true } })).toBeNull();
    expect(mapChange({ changeType: 'delete', changeTrackingId: 3, originalPath: '/a.cs', item: { path: null, originalObjectId: oldId } })).toEqual({
      path: '/a.cs',
      originalPath: null,
      kind: 'delete',
      objectId: null,
      originalObjectId: oldId,
      changeTrackingId: 3,
    });
    expect(mapChange({ changeType: 'rename', originalPath: '/b.cs', item: { path: '/c.cs', objectId: newId, originalObjectId: oldId } })).toMatchObject({
      kind: 'rename',
      originalPath: '/b.cs',
      objectId: newId,
      originalObjectId: oldId,
    });
    expect(mapChange({ changeType: 'add', item: { path: '/d.cs', objectId: newId, originalObjectId: oldId } })?.originalObjectId).toBeNull();
  });

  it('takes the path of a deleted file from the change when its item has none', () => {
    const oldId = 'a'.repeat(40);
    expect(mapChange({ changeType: 'delete', sourceServerItem: '/f.cs', item: { path: null, originalObjectId: oldId } })).toMatchObject({
      path: '/f.cs',
      originalPath: null,
      originalObjectId: oldId,
    });
    expect(mapChange({ changeType: 'delete', originalPath: '/g.cs', item: { path: '/h.cs', originalObjectId: oldId } })?.path).toBe('/h.cs');
    expect(mapChange({ changeType: 'delete', item: { path: null, originalObjectId: oldId } })).toBeNull();
    expect(mapChange({ changeType: 'edit', originalPath: '/i.cs', item: { path: null, objectId: oldId } })).toBeNull();
  });

  it('drops object ids that are not git hashes', () => {
    expect(mapChange({ changeType: 'edit', item: { path: '/e.cs', objectId: '../../x', originalObjectId: 'abc' } })).toMatchObject({
      objectId: null,
      originalObjectId: null,
    });
  });
});

describe('viewedKey', () => {
  it('keys a file by its new object id, and a deleted file by the null object id, like Azure DevOps', () => {
    const file: FileChange = {
      path: '/a.cs',
      originalPath: null,
      kind: 'edit',
      objectId: `ab12cd34${'e'.repeat(32)}`,
      originalObjectId: 'f'.repeat(40),
      changeTrackingId: 1,
    };
    expect(viewedKey(file)).toBe('1@AB12CD34@/a.cs');
    expect(viewedKey({ ...file, kind: 'delete', objectId: null })).toBe('1@00000000@/a.cs');
  });
});

describe('mapThread', () => {
  it('keeps human comments, positions and mentions', () => {
    const thread = mapThread({
      id: 9,
      status: 1,
      threadContext: { filePath: '/a.cs', rightFileStart: { line: 4, offset: 3 }, rightFileEnd: { line: 5, offset: 8 } },
      identities: { '1': { id: 'ABC', displayName: 'Jane' } },
      comments: [
        { id: 1, content: 'hello', author: { displayName: 'Jane' }, publishedDate: '2026-01-01' },
        { id: 2, content: 'policy', commentType: 'system' },
        { id: 3, content: 'gone', isDeleted: true },
      ],
    });
    expect(thread).toMatchObject({ id: 9, status: 'active', path: '/a.cs', side: 'right', line: 4, startOffset: 3, endLine: 5, endOffset: 8 });
    expect(thread?.comments.map((comment) => comment.content)).toEqual(['hello']);
    expect(thread?.mentions).toEqual({ abc: 'Jane' });
  });

  it('drops deleted threads and threads without a file or comments', () => {
    expect(mapThread({ id: 1, isDeleted: true, threadContext: { filePath: '/a.cs' }, comments: [{ id: 1, content: 'x' }] })).toBeNull();
    expect(mapThread({ id: 2, threadContext: null, comments: [{ id: 1, content: 'x' }] })).toBeNull();
    expect(mapThread({ id: 3, threadContext: { filePath: '/a.cs' }, comments: [] })).toBeNull();
  });
});

describe('mapConversation', () => {
  it('tells service accounts from people', () => {
    const automated = (descriptor?: string) => mapConversation({ id: 1, comments: [{ id: 1, content: 'x', author: { displayName: 'Build', descriptor } }] })?.comments[0].automated;
    expect(automated('svc.abc')).toBe(true);
    expect(automated('aadsp.abc')).toBe(true);
    expect(automated('aad.abc')).toBe(false);
    expect(automated()).toBe(false);
  });

  it('keeps comments that are not attached to a file', () => {
    const thread = mapConversation({ id: 2, status: 1, threadContext: null, comments: [{ id: 1, content: 'x' }] });
    expect(thread).toMatchObject({ id: 2, status: 'active', path: '', side: 'file' });
  });

  it('drops deleted and system threads', () => {
    expect(mapConversation({ id: 1, isDeleted: true, comments: [{ id: 1, content: 'x' }] })).toBeNull();
    expect(mapConversation({ id: 2, comments: [{ id: 1, content: 'voted', commentType: 'system' }] })).toBeNull();
  });
});

describe('namesFromPicker', () => {
  it('keeps the display names of the requested ids only', () => {
    const jane = '1fba5e8a-4b95-6cdb-a2e9-2ad60fb38a1d';
    const other = '2fba5e8a-4b95-6cdb-a2e9-2ad60fb38a1d';
    const names = namesFromPicker(
      {
        results: [
          { identities: [{ localId: jane.toUpperCase(), displayName: 'Jane' }] },
          { identities: [{ localId: other, displayName: 'Not asked' }, { localId: 'x', displayName: 'Broken' }] },
          { identities: [{ localId: jane }] },
          {},
        ],
      },
      new Set([jane]),
    );
    expect([...names]).toEqual([[jane, 'Jane']]);
  });
});
