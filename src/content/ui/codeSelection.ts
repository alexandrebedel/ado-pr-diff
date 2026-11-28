import type { LinePoint } from '../model/selection';
import type { Side } from '../model/types';

const CELL = 'td.code[data-i]';

interface SelectionScope {
  getSelection?: () => Selection | null;
}

export interface PickedText {
  side: Side | null;
  start: LinePoint;
  end: LinePoint;
}

export function selectionOf(node: Node): Selection | null {
  const scope = node.getRootNode() as unknown as SelectionScope;
  return scope.getSelection?.() ?? document.getSelection();
}

function cellOf(node: Node): HTMLElement | null {
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  return element?.closest<HTMLElement>(CELL) ?? null;
}

function offsetIn(cell: HTMLElement, node: Node, offset: number): number {
  const range = document.createRange();
  range.selectNodeContents(cell);
  range.setEnd(node, offset);
  return range.toString().length;
}

function pointIn(cell: HTMLElement, offset: number): [Node, number] {
  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
  let remaining = offset;
  let last: Text | null = null;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (remaining <= node.data.length) return [node, remaining];
    remaining -= node.data.length;
    last = node;
  }
  return last ? [last, last.data.length] : [cell, cell.childNodes.length];
}

const sideOf = (cell: HTMLElement): Side | null => (cell.dataset.side === 'left' || cell.dataset.side === 'right' ? cell.dataset.side : null);

export function pickText(table: HTMLElement): PickedText | null {
  const selection = selectionOf(table);
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!range.intersectsNode(table)) return null;
  const inside = (cell: HTMLElement | null) => (cell && table.contains(cell) ? cell : null);
  const startCell = inside(cellOf(range.startContainer));
  let endCell = inside(cellOf(range.endContainer));
  const side = startCell ? sideOf(startCell) : endCell ? sideOf(endCell) : null;
  if (side && endCell && sideOf(endCell) !== side) endCell = null;
  let cells: HTMLElement[] = [];
  if (!startCell || !endCell) {
    cells = [...table.querySelectorAll<HTMLElement>(CELL)].filter((cell) => (!side || sideOf(cell) === side) && range.intersectsNode(cell));
  }
  const first = startCell ?? cells[0];
  const last = endCell ?? cells[cells.length - 1];
  if (!first || !last) return null;
  return {
    side: sideOf(first),
    start: { index: Number(first.dataset.i), offset: startCell ? offsetIn(first, range.startContainer, range.startOffset) : 0 },
    end: { index: Number(last.dataset.i), offset: endCell ? offsetIn(last, range.endContainer, range.endOffset) : (last.textContent ?? '').length },
  };
}

export function trimTrailingSpace(target: EventTarget | null) {
  const cell = target instanceof Element ? target.closest<HTMLElement>(CELL) : null;
  if (!cell) return;
  const selection = selectionOf(cell);
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  if (!cell.contains(range.startContainer) || !cell.contains(range.endContainer)) return;
  const text = range.toString();
  const kept = text.trimEnd().length;
  if (kept === 0 || kept === text.length) return;
  const [node, offset] = pointIn(cell, offsetIn(cell, range.startContainer, range.startOffset) + kept);
  selection.setBaseAndExtent(range.startContainer, range.startOffset, node, offset);
}

export function clearSelection(node: Node) {
  selectionOf(node)?.removeAllRanges();
}
