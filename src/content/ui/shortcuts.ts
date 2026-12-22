export const SHORTCUTS: Array<[string, string]> = [
  ['n / p', 'Next / previous file'],
  ['j / k', 'Next / previous change; Enter then comments on that line'],
  ['u', 'Next unresolved conversation'],
  ['v', 'Toggle viewed on the current file; marking it goes to the next unviewed one'],
  ['Ctrl+Enter', 'In a comment editor: submit'],
  ['Ctrl+F', 'Find in this pull request'],
  ['Escape', 'Close this panel or the search, or clear the line highlight'],
];

export const MARGIN = 96;
export const LINE_EVENT = 'ado-pr-diff-line';
export const SEEK_EVENT = 'ado-pr-diff-seek';
const LOADING = ':scope > .placeholder, :scope > .released, :scope > .note .loading';
const CURRENT_LINE = 'at';
let currentLine: HTMLElement | null = null;

export function markLine(row: HTMLElement | null) {
  if (currentLine !== row) currentLine?.classList.remove(CURRENT_LINE);
  currentLine = row;
  row?.classList.add(CURRENT_LINE);
}

export function commentOnLine(pane: HTMLElement): boolean {
  if (!startsOnScreen(pane, currentLine)) return false;
  return !currentLine.dispatchEvent(new Event(LINE_EVENT, { bubbles: true, cancelable: true }));
}
const UNRESOLVED = '.thread[data-status="active"], .thread[data-status="pending"], .thread[data-status="unknown"]';
const CHANGED = 'td.code.add, td.code.del';

const TEXT_INPUTS = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number', 'date', 'datetime-local', 'month', 'time', 'week']);

export function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return target instanceof HTMLInputElement && TEXT_INPUTS.has(target.type);
}

function offsetIn(pane: HTMLElement, element: Element): number {
  return element.getBoundingClientRect().top - pane.getBoundingClientRect().top;
}

function follows(from: Node, node: Node): boolean {
  return (from.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

export function startsOnScreen(pane: HTMLElement, element: HTMLElement | null): element is HTMLElement {
  if (!element || !element.isConnected || !pane.contains(element)) return false;
  const box = element.getBoundingClientRect();
  const view = pane.getBoundingClientRect();
  return box.height > 0 && box.top >= view.top - 4 && box.top < view.bottom;
}

export function sectionOf(element: Element | null): HTMLElement | null {
  return element?.closest<HTMLElement>('section.file') ?? null;
}

export function scrollToElement(pane: HTMLElement, element: Element, margin: number) {
  pane.scrollTo({ top: pane.scrollTop + offsetIn(pane, element) - margin });
}

export interface HoldTarget {
  element: HTMLElement;
  margin: number;
  waiting?: boolean;
}

const HOLD_SETTLED_MS = 3000;
const HOLD_MAX_MS = 15_000;
const HOLD_RELEASE = ['wheel', 'touchstart', 'mousedown', 'keydown'];
let releaseHold: (() => void) | null = null;

export function holdScroll(pane: HTMLElement, locate: () => HoldTarget | null): () => void {
  releaseHold?.();
  const start = performance.now();
  let moved = start;
  let frame = 0;
  let last: { element: HTMLElement; top: number; offset: number; height: number } | null = null;
  const release = () => {
    cancelAnimationFrame(frame);
    for (const type of HOLD_RELEASE) document.removeEventListener(type, release, true);
    if (releaseHold === release) releaseHold = null;
  };
  const tick = () => {
    const now = performance.now();
    const target = locate();
    if (target?.element.isConnected) {
      const before = pane.scrollTop;
      const offset = offsetIn(pane, target.element) - target.margin;
      const clamped = !!last && pane.scrollHeight < last.height && before >= pane.scrollHeight - pane.clientHeight - 1;
      if (last?.element === target.element && !clamped && scrolledByUser(before - last.top, offset - last.offset)) {
        release();
        return;
      }
      if (Math.abs(offset) > 1) pane.scrollTo({ top: before + offset });
      const scrolled = pane.scrollTop - before;
      if (Math.abs(scrolled) > 1 || target.waiting) moved = now;
      last = { element: target.element, top: pane.scrollTop, offset: offset - scrolled, height: pane.scrollHeight };
    } else last = null;
    if (now - moved > HOLD_SETTLED_MS || now - start > HOLD_MAX_MS) release();
    else frame = requestAnimationFrame(tick);
  };
  for (const type of HOLD_RELEASE) document.addEventListener(type, release, { capture: true, passive: true });
  releaseHold = release;
  tick();
  return release;
}

function scrolledByUser(scrolled: number, shift: number): boolean {
  return Math.abs(scrolled) > 1 && Math.abs(scrolled + shift) <= 1;
}

export function fileSections(pane: HTMLElement): HTMLElement[] {
  return [...pane.querySelectorAll<HTMLElement>('section.file:not([hidden])')];
}

export function currentSection(pane: HTMLElement): HTMLElement | null {
  return fileSections(pane).find((section) => offsetIn(pane, section) + section.offsetHeight > MARGIN / 2) ?? null;
}

export function stepFile(pane: HTMLElement, delta: 1 | -1, from: HTMLElement | null): HTMLElement | null {
  const sections = fileSections(pane);
  const current = sectionOf(from) ?? currentSection(pane);
  const index = current ? sections.indexOf(current) : -1;
  if (index < 0) return sections[0] ?? null;
  if (delta < 0 && offsetIn(pane, sections[index]) < -4) return sections[index];
  return sections[index + delta] ?? null;
}

export function stepChange(pane: HTMLElement, delta: 1 | -1, from: HTMLElement | null): HTMLElement | null {
  const rows = new Set<HTMLElement>();
  for (const cell of pane.querySelectorAll<HTMLElement>(CHANGED)) if (cell.parentElement) rows.add(cell.parentElement);
  const starts = [...rows].filter((row) => !row.previousElementSibling?.querySelector(CHANGED));
  if (from) return delta > 0 ? starts.find((row) => follows(from, row)) ?? null : starts.reverse().find((row) => follows(row, from)) ?? null;
  if (delta > 0) return starts.find((row) => offsetIn(pane, row) > MARGIN + 4) ?? null;
  return starts.reverse().find((row) => offsetIn(pane, row) < MARGIN - 4) ?? null;
}

export interface Seek {
  ready: boolean;
}

export function threadsReady(section: HTMLElement): boolean {
  if (section.querySelector(LOADING)) return false;
  const body = section.querySelector(':scope > .fbody');
  if (!body) return true;
  const seek = new CustomEvent<Seek>(SEEK_EVENT, { detail: { ready: false } });
  body.dispatchEvent(seek);
  return seek.detail.ready;
}

export function nextUnresolved(pane: HTMLElement, within?: HTMLElement, from?: HTMLElement | null): HTMLElement | null {
  const threads = [...(within ?? pane).querySelectorAll<HTMLElement>(UNRESOLVED)];
  if (within) return threads[0] ?? null;
  if (from) {
    const inside = from.matches('section.file');
    return threads.find((thread) => follows(from, thread) && !thread.contains(from) && (inside || !from.contains(thread))) ?? null;
  }
  return threads.find((thread) => offsetIn(pane, thread) > MARGIN + 4) ?? null;
}
