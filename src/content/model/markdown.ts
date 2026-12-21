import MarkdownIt, { type Token } from 'markdown-it';
import { isAzureOrigin } from '../ado/hosts';

export type Align = 'left' | 'center' | 'right';

export type InlineTag = 'strong' | 'em' | 'u' | 'ins' | 's' | 'del' | 'sub' | 'sup' | 'code' | 'kbd' | 'mark' | 'small';

export type BlockTag =
  | 'p'
  | 'div'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'h5'
  | 'h6'
  | 'blockquote'
  | 'ul'
  | 'ol'
  | 'li'
  | 'table'
  | 'thead'
  | 'tbody'
  | 'tfoot'
  | 'tr'
  | 'th'
  | 'td'
  | 'details'
  | 'summary'
  | 'pre';

export interface ElementNode {
  type: 'element';
  tag: InlineTag | BlockTag;
  children: Node[];
  align?: Align;
  start?: number;
  colSpan?: number;
  rowSpan?: number;
  open?: boolean;
}

export interface LinkNode {
  type: 'link';
  href: string;
  children: Node[];
}

export type Node =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'fence'; value: string; lang: string }
  | { type: 'break' }
  | { type: 'rule' }
  | { type: 'task'; done: boolean }
  | { type: 'image'; src: string; alt: string }
  | { type: 'mention'; name: string }
  | LinkNode
  | ElementNode;

interface Frame {
  children: Node[];
  html: string | null;
}

interface HtmlTag {
  raw: string;
  name: string;
  closing: boolean;
  attributes: string;
}

type HtmlPiece = { text: string } | { mention: string } | { tag: HtmlTag };

const SAFE_URL = /^https?:\/\//i;
const GUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const MENTION = new RegExp(`^<(${GUID})>`, 'i');
const MENTION_LENGTH = 38;
const TASK = /^\[([ xX])\]\s+/;
const SIZED_IMAGE = /!\[([^\]\n]{0,500})\]\(([^)\s]{1,2048})\s+=\d*x\d*\)/y;
const HTML_TOKEN = new RegExp(
  `@<(${GUID})>|<(/?)([a-z][a-z0-9-]*)((?:\\s+[^\\s"'<>/=]+(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'=<>\`]+))?)*)\\s*/?>`,
  'gi',
);
const HTML_ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const COMMENT_OR_CODE = /^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)*(`{3,}|~{3,})[^`\n]*$|`+|<!--/gm;
const PARAGRAPH_END = /\n[ \t]*\n|\n[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)*(?:`{3,}|~{3,})[^`\n]*(?=\n|$)/;
const MAX_DEPTH = 100;
const MAX_SPAN = 1000;

const INLINE_TAGS = new Set<string>(['strong', 'em', 'u', 'ins', 's', 'del', 'sub', 'sup', 'code', 'kbd', 'mark', 'small'] satisfies InlineTag[]);

const BLOCK_TAGS: BlockTag[] = [
  'p',
  'div',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'details',
  'summary',
  'pre',
];

const HTML_ELEMENTS = new Map<string, ElementNode['tag']>([
  ...([...INLINE_TAGS, ...BLOCK_TAGS] as Array<ElementNode['tag']>).map((tag) => [tag, tag] as const),
  ['b', 'strong'],
  ['i', 'em'],
  ['strike', 's'],
]);

const HTML_WRAPPERS = new Set(['a', 'span', 'font', 'center', 'section', 'article']);

const IMPLIED_ENDS = new Map<string, { ends: string[]; within: string[] }>([
  ['li', { ends: ['li'], within: ['ul', 'ol'] }],
  ['tr', { ends: ['tr', 'td', 'th'], within: ['table', 'thead', 'tbody', 'tfoot'] }],
  ['td', { ends: ['td', 'th'], within: ['tr', 'table'] }],
  ['th', { ends: ['td', 'th'], within: ['tr', 'table'] }],
]);

const ATTACHMENT_PATH = /^(?:\/[^/]+){1,2}\/_apis\/git\/repositories\/[^/]+\/pullRequests\/\d+\/attachments\/[^/]+$/i;

export function isAttachmentUrl(src: string): boolean {
  if (/[\\]|%2f|%5c|%2e/i.test(src)) return false;
  try {
    const url = new URL(src);
    return isAzureOrigin(url.origin) && !url.search && !url.hash && ATTACHMENT_PATH.test(url.pathname);
  } catch {
    return false;
  }
}

function createParser() {
  const parser = new MarkdownIt({ html: true, linkify: true });
  parser.validateLink = () => true;
  parser.normalizeLinkText = (text) => text;
  parser.linkify.set({ fuzzyLink: false, fuzzyEmail: false });
  parser.block.ruler.disable('reference');
  parser.inline.ruler.before('image', 'sized_image', (state, silent) => {
    if (state.src[state.pos] !== '!') return false;
    SIZED_IMAGE.lastIndex = state.pos;
    const match = SIZED_IMAGE.exec(state.src);
    if (!match) return false;
    if (!silent) {
      const token = state.push('image', 'img', 0);
      token.content = match[1];
      token.attrSet('src', match[2]);
    }
    state.pos += match[0].length;
    return true;
  });
  parser.inline.ruler.before('autolink', 'mention', (state, silent) => {
    if (state.src[state.pos] !== '<' || state.src[state.pos - 1] !== '@') return false;
    const match = MENTION.exec(state.src.slice(state.pos, state.pos + MENTION_LENGTH));
    if (!match) return false;
    if (!silent) {
      state.pending = state.pending.replace(/@$/, '');
      state.push('mention', '', 0).content = match[1].toLowerCase();
    }
    state.pos += match[0].length;
    return true;
  });
  return parser;
}

const parser = createParser();

function decodeEntities(text: string): string {
  return text.includes('&') ? parser.utils.unescapeAll(text.replace(/\\/g, '\\\\')) : text;
}

function endOfFence(source: string, marker: string, from: number): number {
  const closing = new RegExp(`^[ \\t>]*\\${marker[0]}{${marker.length},}[ \\t]*$`, 'gm');
  closing.lastIndex = from;
  return closing.exec(source) ? closing.lastIndex : source.length;
}

function endOfParagraph(source: string, from: number): number {
  const blank = source.slice(from).search(PARAGRAPH_END);
  return blank === -1 ? source.length : from + blank;
}

function endOfCode(source: string, marker: string, from: number, paragraphEnd: number): number {
  const closing = new RegExp(`(?<!\`)${marker}(?!\`)`).exec(source.slice(from, paragraphEnd));
  return closing ? from + closing.index + marker.length : from;
}

function removeComments(source: string): string {
  if (!source.includes('<!--')) return source;
  const lastEnd = source.lastIndexOf('-->');
  let out = '';
  let kept = 0;
  let paragraphEnd = 0;
  COMMENT_OR_CODE.lastIndex = 0;
  for (let match = COMMENT_OR_CODE.exec(source); match; match = COMMENT_OR_CODE.exec(source)) {
    const after = COMMENT_OR_CODE.lastIndex;
    if (match[1]) COMMENT_OR_CODE.lastIndex = endOfFence(source, match[1], after);
    else if (match[0] !== '<!--') {
      if (paragraphEnd < after) paragraphEnd = endOfParagraph(source, after);
      COMMENT_OR_CODE.lastIndex = endOfCode(source, match[0], after, paragraphEnd);
    }
    else {
      out += source.slice(kept, match.index);
      if (lastEnd >= after) kept = source.indexOf('-->', after) + 3;
      else {
        out += '&lt;!--';
        kept = after;
      }
      COMMENT_OR_CODE.lastIndex = kept;
    }
  }
  return out + source.slice(kept);
}

function htmlPieces(source: string): HtmlPiece[] {
  const pieces: HtmlPiece[] = [];
  let last = 0;
  for (const match of source.matchAll(HTML_TOKEN)) {
    if (match.index > last) pieces.push({ text: source.slice(last, match.index) });
    last = match.index + match[0].length;
    if (match[1]) pieces.push({ mention: match[1].toLowerCase() });
    else pieces.push({ tag: { raw: match[0], name: match[3].toLowerCase(), closing: match[2] === '/', attributes: match[4] } });
  }
  if (last < source.length) pieces.push({ text: source.slice(last) });
  return pieces;
}

function closedTags(tags: HtmlTag[]): Set<HtmlTag> {
  const closed = new Set<HtmlTag>();
  const waiting = new Map<string, HtmlTag[]>();
  for (const tag of tags) {
    const open = waiting.get(tag.name);
    if (tag.closing) {
      const opening = open?.pop();
      if (opening) closed.add(opening);
    } else if (open) open.push(tag);
    else waiting.set(tag.name, [tag]);
  }
  return closed;
}

function attributesOf(source: string): Map<string, string> {
  return new Map([...source.matchAll(HTML_ATTRIBUTE)].map((match) => [match[1].toLowerCase(), decodeEntities(match[2] ?? match[3] ?? match[4] ?? '')]));
}

function textAttribute(token: Token, name: string): string {
  return String(token.attrGet(name) ?? '');
}

function alignOf(value: string | undefined): Align | undefined {
  const align = value?.replace(/^text-align:\s*/, '').toLowerCase();
  return align === 'left' || align === 'center' || align === 'right' ? align : undefined;
}

function countOf(value: string | undefined, limit: number): number | undefined {
  const count = value && /^\d{1,9}$/.test(value.trim()) ? Number(value) : 1;
  return count > 1 ? Math.min(count, limit) : undefined;
}

function imageNode(src: string, alt: string): Node {
  return SAFE_URL.test(src) ? { type: 'image', src, alt } : { type: 'text', value: alt || 'image' };
}

class TreeBuilder {
  readonly root: Node[] = [];
  private readonly stack: Frame[] = [{ children: this.root, html: null }];
  private readonly opened: Frame[] = [];
  private readonly hrefs: string[] = [];

  constructor(private readonly mentions: Record<string, string>) {}

  private get children(): Node[] {
    return this.stack[this.stack.length - 1].children;
  }

  private text(value: string) {
    if (!value) return;
    const last = this.children[this.children.length - 1];
    if (last?.type === 'text') last.value += value;
    else this.children.push({ type: 'text', value });
  }

  private open(node: LinkNode | ElementNode | null, html: string | null = null) {
    const frame: Frame = { children: node ? node.children : this.children, html };
    if (node) this.children.push(node);
    if (html === null) this.opened.push(frame);
    this.stack.push(frame);
  }

  private close() {
    const frame = this.opened.pop();
    const index = frame ? this.stack.lastIndexOf(frame) : -1;
    if (index > 0) this.stack.length = index;
  }

  private closeHtml(name: string): boolean {
    const index = this.stack.map((frame) => frame.html).lastIndexOf(name);
    if (index > 0) this.stack.length = index;
    return index > 0;
  }

  private closeImplied(name: string) {
    const implied = IMPLIED_ENDS.get(name);
    if (!implied) return;
    let end = this.stack.length;
    for (let index = end - 1; index > 0; index--) {
      const { html } = this.stack[index];
      if (html === null || implied.within.includes(html)) break;
      if (implied.ends.includes(html)) end = index;
    }
    this.stack.length = end;
  }

  private htmlTag(tag: HtmlTag, closed: boolean, inline: boolean) {
    const { name } = tag;
    const element = HTML_ELEMENTS.get(name);
    if (name === 'br') this.children.push({ type: 'break' });
    else if (name === 'hr') this.children.push({ type: 'rule' });
    else if (name === 'img') {
      const attributes = attributesOf(tag.attributes);
      this.children.push(imageNode(attributes.get('src') ?? '', attributes.get('alt') ?? ''));
    } else if (!element && !HTML_WRAPPERS.has(name)) this.text(tag.raw);
    else if (tag.closing) {
      if (!this.closeHtml(name) && inline) this.text(tag.raw);
    } else if (!closed && (inline || !element || INLINE_TAGS.has(element))) this.text(tag.raw);
    else if (this.stack.length < MAX_DEPTH) this.openHtml(name, element, attributesOf(tag.attributes));
  }

  private openHtml(name: string, element: ElementNode['tag'] | undefined, attributes: Map<string, string>) {
    if (!element) {
      const href = attributes.get('href') ?? '';
      this.open(name === 'a' && SAFE_URL.test(href) ? { type: 'link', href, children: [] } : null, name);
      return;
    }
    const node: ElementNode = { type: 'element', tag: element, children: [] };
    const align = alignOf(attributes.get('align'));
    const start = element === 'ol' ? countOf(attributes.get('start'), Number.MAX_SAFE_INTEGER) : undefined;
    const colSpan = countOf(attributes.get('colspan'), MAX_SPAN);
    const rowSpan = countOf(attributes.get('rowspan'), MAX_SPAN);
    if (align) node.align = align;
    if (start) node.start = start;
    if (colSpan) node.colSpan = colSpan;
    if (rowSpan) node.rowSpan = rowSpan;
    if (element === 'details' && attributes.has('open')) node.open = true;
    this.closeImplied(name);
    this.open(node, name);
  }

  private inside(...names: string[]): boolean {
    return this.stack.some((frame) => frame.html !== null && names.includes(frame.html));
  }

  private htmlText(value: string) {
    if (this.inside('pre')) {
      this.text(decodeEntities(this.children.length === 0 ? value.replace(/^\r?\n/, '') : value));
      return;
    }
    const last = this.children[this.children.length - 1];
    const text = decodeEntities(value.replace(/\s+/g, ' '));
    if (text === ' ' && (!last || last.type === 'break' || isBlock(last))) return;
    if (this.inside('code', 'a')) this.text(text);
    else this.linkedText(text);
  }

  private linkedText(text: string) {
    let last = 0;
    for (const match of parser.linkify.match(text) ?? []) {
      this.text(text.slice(last, match.index));
      if (SAFE_URL.test(match.url)) this.children.push({ type: 'link', href: match.url, children: [{ type: 'text', value: match.raw }] });
      else this.text(match.raw);
      last = match.lastIndex;
    }
    this.text(text.slice(last));
  }

  private mention(id: string) {
    this.children.push({ type: 'mention', name: this.mentions[id] ?? 'someone' });
  }

  private htmlBlock(source: string) {
    const pieces = htmlPieces(source);
    const closed = closedTags(pieces.flatMap((piece) => ('tag' in piece ? [piece.tag] : [])));
    for (const piece of pieces) {
      if ('tag' in piece) this.htmlTag(piece.tag, closed.has(piece.tag), false);
      else if ('mention' in piece) this.mention(piece.mention);
      else this.htmlText(piece.text);
    }
  }

  private element(token: Token) {
    if (token.hidden) return this.open(null);
    const node: ElementNode = { type: 'element', tag: token.tag as ElementNode['tag'], children: [] };
    const align = alignOf(textAttribute(token, 'style'));
    const start = Number(token.attrGet('start') ?? 1);
    if (align) node.align = align;
    if (start !== 1) node.start = start;
    this.open(node);
  }

  private inline(tokens: Token[], item: boolean) {
    const task = item && tokens[0]?.type === 'text' ? TASK.exec(tokens[0].content) : null;
    if (task) this.children.push({ type: 'task', done: task[1] !== ' ' });
    const tags = new Map<Token, HtmlTag>();
    for (const token of tokens) {
      const [piece] = token.type === 'html_inline' ? htmlPieces(token.content) : [];
      if (piece && 'tag' in piece) tags.set(token, piece.tag);
    }
    const closed = closedTags([...tags.values()]);
    tokens.forEach((token, index) => {
      const tag = tags.get(token);
      if (tag) this.htmlTag(tag, closed.has(tag), true);
      else if (task && index === 0) this.text(token.content.slice(task[0].length));
      else this.add(token);
    });
  }

  private add(token: Token) {
    switch (token.type) {
      case 'text':
        return this.text(token.content);
      case 'softbreak':
      case 'hardbreak':
        this.children.push({ type: 'break' });
        return;
      case 'code_inline':
        this.children.push({ type: 'code', value: token.content });
        return;
      case 'fence':
      case 'code_block':
        this.children.push({ type: 'fence', value: token.content.replace(/\n$/, ''), lang: token.info.trim().split(/\s+/)[0].toLowerCase() });
        return;
      case 'hr':
        this.children.push({ type: 'rule' });
        return;
      case 'image':
        this.children.push(imageNode(textAttribute(token, 'src'), token.content));
        return;
      case 'mention':
        return this.mention(token.content);
      case 'html_block':
        return this.htmlBlock(token.content);
      case 'link_close':
        if (this.children.length === 0) this.text(this.hrefs.pop() ?? '');
        else this.hrefs.pop();
        return this.close();
      case 'link_open': {
        const href = textAttribute(token, 'href');
        this.hrefs.push(SAFE_URL.test(href) ? href : '');
        return this.open(SAFE_URL.test(href) ? { type: 'link', href, children: [] } : null);
      }
    }
    if (token.nesting === 1) this.element(token);
    else if (token.nesting === -1) this.close();
    else this.text(token.content);
  }

  build(tokens: Token[]): Node[] {
    tokens.forEach((token, index) => {
      if (token.type === 'inline') this.inline(token.children ?? [], tokens[index - 2]?.type === 'list_item_open');
      else this.add(token);
    });
    return this.root;
  }
}

export function parseMarkdown(source: string, mentions: Record<string, string> = {}): Node[] {
  return new TreeBuilder(mentions).build(parser.parse(removeComments(source), {}));
}

function isBlock(node: Node): boolean {
  return node.type === 'fence' || node.type === 'rule' || (node.type === 'element' && !INLINE_TAGS.has(node.tag));
}

function plainText(node: Node): string {
  switch (node.type) {
    case 'text':
    case 'code':
      return node.value;
    case 'image':
      return node.alt || 'image';
    case 'mention':
      return `@${node.name}`;
    case 'break':
      return ' ';
    case 'link':
    case 'element': {
      const text = node.children.map(plainText).join('');
      return isBlock(node) ? ` ${text} ` : text;
    }
    default:
      return '';
  }
}

function firstCode(nodes: Node[]): string {
  for (const node of nodes) {
    const code =
      node.type === 'fence'
        ? node.lang === 'suggestion'
          ? 'Suggested change'
          : (node.value.split('\n').find((line) => line.trim()) ?? '').trim()
        : 'children' in node
          ? firstCode(node.children)
          : '';
    if (code) return code;
  }
  return '';
}

export function excerpt(source: string, mentions: Record<string, string> = {}): string {
  const nodes = parseMarkdown(source, mentions);
  let line = '';
  for (const node of nodes) {
    const text = plainText(node);
    if (!isBlock(node)) {
      line += text;
      continue;
    }
    const found = (line.trim() || text).replace(/\s+/g, ' ').trim();
    if (found) return found;
    line = '';
  }
  return line.replace(/\s+/g, ' ').trim() || firstCode(nodes);
}
