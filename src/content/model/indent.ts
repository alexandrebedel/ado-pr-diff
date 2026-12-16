import type { Range } from './diff';
import type { TokenLine } from './highlight';

const INDENT = /^[ \t]*/;
const BLANK = /^[ \t]*$/;

export function commonIndent(texts: string[]): number {
  const indents = texts.filter((text) => !BLANK.test(text)).map((text) => INDENT.exec(text)?.[0] ?? '');
  if (indents.length === 0) return 0;
  let shared = indents[0];
  for (const indent of indents) while (!indent.startsWith(shared)) shared = shared.slice(0, -1);
  return shared.length;
}

export function cutTokens(tokens: TokenLine, size: number): TokenLine {
  let left = size;
  return tokens.flatMap((token) => {
    const skip = Math.min(left, token.t.length);
    left -= skip;
    return skip === token.t.length ? [] : [{ ...token, t: token.t.slice(skip) }];
  });
}

export function shiftRanges(ranges: Range[], size: number): Range[] {
  return ranges.map(([from, to]): Range => [Math.max(0, from - size), to - size]).filter(([from, to]) => to > from);
}
