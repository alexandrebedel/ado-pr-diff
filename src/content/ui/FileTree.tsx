import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { basename, flattenTree, type TreeDir, type TreeRow } from '../model/tree';
import type { FileChange } from '../model/types';
import type { IconStyle } from '../settings';
import { fileIconName, folderIconName, iconSvg } from './fileIcons';
import { Icon } from './icons';

const STATUS_LABEL: Record<FileChange['kind'], string> = {
  add: 'Added',
  edit: 'Modified',
  delete: 'Deleted',
  rename: 'Renamed',
};

const ROW_HEIGHT = 32;
const CHUNK_ROWS = 40;
const CHUNK_MARGIN = '480px 0px';
const SPY_BAND = '-16px 0px -75% 0px';

interface FileTreeProps {
  root: TreeDir;
  query: string;
  onQuery(value: string): void;
  pane: HTMLElement | null;
  isViewed(file: FileChange): boolean;
  commented: ReadonlySet<string>;
  light: boolean;
  iconStyle: IconStyle;
  width: number;
  mounted: number;
  onSelect(path: string): void;
}

function MaterialIcon({ name }: { name: string }) {
  return <span class="ficon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: iconSvg(name) }} />;
}

interface TreeChunkProps {
  root: HTMLElement | null;
  count: number;
  eager: boolean;
  children: () => ComponentChildren;
}

function TreeChunk({ root, count, eager, children }: TreeChunkProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(eager);

  useEffect(() => {
    const element = ref.current;
    if (!element || !root) return;
    const observer = new IntersectionObserver((entries) => setVisible(entries[entries.length - 1].isIntersecting), {
      root,
      rootMargin: CHUNK_MARGIN,
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [root]);

  return (
    <div ref={ref} role="none" class="chunk" style={{ height: `${count * ROW_HEIGHT}px` }}>
      {visible && children()}
    </div>
  );
}

export function FileTree(p: FileTreeProps) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set());
  const [current, setCurrent] = useState<string | null>(null);
  const [nav, setNav] = useState<HTMLElement | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => flattenTree(p.root, closed), [p.root, closed]);
  const latestRows = useRef(rows);
  latestRows.current = rows;
  const spy = useRef<{ observer: IntersectionObserver; observed: WeakSet<Element> } | null>(null);

  useEffect(() => {
    const pane = p.pane;
    if (!pane) return;
    const inside = new Set<Element>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) inside.add(entry.target);
          else inside.delete(entry.target);
        }
        let first: Element | null = null;
        for (const element of inside) if (!first || element.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING) first = element;
        if (first instanceof HTMLElement) setCurrent(first.dataset.path ?? null);
      },
      { root: pane, rootMargin: SPY_BAND },
    );
    spy.current = { observer, observed: new WeakSet() };
    return () => {
      observer.disconnect();
      spy.current = null;
    };
  }, [p.pane, p.root]);

  useEffect(() => {
    const current = spy.current;
    if (!current || !p.pane) return;
    p.pane.querySelectorAll('section.file').forEach((section) => {
      if (current.observed.has(section)) return;
      current.observed.add(section);
      current.observer.observe(section);
    });
  }, [p.pane, p.root, p.mounted]);

  useEffect(() => {
    const element = list.current;
    if (!nav || !element || current === null) return;
    const index = latestRows.current.findIndex((row) => row.kind === 'file' && row.file.path === current);
    if (index === -1) return;
    const top = element.getBoundingClientRect().top - nav.getBoundingClientRect().top + nav.scrollTop + index * ROW_HEIGHT;
    const covered = (head.current?.offsetHeight ?? 0) + 8;
    if (top < nav.scrollTop + covered) nav.scrollTop = top - covered;
    else if (top + ROW_HEIGHT > nav.scrollTop + nav.clientHeight - 8) nav.scrollTop = top + ROW_HEIGHT - nav.clientHeight + 8;
  }, [current, nav]);

  const toggle = (path: string) =>
    setClosed((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  const folderIcon = (name: string, open: boolean) =>
    p.iconStyle === 'minimal' ? (
      <Icon name={open ? 'fileDirectoryOpenFill' : 'fileDirectoryFill'} class="folder-min" />
    ) : (
      <MaterialIcon name={folderIconName(name, open, p.light)} />
    );

  const fileIcon = (name: string) =>
    p.iconStyle === 'minimal' ? <Icon name="file" class="file-min" /> : <MaterialIcon name={fileIconName(name, p.light)} />;

  const renderRow = (row: TreeRow) => {
    if (row.kind === 'dir') {
      return (
        <button
          key={row.key}
          role="treeitem"
          aria-level={row.level + 1}
          aria-expanded={row.open}
          class="row is-dir"
          style={{ '--l': row.level }}
          title={row.dir.path.slice(1)}
          onClick={() => toggle(row.dir.path)}
        >
          <Icon name={row.open ? 'chevronDown' : 'chevronRight'} class="chev" />
          {folderIcon(row.dir.name, row.open)}
          <span class="nm">{row.dir.name}</span>
        </button>
      );
    }
    const { file } = row;
    const selected = current === file.path;
    const name = basename(file.path);
    return (
      <button
        key={row.key}
        role="treeitem"
        aria-level={row.level + 1}
        class={`row is-file ${file.kind}${selected ? ' cur' : ''}${p.isViewed(file) ? ' seen' : ''}`}
        style={{ '--l': row.level }}
        title={`${file.path.slice(1)} · ${STATUS_LABEL[file.kind]}`}
        aria-current={selected ? 'true' : undefined}
        onClick={() => {
          setCurrent(file.path);
          p.onSelect(file.path);
        }}
      >
        {fileIcon(name)}
        <span class="nm">{name}</span>
        {p.commented.has(file.path) && <Icon name="comment" class="has-cmt" />}
      </button>
    );
  };

  const chunks: TreeRow[][] = [];
  for (let start = 0; start < rows.length; start += CHUNK_ROWS) chunks.push(rows.slice(start, start + CHUNK_ROWS));

  return (
    <nav class="tree" aria-label="Changed files" ref={setNav} style={{ width: `${p.width}px` }}>
      <div class="tree-head" ref={head}>
        <label class="filter">
          <Icon name="search" />
          <input type="search" placeholder="Filter files…" value={p.query} onInput={(e) => p.onQuery(e.currentTarget.value)} />
        </label>
      </div>
      <div role="tree" ref={list}>
        {chunks.map((chunk, index) => (
          <TreeChunk key={index} root={nav} count={chunk.length} eager={index < 2}>
            {() => chunk.map(renderRow)}
          </TreeChunk>
        ))}
      </div>
    </nav>
  );
}
