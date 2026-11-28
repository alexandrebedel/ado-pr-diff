import type { ComponentChildren } from 'preact';
import type { Range } from '../model/diff';
import type { TokenLine } from '../model/highlight';

export interface Layer {
  ranges: Range[];
  className: string;
}

const HIDDEN_CHARS = /[\r\u0085\u00AD\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u2028-\u202E\u2060-\u2064\u2066-\u206F\u3164\uFEFF\uFFA0\uFFF9-\uFFFB\u{E0000}-\u{E007F}]/gu;
const HAS_HIDDEN_CHARS = /[\r\u0085\u00AD\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u2028-\u202E\u2060-\u2064\u2066-\u206F\u3164\uFEFF\uFFA0\uFFF9-\uFFFB\u{E0000}-\u{E007F}]/u;

const LINE_BREAKS = new Set([0x0d, 0x85, 0x2028, 0x2029]);

export function hasHiddenChars(text: string): boolean {
  return HAS_HIDDEN_CHARS.test(text);
}

export function markHidden(text: string): ComponentChildren {
  return piece(text, null, 0);
}

function codePoint(char: string): string {
  return `U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`;
}

function piece(text: string, className: string | null, key: number): ComponentChildren {
  if (!HAS_HIDDEN_CHARS.test(text)) return className ? <span key={key} class={className}>{text}</span> : text;
  const parts: ComponentChildren[] = [];
  let last = 0;
  for (const match of text.matchAll(HIDDEN_CHARS)) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    const code = codePoint(match[0]);
    parts.push(
      <span key={match.index} class="hidden-char" data-code={code} title={code}>
        {LINE_BREAKS.has(match[0].codePointAt(0) ?? 0) ? '' : match[0]}
      </span>,
    );
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return (
    <span key={key} class={className ?? undefined}>
      {parts}
    </span>
  );
}

export function renderTokens(tokens: TokenLine, layers: Layer[] = []): ComponentChildren[] {
  const active = layers.filter((layer) => layer.ranges.length > 0);
  if (active.length === 0) return tokens.map((token, i) => piece(token.t, token.c, i));
  const cuts = [...new Set(active.flatMap((layer) => layer.ranges.flat()))].sort((a, b) => a - b);
  const out: ComponentChildren[] = [];
  let position = 0;
  for (const token of tokens) {
    const end = position + token.t.length;
    let start = position;
    for (const cut of [...cuts.filter((c) => c > position && c < end), end]) {
      const text = token.t.slice(start - position, cut - position);
      const classes = [token.c, ...active.filter((layer) => layer.ranges.some(([s, e]) => s <= start && start < e)).map((layer) => layer.className)]
        .filter(Boolean)
        .join(' ');
      out.push(piece(text, classes || null, out.length));
      start = cut;
    }
    position = end;
  }
  return out;
}
