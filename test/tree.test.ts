import { describe, expect, it } from 'vitest';
import { buildTree, flattenTree, orderedFiles } from '../src/content/model/tree';
import type { FileChange } from '../src/content/model/types';

const file = (path: string): FileChange => ({
  path,
  originalPath: null,
  kind: 'edit',
  objectId: 'abc',
  originalObjectId: 'def',
  changeTrackingId: 1,
});

describe('buildTree', () => {
  it('compresses single-child folders and lists folders before files', () => {
    const root = buildTree([
      file('/Server/Scripts/Data/002.sql'),
      file('/Web/projects/admin/b.ts'),
      file('/Web/projects/admin/a.ts'),
      file('/Server/App.sln'),
      file('/Server/App.Domain/Handler.cs'),
    ]);
    expect(root.dirs.map((d) => d.name)).toEqual(['Server', 'Web/projects/admin']);
    const server = root.dirs[0];
    expect(server.dirs.map((d) => d.name)).toEqual(['App.Domain', 'Scripts/Data']);
    expect(server.files.map((f) => f.path)).toEqual(['/Server/App.sln']);
  });

  it('orders files like the tree', () => {
    const root = buildTree([file('/b/z.cs'), file('/a.cs'), file('/b/y.cs'), file('/b/c/x.cs')]);
    expect(orderedFiles(root).map((f) => f.path)).toEqual(['/b/c/x.cs', '/b/y.cs', '/b/z.cs', '/a.cs']);
  });
});

describe('flattenTree', () => {
  const root = buildTree([file('/b/z.cs'), file('/a.cs'), file('/b/y.cs'), file('/b/c/x.cs')]);
  const describeRows = (closed: string[]) =>
    flattenTree(root, new Set(closed)).map((row) => `${row.level}:${row.kind === 'dir' ? `${row.dir.name}/` : row.file.path}`);

  it('lists the visible rows in tree order with their depth', () => {
    expect(describeRows([])).toEqual(['0:b/', '1:c/', '2:/b/c/x.cs', '1:/b/y.cs', '1:/b/z.cs', '0:/a.cs']);
  });

  it('skips the content of closed folders', () => {
    expect(describeRows(['/b/c'])).toEqual(['0:b/', '1:c/', '1:/b/y.cs', '1:/b/z.cs', '0:/a.cs']);
    expect(describeRows(['/b'])).toEqual(['0:b/', '0:/a.cs']);
  });
});

describe('buildTree on very large pull requests', () => {
  it('indexes folders instead of scanning them', () => {
    const files = Array.from({ length: 50_000 }, (_, i) => file(`/d${i}/f.cs`));
    const started = performance.now();
    const root = buildTree(files);
    expect(root.dirs).toHaveLength(50_000);
    expect(performance.now() - started).toBeLessThan(3000);
  });
});
