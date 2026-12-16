import type { FileChange } from './types';

export interface TreeDir {
  name: string;
  path: string;
  dirs: TreeDir[];
  files: FileChange[];
}

let collator: Intl.Collator | null = null;

function compareNames(a: string, b: string): number {
  collator ??= new Intl.Collator('en', { sensitivity: 'base', numeric: true });
  return collator.compare(a, b);
}

export function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export function dirname(path: string): string {
  const index = path.lastIndexOf('/');
  return index <= 0 ? '' : path.slice(0, index + 1);
}

function sortTree(dir: TreeDir) {
  dir.dirs.sort((a, b) => compareNames(a.name, b.name));
  dir.files.sort((a, b) => compareNames(basename(a.path), basename(b.path)));
  dir.dirs.forEach(sortTree);
}

function compress(dir: TreeDir): TreeDir {
  let current = dir;
  while (current.files.length === 0 && current.dirs.length === 1) {
    const only = current.dirs[0];
    current = { name: `${current.name}/${only.name}`, path: only.path, dirs: only.dirs, files: only.files };
  }
  return { ...current, dirs: current.dirs.map(compress) };
}

export function buildTree(files: readonly FileChange[]): TreeDir {
  const root: TreeDir = { name: '', path: '', dirs: [], files: [] };
  const children = new Map<TreeDir, Map<string, TreeDir>>();
  for (const file of files) {
    const parts = file.path.split('/').filter(Boolean);
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      let named = children.get(node);
      if (!named) {
        named = new Map();
        children.set(node, named);
      }
      let child = named.get(parts[i]);
      if (!child) {
        child = { name: parts[i], path: `/${parts.slice(0, i + 1).join('/')}`, dirs: [], files: [] };
        node.dirs.push(child);
        named.set(parts[i], child);
      }
      node = child;
    }
    node.files.push(file);
  }
  sortTree(root);
  return { ...root, dirs: root.dirs.map(compress) };
}

export type TreeRow =
  | { kind: 'dir'; key: string; dir: TreeDir; level: number; open: boolean }
  | { kind: 'file'; key: string; file: FileChange; level: number };

export function flattenTree(root: TreeDir, closed: ReadonlySet<string>): TreeRow[] {
  const rows: TreeRow[] = [];
  const walk = (dir: TreeDir, level: number) => {
    for (const child of dir.dirs) {
      const open = !closed.has(child.path);
      rows.push({ kind: 'dir', key: child.path, dir: child, level, open });
      if (open) walk(child, level + 1);
    }
    for (const file of dir.files) rows.push({ kind: 'file', key: file.path, file, level });
  };
  walk(root, 0);
  return rows;
}

export function orderedFiles(root: TreeDir): FileChange[] {
  const out: FileChange[] = [];
  const walk = (dir: TreeDir) => {
    dir.dirs.forEach(walk);
    out.push(...dir.files);
  };
  walk(root);
  return out;
}
