import type { ComponentChildren, VNode } from 'preact';
import { memo } from 'preact/compat';
import { useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { CONTEXT_LINES, lastMarkedRow, layout, toSplitRows, type DiffLine, type DiffModel, type Expansion, type LayoutItem, type Range } from '../model/diff';
import { spanIndexes } from '../model/links';
import { findRanges } from '../model/search';
import type { TokenLine } from '../model/highlight';
import {
  anchorRanges,
  coversLines,
  lineTarget,
  resolveTarget,
  targetRange,
  targetAnchor,
  targetRanges,
  threadAnchor,
  threadSpan,
  type Anchor,
  type CommentTarget,
} from '../model/selection';
import { draftKeys } from '../drafts';
import { isResolved } from '../model/threads';
import type { BuildIssue, CommentRange, LineSpan, Person, Side, Thread } from '../model/types';
import { clearSelection, pickText, trimTrailingSpace } from './codeSelection';
import { ScrollRoot, TabSize } from './context';
import { Icon } from './icons';
import { MarkdownEditor } from './MarkdownEditor';
import { LINE_EVENT, SEEK_EVENT, type Seek } from './shortcuts';
import { renderTokens, type Layer } from './tokens';

export const SIGN = { add: '+', del: '-', ctx: ' ' } as const;
const STEP = 20;
const ROWS_PER_BODY = 60;
const GROWTH = 120;
export const ROW_HEIGHT = 20;
const MAX_SPAN = 200;
const PENDING_MARGIN = '1200px 0px';
const MAX_PINNED_LINK = 400;
const LINK_HINT = 'Copy a link to this line (Shift+click for a range)';
const NO_TARGETS: CommentTarget[] = [];
const NO_EXPANSION = new Map<number, Expansion>();
const NO_RANGES: Range[] = [];

type HunkItem = Extract<LayoutItem, { type: 'hunk' }>;
type Direction = 'up' | 'down' | 'all';
type Row = { type: 'hunk'; item: HunkItem } | { type: 'line'; index: number } | { type: 'pair'; left: number | null; right: number | null };
type SideRanges = Record<Side, Map<number, Range[]>>;
type SideLines = Record<Side, Set<number>>;
const SIDES: Side[] = ['left', 'right'];

interface CommentMarks {
  parts: SideRanges;
  lines: SideLines;
}

interface Placement {
  byIndex: Map<number, Thread[]>;
  anchors: Map<number, Anchor>;
  covered: Map<number, number[]>;
  orphans: Thread[];
}

function placeThreads(lines: DiffLine[], threads: Thread[]): Placement {
  const byNew = new Map<number, number>();
  const byOld = new Map<number, number>();
  lines.forEach((line, index) => {
    if (line.newNo !== null) byNew.set(line.newNo, index);
    if (line.oldNo !== null) byOld.set(line.oldNo, index);
  });
  const placement: Placement = { byIndex: new Map(), anchors: new Map(), covered: new Map(), orphans: [] };
  for (const thread of threads) {
    if (thread.outdated) {
      placement.orphans.push(thread);
      continue;
    }
    const map = thread.side === 'left' ? byOld : thread.side === 'right' ? byNew : null;
    const span = threadSpan(thread);
    const indexes: number[] = [];
    for (let n = span.first; map && n <= span.last && indexes.length < MAX_SPAN; n++) {
      const index = map.get(n);
      if (index === undefined) break;
      indexes.push(index);
    }
    if (indexes.length === 0) {
      placement.orphans.push(thread);
      continue;
    }
    const anchor = threadAnchor(
      thread,
      indexes.map((index) => lines[index].text),
    );
    if (anchor) placement.anchors.set(thread.id, anchor);
    placement.covered.set(thread.id, indexes);
    const at = indexes[indexes.length - 1];
    const list = placement.byIndex.get(at);
    if (list) list.push(thread);
    else placement.byIndex.set(at, [thread]);
  }
  return placement;
}

function HunkRow({ item, numSpan, codeSpan, onExpand }: { item: HunkItem; numSpan: number; codeSpan: number; onExpand(key: number, direction: Direction): void }) {
  const all = item.hidden > 0 && item.hidden <= STEP;
  return (
    <tr class="hunk">
      <td class="num exp" colSpan={numSpan}>
        {item.hidden > 0 &&
          (all ? (
            <button class="exp-btn" title={`Expand ${item.hidden} hidden lines`} onClick={() => onExpand(item.key, 'all')}>
              <Icon name="unfold" />
            </button>
          ) : (
            <>
              {item.down && (
                <button class="exp-btn" title="Expand down" onClick={() => onExpand(item.key, 'down')}>
                  <Icon name="foldDown" />
                </button>
              )}
              {item.up && (
                <button class="exp-btn" title="Expand up" onClick={() => onExpand(item.key, 'up')}>
                  <Icon name="foldUp" />
                </button>
              )}
            </>
          ))}
      </td>
      <td class="code hunk-text" colSpan={codeSpan}>
        {item.header}
      </td>
    </tr>
  );
}

function lockSide(event: MouseEvent) {
  const table = event.currentTarget as HTMLElement;
  const cell = event.target instanceof Element ? event.target.closest<HTMLElement>('td[data-side]') : null;
  if (cell?.dataset.side) table.dataset.selecting = cell.dataset.side;
  else delete table.dataset.selecting;
}

const LINE_NUMBER = /^\d+$/;

function numberCell(target: EventTarget | null, split: boolean): HTMLTableCellElement | null {
  const cell = target instanceof Element ? target.closest('td.num') : null;
  if (!(cell instanceof HTMLTableCellElement) || cell.classList.contains('exp') || cell.closest('.snippet')) return null;
  if (LINE_NUMBER.test(cell.textContent ?? '')) return cell;
  if (split) return null;
  const row = cell.parentElement ? [...cell.parentElement.children] : [];
  return row.find((item): item is HTMLTableCellElement => item instanceof HTMLTableCellElement && item.classList.contains('num') && LINE_NUMBER.test(item.textContent ?? '')) ?? null;
}

export interface ThreadContext {
  anchor: Anchor | null;
  detached?: boolean;
}

interface DiffBodyProps {
  path: string;
  model: DiffModel;
  oldTokens: TokenLine[] | null;
  newTokens: TokenLine[] | null;
  split: boolean;
  wrap: boolean;
  full: boolean;
  threads: Thread[];
  tracking: boolean;
  showThreads: boolean;
  language: string | null;
  onCreate(range: CommentRange, content: string): Promise<void>;
  onUpload(file: File): Promise<string>;
  onSearchPeople(query: string): Promise<Person[]>;
  renderThread(thread: Thread, context: ThreadContext): ComponentChildren;
  restore?: Restore | null;
  draftScope: string;
  reviewing: boolean;
  onReview(range: CommentRange, content: string, mentions: Record<string, string>): void;
  onState?(rows: number, busy: boolean): void;
  query: string;
  reveal: Reveal | null;
  currentIndex: number | null;
  issues: BuildIssue[];
  linked: Linked | null;
  onLink(span: LineSpan): void;
  onLinkShown(): void;
}

export interface Reveal {
  index: number;
  tick: number;
}

export interface Linked extends LineSpan {
  scroll: number;
}

export interface Restore {
  rows: number;
  height: number;
}

interface View {
  model: DiffModel;
  oldTokens: TokenLine[] | null;
  newTokens: TokenLine[] | null;
  split: boolean;
  showThreads: boolean;
  placement: Placement;
  composers: CommentTarget[];
  comments: CommentMarks;
  query: string;
  current: number | null;
  annotations: Map<number, BuildIssue[]>;
  linked: { side: Side; first: number; last: number } | null;
  renderThread(thread: Thread, context: ThreadContext): ComponentChildren;
  renderComposer(target: CommentTarget, span: number): VNode;
  expand(key: number, direction: Direction): void;
}

function isLinked(view: View, index: number | null, side: Side | null): boolean {
  const linked = view.linked;
  return !!linked && index !== null && index >= linked.first && index <= linked.last && (side === null || side === linked.side);
}

const plain = (text: string): TokenLine => (text ? [{ t: text, c: null }] : []);

function lineTokens(view: View, index: number, side: 'old' | 'new'): TokenLine {
  const line = view.model.lines[index];
  if (side === 'old' && line.kind === 'del') return (line.oldNo !== null && view.oldTokens?.[line.oldNo - 1]) || plain(line.text);
  return (line.newNo !== null && view.newTokens?.[line.newNo - 1]) || plain(line.text);
}

function isCommented(view: View, index: number | null, side: Side): boolean {
  if (index === null) return false;
  const { lines } = view.comments;
  return view.split ? lines[side].has(index) : lines.left.has(index) || lines.right.has(index);
}

function flags(view: View, index: number | null, side: Side, linked: Side | null): string {
  return `${isLinked(view, index, linked) ? ' linked' : ''}${isCommented(view, index, side) ? ' commented' : ''}`;
}

function commentRangesAt(view: View, index: number, side: Side): Range[] {
  const { parts } = view.comments;
  if (view.split) return parts[side].get(index) ?? NO_RANGES;
  const left = parts.left.get(index);
  const right = parts.right.get(index);
  return left && right ? [...left, ...right] : (left ?? right ?? NO_RANGES);
}

function layers(view: View, index: number, side: Side, withMarks: boolean): Layer[] {
  return [
    { ranges: withMarks ? view.model.lines[index].marks ?? [] : [], className: 'x' },
    { ranges: commentRangesAt(view, index, side), className: 'cr' },
    { ranges: findRanges(view.model.lines[index].text, view.query), className: index === view.current ? 'found current' : 'found' },
  ];
}

function draftTargets(lines: DiffLine[], prefix: string): CommentTarget[] {
  const keys = draftKeys(prefix);
  if (keys.length === 0) return NO_TARGETS;
  const targets: CommentTarget[] = [];
  for (const key of keys) {
    const [side, number] = key.slice(prefix.length).split('|');
    const line = Number(number);
    if ((side !== 'left' && side !== 'right') || !Number.isInteger(line)) continue;
    const index = lines.findIndex((item) => (side === 'right' ? item.newNo === line : item.oldNo === line));
    if (index >= 0) targets.push(lineTarget(lines, index, side));
  }
  return targets;
}

function placeIssues(lines: DiffLine[], issues: BuildIssue[]): { byIndex: Map<number, BuildIssue[]>; orphans: BuildIssue[] } {
  const byIndex = new Map<number, BuildIssue[]>();
  const orphans: BuildIssue[] = [];
  if (issues.length === 0) return { byIndex, orphans };
  const indexOf = new Map<number, number>();
  lines.forEach((line, index) => {
    if (line.newNo !== null) indexOf.set(line.newNo, index);
  });
  for (const issue of issues) {
    const index = indexOf.get(issue.line);
    if (index === undefined) {
      orphans.push(issue);
      continue;
    }
    const list = byIndex.get(index);
    if (list) list.push(issue);
    else byIndex.set(index, [issue]);
  }
  return { byIndex, orphans };
}

function IssueList({ issues }: { issues: BuildIssue[] }) {
  return (
    <div class="issues">
      {issues.map((issue, i) => (
        <p key={i} class={`issue ${issue.severity}`}>
          <span class="issue-kind">{issue.severity === 'error' ? 'Build error' : 'Build warning'}</span>
          {issue.code && <code>{issue.code}</code>}
          <span class="issue-text">{issue.message}</span>
        </p>
      ))}
    </div>
  );
}

function extras(view: View, index: number, span: number): VNode[] {
  const rows: VNode[] = [];
  const issues = view.annotations.get(index);
  if (issues) {
    rows.push(
      <tr class="issue-row" key={`i${index}`}>
        <td colSpan={span}>
          <div class="thread-wrap">
            <IssueList issues={issues} />
          </div>
        </td>
      </tr>,
    );
  }
  const threads = view.showThreads ? view.placement.byIndex.get(index) : undefined;
  if (threads) {
    rows.push(
      <tr class="thread-row" key={`t${index}`}>
        <td colSpan={span}>
          <div class="thread-wrap">
            {threads.map((thread) => view.renderThread(thread, { anchor: thread.side === 'right' ? view.placement.anchors.get(thread.id) ?? null : null }))}
          </div>
        </td>
      </tr>,
    );
  }
  for (const target of view.composers) if (target.end.index === index) rows.push(view.renderComposer(target, span));
  return rows;
}

function cell(view: View, index: number, side: 'left' | 'right', withMarks: boolean, state: string) {
  const line = view.model.lines[index];
  return (
    <td class={`code ${line.kind}${state}`} data-sign={SIGN[line.kind]} data-i={index} data-side={view.split ? side : undefined}>
      {renderTokens(lineTokens(view, index, side === 'left' ? 'old' : 'new'), layers(view, index, side, withMarks))}
    </td>
  );
}

interface ChunkProps {
  rows: Row[];
  version: string;
  view: { current: View | undefined };
}

const RowChunk = memo(
  ({ rows, view: ref }: ChunkProps) => {
    const view = ref.current;
    if (!view) return null;
    const out: VNode[] = [];
    for (const row of rows) {
      if (row.type === 'hunk') {
        out.push(<HunkRow key={`h${row.item.key}`} item={row.item} numSpan={view.split ? 1 : 2} codeSpan={view.split ? 3 : 1} onExpand={view.expand} />);
        continue;
      }
      if (row.type === 'line') {
        const line = view.model.lines[row.index];
        const side = line.kind === 'del' ? 'left' : 'right';
        const state = flags(view, row.index, side, null);
        out.push(
          <tr key={`l${row.index}`}>
            <td class={`num ${line.kind}${state}`}>{line.oldNo ?? ''}</td>
            <td class={`num ${line.kind}${state}`}>{line.newNo ?? ''}</td>
            {cell(view, row.index, side, true, state)}
          </tr>,
        );
        out.push(...extras(view, row.index, 3));
        continue;
      }
      const left = row.left !== null ? view.model.lines[row.left] : null;
      const right = row.right !== null ? view.model.lines[row.right] : null;
      const leftState = flags(view, row.left, 'left', 'left');
      const rightState = flags(view, row.right, 'right', 'right');
      out.push(
        <tr key={`s${row.left}:${row.right}`}>
          {left && row.left !== null ? (
            <>
              <td class={`num ${left.kind}${leftState}`}>{left.oldNo ?? ''}</td>
              {cell(view, row.left, 'left', left.kind !== 'ctx', leftState)}
            </>
          ) : (
            <>
              <td class="num empty" />
              <td class="code empty" />
            </>
          )}
          {right && row.right !== null ? (
            <>
              <td class={`num ${right.kind}${rightState}`}>{right.newNo ?? ''}</td>
              {cell(view, row.right, 'right', true, rightState)}
            </>
          ) : (
            <>
              <td class="num empty" />
              <td class="code empty" />
            </>
          )}
        </tr>,
      );
      const indexes = row.left === row.right ? [row.left] : [row.left, row.right];
      for (const index of indexes) if (index !== null) out.push(...extras(view, index, 4));
    }
    return <tbody>{out}</tbody>;
  },
  (previous, next) => previous.rows === next.rows && previous.version === next.version,
);

export function measure(lines: DiffLine[], tabSize: number): { columns: number; digits: number } {
  let columns = 0;
  let largest = 0;
  for (const line of lines) {
    let column = 0;
    for (let i = 0; i < line.text.length; i++) column = line.text.charCodeAt(i) === 9 ? column + tabSize - (column % tabSize) : column + 1;
    if (column > columns) columns = column;
    largest = Math.max(largest, line.oldNo ?? 0, line.newNo ?? 0);
  }
  return { columns, digits: Math.max(3, String(largest).length) };
}

export const DiffBody = memo(DiffBodyImpl);

function DiffBodyImpl(p: DiffBodyProps) {
  const [expansion, setExpansion] = useState(() => ({ model: p.model, map: NO_EXPANSION }));
  const [composerState, setComposerState] = useState(() => ({ model: p.model, targets: draftTargets(p.model.lines, `${p.draftScope}|${p.path}|`) }));
  const [growth, setGrowth] = useState(() => ({ model: p.model, split: p.split, limit: Math.max(ROWS_PER_BODY, p.restore?.rows ?? 0) }));
  const [initial] = useState(() => ({ model: p.model, split: p.split, height: p.restore?.height ?? 0 }));
  const expanded = expansion.model === p.model ? expansion.map : NO_EXPANSION;
  const composers = composerState.model === p.model ? composerState.targets : NO_TARGETS;
  const limit = growth.model === p.model && growth.split === p.split ? growth.limit : ROWS_PER_BODY;
  const root = useContext(ScrollRoot);
  const tabSize = useContext(TabSize);
  const pending = useRef<HTMLTableRowElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLTableElement>(null);
  const plus = useRef<HTMLButtonElement>(null);
  const hovered = useRef<HTMLElement | null>(null);
  const versions = useRef(0);
  const viewRef = useRef<View | undefined>(undefined);
  const latest = useRef({ model: p.model, split: p.split });
  latest.current = { model: p.model, split: p.split };

  const fileThreads = useMemo(() => p.threads.filter((thread) => thread.side === 'file'), [p.threads]);
  const placement = useMemo(
    () =>
      placeThreads(
        p.model.lines,
        p.threads.filter((thread) => thread.side !== 'file'),
      ),
    [p.model, p.threads],
  );
  const annotations = useMemo(() => placeIssues(p.model.lines, p.issues), [p.model, p.issues]);
  const linkedSpan = useMemo(() => {
    const found = p.linked ? spanIndexes(p.model.lines, p.linked) : null;
    return found && p.linked ? { side: p.linked.side, ...found } : null;
  }, [p.model, p.linked]);
  const linkPins = useRef<{ model: DiffModel; set: Set<number> }>({ model: p.model, set: new Set() });
  if (linkPins.current.model !== p.model) linkPins.current = { model: p.model, set: new Set() };
  if (linkedSpan && p.linked?.scroll) {
    const last = Math.min(linkedSpan.last, linkedSpan.first + MAX_PINNED_LINK);
    for (let index = linkedSpan.first; index <= last; index++) linkPins.current.set.add(index);
  }
  const stickyPins = linkPins.current.set;
  const pinned = useMemo(() => {
    const set = new Set<number>(stickyPins);
    if (p.showThreads) for (const indexes of placement.covered.values()) for (const index of indexes) set.add(index);
    if (p.reveal) set.add(p.reveal.index);
    for (const index of annotations.byIndex.keys()) set.add(index);
    for (const target of composers) for (let index = target.start.index; index <= target.end.index; index++) set.add(index);
    return set;
  }, [placement, p.showThreads, p.reveal, annotations, composers, stickyPins, stickyPins.size]);
  const items = useMemo(() => layout(p.model.lines, p.full ? Infinity : CONTEXT_LINES, pinned, expanded), [p.model, p.full, pinned, expanded]);
  const rows = useMemo<Row[]>(
    () => (p.split ? toSplitRows(items, p.model.lines) : items.map((item) => (item.type === 'hunk' ? { type: 'hunk', item } : { type: 'line', index: item.index }))),
    [p.split, items, p.model],
  );
  const chunks = useMemo(() => {
    const list: Row[][] = [];
    for (let i = 0; i < rows.length; i += ROWS_PER_BODY) list.push(rows.slice(i, i + ROWS_PER_BODY));
    return list;
  }, [rows]);
  const chunkOf = useMemo(() => {
    const map = new Map<number, number>();
    chunks.forEach((chunk, c) => {
      for (const row of chunk) {
        if (row.type === 'line') map.set(row.index, c);
        else if (row.type === 'pair') {
          if (row.left !== null) map.set(row.left, c);
          if (row.right !== null) map.set(row.right, c);
        }
      }
    });
    return map;
  }, [chunks]);
  const size = useMemo(() => measure(p.model.lines, tabSize), [p.model, tabSize]);
  const total = rows.length;
  const scrollTarget = p.reveal
    ? { index: p.reveal.index, key: `r${p.reveal.tick}` }
    : p.linked?.scroll && linkedSpan
      ? { index: linkedSpan.first, key: `l${p.linked.scroll}` }
      : null;
  const targetIndex = scrollTarget?.index;
  const revealRow = useMemo(() => {
    if (targetIndex === undefined) return -1;
    return rows.findIndex((row) => (row.type === 'line' ? row.index === targetIndex : row.type === 'pair' ? row.left === targetIndex || row.right === targetIndex : false));
  }, [rows, targetIndex]);
  const revealed = useRef('');
  const markedRow = useMemo(() => (p.full ? lastMarkedRow(rows, p.model.lines, pinned) : -1), [p.full, rows, p.model, pinned]);
  const neededRow = Math.max(revealRow, markedRow);
  const lastOpenRow = useMemo(() => {
    const open = new Set<number>();
    if (p.showThreads) for (const [index, list] of placement.byIndex) if (list.some((thread) => !thread.pendingId && !isResolved(thread.status))) open.add(index);
    const holds = (index: number | null) => index !== null && open.has(index);
    for (let row = open.size === 0 ? -1 : rows.length - 1; row >= 0; row--) {
      const item = rows[row];
      if (item.type === 'line' ? holds(item.index) : item.type === 'pair' && (holds(item.left) || holds(item.right))) return row;
    }
    return -1;
  }, [placement, p.showThreads, rows]);
  const seek = useRef({ row: lastOpenRow, limit, tracking: p.tracking });
  seek.current = { row: lastOpenRow, limit, tracking: p.tracking };

  useEffect(() => {
    if (neededRow >= limit) setGrowth({ model: p.model, split: p.split, limit: neededRow + ROWS_PER_BODY });
  }, [neededRow, limit, p.model, p.split]);

  useEffect(() => {
    if (!scrollTarget || revealed.current === scrollTarget.key || revealRow < 0 || revealRow >= limit) return;
    const row = table.current?.querySelector<HTMLElement>(`td.code[data-i="${scrollTarget.index}"]`)?.closest('tr');
    if (!row) return;
    revealed.current = scrollTarget.key;
    if (!p.reveal) p.onLinkShown();
    row.scrollIntoView({ block: 'center' });
    row.classList.add('revealed');
    setTimeout(() => row.classList.remove('revealed'), 1600);
  });
  const mounted = Math.min(limit, total);
  const busy = expanded.size > 0 || composers.length > 0;
  const onState = useRef(p.onState);
  onState.current = p.onState;

  useEffect(() => onState.current?.(mounted, busy), [mounted, busy]);
  useEffect(() => () => onState.current?.(0, false), []);

  useEffect(() => {
    const element = pending.current;
    if (limit >= total || !element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[entries.length - 1].isIntersecting) return;
        setGrowth((previous) => {
          const { model, split } = latest.current;
          const base = previous.model === model && previous.split === split ? previous.limit : ROWS_PER_BODY;
          return { model, split, limit: base + GROWTH };
        });
      },
      { root, rootMargin: PENDING_MARGIN },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [limit, total, root]);

  const comments = useMemo<CommentMarks>(() => {
    const parts: SideRanges = { left: new Map(), right: new Map() };
    const lines: SideLines = { left: new Set(), right: new Set() };
    const add = (side: Side, found: Map<number, Range[]>) => {
      for (const [index, list] of found) parts[side].set(index, [...(parts[side].get(index) ?? []), ...list]);
    };
    if (p.showThreads) {
      for (const threads of placement.byIndex.values()) {
        for (const thread of threads) {
          const anchor = placement.anchors.get(thread.id);
          if (!anchor || thread.side === 'file' || isResolved(thread.status)) continue;
          const indexes = placement.covered.get(thread.id) ?? [];
          if (coversLines(anchor)) for (const index of indexes) lines[thread.side].add(index);
          else add(thread.side, anchorRanges(p.model.lines, indexes, anchor));
        }
      }
    }
    for (const target of composers) add(target.side, targetRanges(p.model.lines, target));
    return { parts, lines };
  }, [placement, p.model, p.showThreads, composers]);

  const expand = (key: number, direction: Direction) =>
    setExpansion((previous) => {
      const next = new Map(previous.model === p.model ? previous.map : NO_EXPANSION);
      const current = next.get(key) ?? { top: 0, bottom: 0 };
      if (direction === 'all') next.set(key, { top: Infinity, bottom: 0 });
      else if (direction === 'up') next.set(key, { ...current, bottom: current.bottom + STEP });
      else next.set(key, { ...current, top: current.top + STEP });
      return { model: p.model, map: next };
    });

  const openComposer = (index: number, side: Side) => {
    const element = table.current;
    const picked = element ? pickText(element) : null;
    const target = picked ? resolveTarget(p.model.lines, picked.side, picked.start, picked.end) : null;
    const covers = !!target && index >= target.start.index && index <= target.end.index && (!p.split || target.side === side);
    if (covers && element) clearSelection(element);
    const next = covers && target ? target : lineTarget(p.model.lines, index, side);
    setComposerState((previous) => ({
      model: p.model,
      targets: [...(previous.model === p.model ? previous.targets : NO_TARGETS).filter((item) => item.side !== next.side || item.end.index !== next.end.index), next],
    }));
  };

  const closeComposer = (target: CommentTarget) =>
    setComposerState((previous) => ({ model: previous.model, targets: previous.targets.filter((item) => item !== target) }));

  const renderComposer = (target: CommentTarget, span: number) => {
    const range = targetRange(p.model.lines, target);
    return (
      <tr class="thread-row" key={`c${target.side}${target.end.index}`}>
        <td colSpan={span}>
          <div class="thread-wrap">
            <MarkdownEditor
              placeholder="Leave a comment"
              submitLabel={p.reviewing ? 'Add review comment' : 'Start a review'}
              secondaryLabel="Add single comment"
              autoFocus
              draftKey={range ? `${p.draftScope}|${p.path}|${range.side}|${range.end.line}` : undefined}
              anchor={target.side === 'right' ? targetAnchor(p.model.lines, target) : null}
              language={p.language}
              onUpload={p.onUpload}
              onSearchPeople={p.onSearchPeople}
              onSubmit={async (content, mentions) => {
                if (!range) throw new Error('This line cannot be commented on.');
                p.onReview(range, content, mentions);
                closeComposer(target);
              }}
              onSecondary={async (content) => {
                if (!range) throw new Error('This line cannot be commented on.');
                await p.onCreate(range, content);
                closeComposer(target);
              }}
              onCancel={() => closeComposer(target)}
            />
          </div>
        </td>
      </tr>
    );
  };

  viewRef.current = {
    model: p.model,
    oldTokens: p.oldTokens,
    newTokens: p.newTokens,
    split: p.split,
    showThreads: p.showThreads,
    placement,
    composers,
    comments,
    query: p.query,
    current: p.currentIndex,
    annotations: annotations.byIndex,
    linked: linkedSpan,
    renderThread: p.renderThread,
    renderComposer,
    expand,
  };

  const baseVersion = useMemo(() => ++versions.current, [p.model, p.oldTokens, p.newTokens, p.split, p.showThreads, p.renderThread]);
  const signatures = new Array<string>(chunks.length).fill('');
  const mark = (index: number, text: string) => {
    const c = chunkOf.get(index);
    if (c !== undefined) signatures[c] += `${index}${text}`;
  };
  if (p.showThreads) for (const [index, threads] of placement.byIndex) mark(index, `t${threads.map((t) => `${t.id}.${t.status}.${t.comments.length}`).join(',')};`);
  for (const side of SIDES) {
    for (const [index, list] of comments.parts[side]) mark(index, `r${side}:${list.join(',')};`);
    for (const index of comments.lines[side]) mark(index, `w${side};`);
  }
  for (const target of composers) mark(target.end.index, `c${target.side}${target.end.index}:${target.start.index}.${target.start.offset}.${target.end.offset};`);
  if (p.query) p.model.lines.forEach((line, index) => line.text.toLowerCase().includes(p.query) && mark(index, `q${p.query};`));
  if (p.currentIndex !== null) mark(p.currentIndex, 'cur;');
  for (const [index, list] of annotations.byIndex) mark(index, `i${list.length};`);
  if (linkedSpan) for (let index = linkedSpan.first; index <= linkedSpan.last; index++) mark(index, `k${linkedSpan.side};`);

  const place = (target: HTMLElement) => {
    const button = plus.current;
    const container = body.current;
    const index = Number(target.dataset.i);
    const line = p.model.lines[index];
    if (!button || !container || !line) return;
    const side = target.dataset.side === 'left' || target.dataset.side === 'right' ? target.dataset.side : line.kind === 'del' ? 'left' : 'right';
    const cellBox = target.getBoundingClientRect();
    const box = container.getBoundingClientRect();
    button.style.transform = `translate(${cellBox.left - box.left + container.scrollLeft + 2}px, ${cellBox.top - box.top + 1}px)`;
    button.dataset.i = String(index);
    button.dataset.side = side;
    button.classList.add('on');
    hovered.current = target;
  };

  const commentOn = (cell: HTMLElement) => {
    const index = Number(cell.dataset.i);
    const line = p.model.lines[index];
    if (!line) return false;
    openComposer(index, cell.dataset.side === 'left' || cell.dataset.side === 'right' ? cell.dataset.side : line.kind === 'del' ? 'left' : 'right');
    return true;
  };
  const commentOnCell = useRef(commentOn);
  commentOnCell.current = commentOn;

  useEffect(() => {
    const element = body.current;
    if (!element) return;
    const onLine = (event: Event) => {
      const row = event.target instanceof HTMLElement ? event.target : null;
      const cells = row?.querySelectorAll<HTMLElement>(':scope > td.code[data-i]');
      const cell = cells?.[cells.length - 1];
      if (cell && commentOnCell.current(cell)) event.preventDefault();
    };
    const onSeek = (event: Event) => {
      const { row, limit, tracking } = seek.current;
      if (row >= limit) setGrowth({ ...latest.current, limit: row + ROWS_PER_BODY });
      else if (!tracking) (event as CustomEvent<Seek>).detail.ready = true;
    };
    element.addEventListener(LINE_EVENT, onLine);
    element.addEventListener(SEEK_EVENT, onSeek);
    return () => {
      element.removeEventListener(LINE_EVENT, onLine);
      element.removeEventListener(SEEK_EVENT, onSeek);
    };
  }, []);

  const codeCells = () => [...(table.current?.querySelectorAll<HTMLElement>('td.code[data-i]') ?? [])];

  const onLeave = () => {
    hovered.current = null;
    plus.current?.classList.remove('on');
  };

  const lineCell = (element: Element): HTMLElement | null => {
    const code = element.closest<HTMLElement>('td.code[data-i]');
    if (code) return code;
    const cell = element.closest('td');
    const next = cell?.nextElementSibling;
    if (next instanceof HTMLElement && next.matches('td.code[data-i]')) return next;
    const row = cell?.parentElement;
    return row && !p.split ? row.querySelector<HTMLElement>(':scope > td.code[data-i]') : null;
  };

  const onOver = (event: MouseEvent) => {
    const element = event.target instanceof Element ? event.target : null;
    if (!element || element.closest('.add-cmt')) return;
    const number = element.closest<HTMLElement>('td.num');
    if (number && !number.title && numberCell(number, p.split)) number.title = LINK_HINT;
    const target = lineCell(element);
    if (!target) onLeave();
    else if (target !== hovered.current) place(target);
  };

  const onPlusFocus = () => {
    if (hovered.current?.isConnected) return;
    const first = codeCells()[0];
    if (first) place(first);
  };

  const onPlusKey = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const list = codeCells();
    const at = hovered.current ? list.indexOf(hovered.current) : -1;
    const next = list[Math.min(list.length - 1, Math.max(0, at + (event.key === 'ArrowDown' ? 1 : -1)))];
    if (!next) return;
    place(next);
    next.scrollIntoView({ block: 'nearest' });
  };

  const onPlusClick = () => {
    const index = plus.current?.dataset.i;
    if (index === undefined) return;
    openComposer(Number(index), plus.current?.dataset.side === 'left' ? 'left' : 'right');
  };

  const onTableDown = (event: MouseEvent) => {
    if (event.shiftKey && numberCell(event.target, p.split)) event.preventDefault();
    if (p.split) lockSide(event);
  };

  const onNumberClick = (event: MouseEvent) => {
    const target = numberCell(event.target, p.split);
    if (!target) return;
    const side: Side | null = target.cellIndex === 0 ? 'left' : target.cellIndex === (p.split ? 2 : 1) ? 'right' : null;
    if (!side) return;
    const number = Number(target.textContent);
    const anchor = event.shiftKey && p.linked?.side === side ? p.linked.start : number;
    p.onLink({ side, start: Math.min(anchor, number), end: Math.max(anchor, number) });
  };

  const visibleChunks = Math.ceil(mounted / ROWS_PER_BODY);
  const width = p.split || p.wrap ? undefined : `max(100%, calc(${2 * size.digits + size.columns}ch + 72px))`;
  const gutter = p.split ? '56px' : `calc(${2 * size.digits}ch + 40px)`;
  const intrinsic = initial.height && initial.model === p.model && initial.split === p.split ? initial.height : total * ROW_HEIGHT;

  return (
    <div class="fbody" ref={body} style={{ containIntrinsicSize: `auto ${intrinsic}px`, '--gutter': gutter }} onMouseOver={onOver} onMouseLeave={onLeave}>
      <button
        class="add-cmt"
        ref={plus}
        aria-label="Comment on this line"
        title="Comment on this line, or on the selected text"
        onMouseDown={(event) => event.preventDefault()}
        onClick={onPlusClick}
        onFocus={onPlusFocus}
        onKeyDown={onPlusKey}
      >
        <Icon name="plus" />
      </button>
      {p.showThreads && fileThreads.length > 0 && (
        <div class="file-threads">{fileThreads.map((thread) => p.renderThread(thread, { anchor: null }))}</div>
      )}
      <table
        ref={table}
        class={`diff ${p.split ? 'split' : 'unified'}${p.wrap ? ' wrap' : ''}`}
        style={{ width, tabSize: String(tabSize) }}
        onMouseDown={onTableDown}
        onClick={onNumberClick}
        onDblClick={(event) => trimTrailingSpace(event.target)}
      >
        {p.split ? (
          <colgroup>
            <col class="c-num" />
            <col />
            <col class="c-num" />
            <col />
          </colgroup>
        ) : (
          <colgroup>
            <col style={{ width: `calc(${size.digits}ch + 20px)` }} />
            <col style={{ width: `calc(${size.digits}ch + 20px)` }} />
            <col />
          </colgroup>
        )}
        {chunks.slice(0, visibleChunks).map((chunk, c) => (
          <RowChunk key={c} rows={chunk} version={`${baseVersion}|${signatures[c]}`} view={viewRef} />
        ))}
        {limit < total && (
          <tbody>
            <tr class="pending" aria-hidden="true" ref={pending}>
              <td colSpan={p.split ? 4 : 3} style={{ height: `${(total - limit) * ROW_HEIGHT}px` }} />
            </tr>
          </tbody>
        )}
      </table>
      {annotations.orphans.length > 0 && (
        <div class="orphans">
          <p class="orphans-title">Build issues on lines outside this diff</p>
          <IssueList issues={annotations.orphans} />
        </div>
      )}
      {p.showThreads && placement.orphans.length > 0 && (
        <div class="orphans">
          <p class="orphans-title">Comments on lines outside this diff</p>
          {placement.orphans.map((thread) => p.renderThread(thread, { anchor: null, detached: true }))}
        </div>
      )}
    </div>
  );
}
