export type Inline =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'strong'; value: string }
  | { type: 'em'; value: string }
  | { type: 'link'; href: string; label: string }
  | { type: 'image'; src: string; alt: string }
  | { type: 'mention'; name: string };

export type Block =
  | { type: 'p'; lines: Inline[][] }
  | { type: 'pre'; value: string; lang: string }
  | { type: 'list'; ordered: boolean; items: Inline[][] }
  | { type: 'quote'; lines: Inline[][] }
  | { type: 'heading'; content: Inline[] };

const SAFE_URL = /^https?:\/\//i;
const FENCE = /^\s*```\s*([\w-]*)/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/;
const ORDERED = /^\s*\d+[.)]\s+/;
const QUOTE = /^\s*>\s?/;
const HEADING = /^#{1,6}\s+/;
const BLANK = /^\s*$/;
const INLINE =
  /(`[^`\n]+`)|(!?\[[^\]\n]{0,500}\]\([^)\s]{1,2048}\))|(\*\*[^*\n]+\*\*)|(__[^_\n]+__)|(\*[^*\s][^*\n]*\*)|(\b_[^_\s][^_\n]*_\b)|(https?:\/\/[^\s<>()]{0,2048}[^\s<>().,;:!?'"])|(@<[0-9A-Fa-f-]{36}>)/g;
const LINK = /^(!?)\[([^\]]*)\]\(([^)\s]+)\)$/;

function removeComments(text: string): string {
  let out = '';
  let index = 0;
  for (;;) {
    const start = text.indexOf('<!--', index);
    if (start === -1) break;
    const end = text.indexOf('-->', start + 4);
    if (end === -1) break;
    out += text.slice(index, start);
    index = end + 3;
  }
  return out + text.slice(index);
}

function stripComments(lines: string[]): string[] {
  const out: string[] = [];
  let prose: string[] = [];
  let fenced = false;
  const flush = () => {
    if (prose.length) out.push(...removeComments(prose.join('\n')).split('\n'));
    prose = [];
  };
  for (const line of lines) {
    if (FENCE.test(line)) {
      flush();
      fenced = !fenced;
      out.push(line);
    } else if (fenced) out.push(line);
    else prose.push(line);
  }
  flush();
  return out;
}

const ATTACHMENT_PATH = /^\/[^/]+\/[^/]+\/_apis\/git\/repositories\/[^/]+\/pullRequests\/\d+\/attachments\/[^/]+$/i;

export function isAttachmentUrl(src: string): boolean {
  if (/[\\]|%2f|%5c|%2e/i.test(src)) return false;
  try {
    const url = new URL(src);
    return url.origin === 'https://dev.azure.com' && !url.search && !url.hash && ATTACHMENT_PATH.test(url.pathname);
  } catch {
    return false;
  }
}

export function parseInline(text: string, mentions: Record<string, string> = {}): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0;
    const token = match[0];
    if (index > last) out.push({ type: 'text', value: text.slice(last, index) });
    if (match[1]) out.push({ type: 'code', value: token.slice(1, -1) });
    else if (match[2]) {
      const link = LINK.exec(token);
      const href = link?.[3] ?? '';
      const isImage = link?.[1] === '!';
      const label = link?.[2] || (isImage ? 'image' : href);
      if (!SAFE_URL.test(href)) out.push({ type: 'text', value: label });
      else if (isImage) out.push({ type: 'image', src: href, alt: link?.[2] ?? '' });
      else out.push({ type: 'link', href, label });
    } else if (match[3] || match[4]) out.push({ type: 'strong', value: token.slice(2, -2) });
    else if (match[5] || match[6]) out.push({ type: 'em', value: token.slice(1, -1) });
    else if (match[7]) out.push({ type: 'link', href: token, label: token });
    else if (match[8]) out.push({ type: 'mention', name: mentions[token.slice(2, -1).toLowerCase()] ?? 'someone' });
    last = index + token.length;
  }
  if (last < text.length) out.push({ type: 'text', value: text.slice(last) });
  return out;
}

function plainText(nodes: Inline[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case 'link':
          return node.label;
        case 'image':
          return node.alt || 'image';
        case 'mention':
          return `@${node.name}`;
        default:
          return node.value;
      }
    })
    .join('');
}

function blockLines(block: Exclude<Block, { type: 'pre' }>): Inline[][] {
  if (block.type === 'heading') return [block.content];
  return block.type === 'list' ? block.items : block.lines;
}

export function excerpt(source: string, mentions: Record<string, string> = {}): string {
  let code = '';
  for (const block of parseMarkdown(source, mentions)) {
    if (block.type === 'pre') {
      code ||= block.lang === 'suggestion' ? 'Suggested change' : (block.value.split('\n').find((line) => line.trim()) ?? '').trim();
      continue;
    }
    const text = blockLines(block).map(plainText).join(' ').trim();
    if (text) return text;
  }
  return code;
}

export function parseMarkdown(source: string, mentions: Record<string, string> = {}): Block[] {
  const lines = stripComments(source.replace(/\r\n?/g, '\n').split('\n'));
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = FENCE.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !FENCE.test(lines[i])) body.push(lines[i++]);
      i++;
      blocks.push({ type: 'pre', value: body.join('\n'), lang: fence[1].toLowerCase() });
      continue;
    }
    if (BLANK.test(line)) {
      i++;
      continue;
    }
    if (LIST_ITEM.test(line)) {
      const ordered = ORDERED.test(line);
      const items: Inline[][] = [];
      while (i < lines.length && LIST_ITEM.test(lines[i])) items.push(parseInline(lines[i++].replace(LIST_ITEM, ''), mentions));
      blocks.push({ type: 'list', ordered, items });
      continue;
    }
    if (QUOTE.test(line)) {
      const quoted: Inline[][] = [];
      while (i < lines.length && QUOTE.test(lines[i])) quoted.push(parseInline(lines[i++].replace(QUOTE, ''), mentions));
      blocks.push({ type: 'quote', lines: quoted });
      continue;
    }
    if (HEADING.test(line)) {
      blocks.push({ type: 'heading', content: parseInline(line.replace(HEADING, ''), mentions) });
      i++;
      continue;
    }
    const paragraph: Inline[][] = [];
    while (i < lines.length && !BLANK.test(lines[i]) && !FENCE.test(lines[i]) && !LIST_ITEM.test(lines[i]) && !QUOTE.test(lines[i])) {
      paragraph.push(parseInline(lines[i++], mentions));
    }
    blocks.push({ type: 'p', lines: paragraph });
  }
  return blocks;
}
