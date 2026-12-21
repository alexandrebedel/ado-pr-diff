import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { basename, flattenTree, orderedFiles, type TreeDir, type TreeRow } from '../model/tree';
import type { FileChange } from '../model/types';
import type { IconStyle } from '../settings';
import { fileIconName, folderIconName, iconSvg } from './fileIcons';
import { Icon, type IconName } from './icons';
import { isEditable } from './shortcuts';

const STATUS_LABEL: Record<FileChange['kind'], string> = {
  add: 'Added',
  edit: 'Modified',
  delete: 'Deleted',
  rename: 'Renamed',
};

const STATUS_ICON: Record<FileChange['kind'], IconName> = {
  add: 'diffAdded',
  edit: 'diffModified',
  delete: 'diffRemoved',
  rename: 'diffRenamed',
};

const ROW_HEIGHT = 32;
const CHUNK_ROWS = 40;
const CHUNK_MARGIN = '480px 0px';
const SPY_BAND = '-16px 0px -75% 0px';
const SCROLL_KEYS = new Set(['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' ']);

interface FileTreeProps {
  root: TreeDir;
  query: string;
  onQuery(value: string): void;
  pane: HTMLElement | null;
  isViewed(file: FileChange): boolean;
  commented: ReadonlySet<string>;
  unresolved: ReadonlyMap<string, number>;
  light: boolean;
  iconStyle: IconStyle;
  width: number;
  mounted: number;
  focused: string | null;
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
  // A file picked on purpose (tree click, keyboard) stays current until the user scrolls by hand,
  // even near the end of the list where it can't reach the spy band.
  const pinned = useRef<string | null>(null);
  const lastPath = useMemo(() => orderedFiles(p.root).at(-1)?.path ?? null, [p.root]);
  const last = useRef({ path: lastPath, mounted: false });
  last.current.path = lastPath;

  const pin = (path: string) => {
    pinned.current = path;
    setCurrent(path);
  };

  useEffect(() => {
    if (p.focused) pin(p.focused);
  }, [p.focused]);

  useEffect(() => {
    const pane = p.pane;
    if (!pane) return;
    pinned.current = null;
    const inside = new Set<Element>();
    const edges = { start: false, end: false };
    let frame = 0;
    const update = () => {
      frame = 0;
      // Once the end of the list is on screen, the last files can't scroll up to the spy band: the last one is current.
      const end = edges.end && !edges.start && last.current.mounted ? last.current.path : null;
      const fixed = pinned.current ?? end;
      if (fixed) return setCurrent(fixed);
      let first: Element | null = null;
      for (const element of inside) if (!first || element.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING) first = element;
      if (first instanceof HTMLElement) setCurrent(first.dataset.path ?? null);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) inside.add(entry.target);
          else inside.delete(entry.target);
        }
        schedule();
      },
      { root: pane, rootMargin: SPY_BAND },
    );
    const edgeObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) edges[(entry.target as HTMLElement).dataset.edge === 'start' ? 'start' : 'end'] = entry.isIntersecting;
        schedule();
      },
      { root: pane },
    );
    pane.querySelectorAll('.files-edge').forEach((edge) => edgeObserver.observe(edge));
    const release = () => {
      pinned.current = null;
      schedule();
    };
    const releaseOnKey = (event: KeyboardEvent) => {
      if (SCROLL_KEYS.has(event.key) && !isEditable(event.target)) release();
    };
    const releaseOnScrollbar = (event: PointerEvent) => {
      if (event.target === pane) release();
    };
    pane.addEventListener('wheel', release, { passive: true });
    pane.addEventListener('touchmove', release, { passive: true });
    pane.addEventListener('keydown', releaseOnKey);
    pane.addEventListener('pointerdown', releaseOnScrollbar);
    spy.current = { observer, observed: new WeakSet() };
    return () => {
      observer.disconnect();
      edgeObserver.disconnect();
      cancelAnimationFrame(frame);
      pane.removeEventListener('wheel', release);
      pane.removeEventListener('touchmove', release);
      pane.removeEventListener('keydown', releaseOnKey);
      pane.removeEventListener('pointerdown', releaseOnScrollbar);
      spy.current = null;
    };
  }, [p.pane, p.root]);

  useEffect(() => {
    const current = spy.current;
    if (!current || !p.pane) return;
    last.current.mounted = false;
    p.pane.querySelectorAll<HTMLElement>('section.file').forEach((section) => {
      if (section.dataset.path === last.current.path) last.current.mounted = true;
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
    const headHeight = head.current?.offsetHeight ?? 0;
    const covered = headHeight + 8;
    const busy = nav.matches(':hover') || !!head.current?.matches(':focus-within');
    if (!busy) nav.scrollTop = top + ROW_HEIGHT / 2 - (headHeight + nav.clientHeight) / 2;
    else if (top < nav.scrollTop + covered) nav.scrollTop = top - covered;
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
    const seen = p.isViewed(file);
    const open = p.unresolved.get(file.path) ?? 0;
    const facts = [file.path.slice(1), STATUS_LABEL[file.kind], seen ? 'Viewed' : '', open > 0 ? `${open} unresolved ${open > 1 ? 'conversations' : 'conversation'}` : ''];
    return (
      <button
        key={row.key}
        role="treeitem"
        aria-level={row.level + 1}
        class={`row is-file ${file.kind}${selected ? ' cur' : ''}${seen ? ' seen' : ''}`}
        style={{ '--l': row.level }}
        title={facts.filter(Boolean).join(' · ')}
        aria-current={selected ? 'true' : undefined}
        onClick={() => {
          pin(file.path);
          p.onSelect(file.path);
        }}
      >
        {fileIcon(name)}
        <span class="nm">{name}</span>
        {open > 0 ? (
          <span class="open-cmt">
            <Icon name="comment" />
            {open}
          </span>
        ) : (
          p.commented.has(file.path) && <Icon name="comment" class="has-cmt" />
        )}
        {seen && <Icon name="check" class="seen-mark" />}
        <Icon name={STATUS_ICON[file.kind]} class={`status ${file.kind}`} />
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
