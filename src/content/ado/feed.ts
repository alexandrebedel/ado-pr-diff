const FEED = '.activity-feed-list';
const FILTER = '.repos-activity-filter-dropdown';
const CARD = '.bolt-card-content';
const CONVERSATION = '.repos-discussion-thread';
const REPLY = ':is(input, textarea)[class*="threadId-"]';
const FILE_LINK = 'a.comment-file-header-link[href*="discussionId="]';
const REPLY_CLASS = /(?:^|\s)threadId-(\d{1,10})(?:\s|$)/;
const COMMENT = '.repos-comment-viewer';
const BODY = '.markdown-content';
const EXCERPT = '.comment-file-diff-container';

interface Revision {
  text: string;
  count: number;
}

const owners = new WeakMap<HTMLElement, { id: number; first: string }>();
const revisions = new Map<string, Revision>();

export interface NativeCard {
  id: number;
  element: HTMLElement;
  signature: string;
}

export function threadIdOf(replyClass: string | null | undefined, fileLink: string | null | undefined): number | null {
  const fromReply = replyClass ? REPLY_CLASS.exec(replyClass)?.[1] : null;
  if (fromReply) return Number(fromReply);
  const fromLink = fileLink ? /[?&]discussionId=(\d{1,10})(?:&|#|$)/.exec(fileLink)?.[1] : null;
  return fromLink ? Number(fromLink) : null;
}

export function revisionOf(known: Map<string, Revision>, key: string, text: string): number {
  const before = known.get(key);
  if (!text || before?.text === text) return before?.count ?? 0;
  const count = before ? before.count + 1 : 0;
  known.set(key, { text, count });
  return count;
}

function outsideComments<T extends HTMLElement>(root: HTMLElement, selector: string): T | null {
  return [...root.querySelectorAll<T>(selector)].find((element) => !element.closest(BODY)) ?? null;
}

function ownerOf(card: HTMLElement, conversation: HTMLElement, first: string): number | null {
  const id = threadIdOf(outsideComments(conversation, REPLY)?.className, nativeFileLink(card)?.href);
  if (id !== null) {
    owners.set(card, { id, first });
    return id;
  }
  const known = owners.get(card);
  return known && first && known.first === first ? known.id : null;
}

export function nativeFileLink(card: HTMLElement): HTMLAnchorElement | null {
  return outsideComments<HTMLAnchorElement>(card, FILE_LINK);
}

export function nativeCards(): NativeCard[] {
  const cards: NativeCard[] = [];
  for (const conversation of document.querySelectorAll<HTMLElement>(`${FEED} ${CONVERSATION}`)) {
    const element = conversation.closest<HTMLElement>(CARD);
    if (!element) continue;
    const comments = [...conversation.querySelectorAll(COMMENT)];
    const id = ownerOf(element, conversation, comments[0]?.id ?? '');
    if (id === null) continue;
    const texts = comments.map((comment) => `${comment.id}:${revisionOf(revisions, `${id}:${comment.id}`, comment.querySelector(BODY)?.textContent ?? '')}`);
    const labels = [...element.querySelectorAll('button')].filter((button) => !button.closest(EXCERPT)).map((button) => button.textContent);
    cards.push({ id, element, signature: JSON.stringify([texts, labels]) });
  }
  return cards;
}

export function nativeFilters(): HTMLElement | null {
  return document.querySelector<HTMLElement>(FILTER)?.parentElement ?? null;
}

export function scrollPane(element: HTMLElement): HTMLElement {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
  }
  return document.documentElement;
}
