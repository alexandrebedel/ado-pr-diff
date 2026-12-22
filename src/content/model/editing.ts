export interface TextState {
  value: string;
  start: number;
  end: number;
}

export type Format = 'heading' | 'bold' | 'italic' | 'quote' | 'code' | 'link' | 'bullets' | 'numbers' | 'tasks';

const LIST_ITEM = /^(\s*)(- \[[ xX]\] |[-*+] |(\d+)\. |> )(.*)$/;

function wrapInline(state: TextState, before: string, after: string): TextState {
  const { value, start, end } = state;
  const selected = value.slice(start, end);
  if (value.slice(start - before.length, start) === before && value.slice(end, end + after.length) === after) {
    return {
      value: value.slice(0, start - before.length) + selected + value.slice(end + after.length),
      start: start - before.length,
      end: end - before.length,
    };
  }
  return {
    value: value.slice(0, start) + before + selected + after + value.slice(end),
    start: start + before.length,
    end: end + before.length,
  };
}

function lineRange(value: string, start: number, end: number): [number, number] {
  const from = value.lastIndexOf('\n', start - 1) + 1;
  const last = end > start && value[end - 1] === '\n' ? end - 1 : end;
  const next = value.indexOf('\n', last);
  return [from, next === -1 ? value.length : next];
}

function prefixLines(state: TextState, prefixFor: (index: number) => string, matcher: RegExp): TextState {
  const [from, to] = lineRange(state.value, state.start, state.end);
  const lines = state.value.slice(from, to).split('\n');
  const remove = lines.every((line) => matcher.test(line));
  const next = lines.map((line, index) => (remove ? line.replace(matcher, '') : prefixFor(index) + line)).join('\n');
  const value = state.value.slice(0, from) + next + state.value.slice(to);
  if (state.start === state.end) return { value, start: from + next.length, end: from + next.length };
  return { value, start: from, end: from + next.length };
}

function link(state: TextState): TextState {
  const { value, start, end } = state;
  const selected = value.slice(start, end);
  if (/^https?:\/\/\S+$/.test(selected)) {
    const text = `[](${selected})`;
    return { value: value.slice(0, start) + text + value.slice(end), start: start + 1, end: start + 1 };
  }
  const text = `[${selected}](url)`;
  const urlStart = start + selected.length + 3;
  return { value: value.slice(0, start) + text + value.slice(end), start: urlStart, end: urlStart + 3 };
}

export function applyFormat(state: TextState, format: Format): TextState {
  switch (format) {
    case 'heading':
      return prefixLines(state, () => '### ', /^#{1,6} /);
    case 'bold':
      return wrapInline(state, '**', '**');
    case 'italic':
      return wrapInline(state, '_', '_');
    case 'quote':
      return prefixLines(state, () => '> ', /^> ?/);
    case 'code':
      return state.value.slice(state.start, state.end).includes('\n') ? wrapInline(state, '```\n', '\n```') : wrapInline(state, '`', '`');
    case 'link':
      return link(state);
    case 'bullets':
      return prefixLines(state, () => '- ', /^[-*+] (?!\[[ xX]\] )/);
    case 'numbers':
      return prefixLines(state, (index) => `${index + 1}. `, /^\d+\. /);
    case 'tasks':
      return prefixLines(state, () => '- [ ] ', /^- \[[ xX]\] /);
  }
}

export function insertText(state: TextState, text: string): TextState {
  const value = state.value.slice(0, state.start) + text + state.value.slice(state.end);
  const cursor = state.start + text.length;
  return { value, start: cursor, end: cursor };
}

export function replaceFirst(state: TextState, target: string, replacement: string): TextState {
  const at = state.value.indexOf(target);
  if (at < 0) return state;
  const after = at + target.length;
  const move = (position: number) => (position <= at ? position : position >= after ? position + replacement.length - target.length : at + replacement.length);
  return { value: state.value.slice(0, at) + replacement + state.value.slice(after), start: move(state.start), end: move(state.end) };
}

export function insertBlock(state: TextState, block: string): TextState {
  const lineEnd = state.value.indexOf('\n', state.end);
  const at = lineEnd === -1 ? state.value.length : lineEnd;
  const before = at > 0 ? '\n' : '';
  return insertText({ value: state.value, start: at, end: at }, `${before}${block}`);
}

export function suggestionBlock(lineText: string): string {
  return `\`\`\`suggestion\n${lineText}\n\`\`\``;
}

export function continueList(state: TextState): TextState | null {
  if (state.start !== state.end) return null;
  const from = state.value.lastIndexOf('\n', state.start - 1) + 1;
  const next = state.value.indexOf('\n', state.start);
  if ((next === -1 ? state.value.length : next) !== state.start) return null;
  const line = state.value.slice(from, state.start);
  const match = LIST_ITEM.exec(line);
  if (!match) return null;
  const [, indent, marker, number, content] = match;
  if (!content.trim()) {
    const value = state.value.slice(0, from) + state.value.slice(state.start);
    return { value, start: from, end: from };
  }
  const nextMarker = number ? `${Number(number) + 1}. ` : marker.startsWith('- [') ? '- [ ] ' : marker;
  return insertText(state, `\n${indent}${nextMarker}`);
}
