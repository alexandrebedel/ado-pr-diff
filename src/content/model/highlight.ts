import type { HLJSApi, Language } from 'highlight.js';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import ini from 'highlight.js/lib/languages/ini';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import less from 'highlight.js/lib/languages/less';
import markdown from 'highlight.js/lib/languages/markdown';
import powershell from 'highlight.js/lib/languages/powershell';
import scss from 'highlight.js/lib/languages/scss';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

const CONTEXTUAL_WORDS = new Set(['add', 'alias', 'args', 'ascending', 'by', 'descending', 'equals', 'file', 'from', 'get', 'global', 'group', 'init', 'into', 'join', 'let', 'on', 'orderby', 'remove', 'select', 'set', 'value']);

function contextualCsharp(api: HLJSApi): Language {
  const language = csharp(api);
  const keywords = language.keywords as { keyword: string[] };
  keywords.keyword = keywords.keyword.filter((word) => !CONTEXTUAL_WORDS.has(word.split('|')[0]));
  for (const mode of language.contains ?? []) {
    if (typeof mode === 'object' && mode.className === 'function' && typeof mode.begin === 'string') {
      mode.begin = mode.begin.replace(')+[a-zA-Z]', '){1,8}[a-zA-Z]').replace('(<[^=]+>', '(<[^=]{1,300}>');
    }
  }
  return language;
}

const LANGUAGES = { bash, csharp: contextualCsharp, css, dockerfile, ini, javascript, json, less, markdown, powershell, scss, sql, typescript, xml, yaml };
let registered = false;

function ensureLanguages() {
  if (registered) return;
  registered = true;
  for (const [name, definition] of Object.entries(LANGUAGES)) hljs.registerLanguage(name, definition);
}

export interface Token {
  t: string;
  c: string | null;
}

export type TokenLine = Token[];

const BY_EXTENSION: Record<string, string> = {
  cs: 'csharp',
  csx: 'csharp',
  cake: 'csharp',
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  json: 'json',
  jsonc: 'json',
  html: 'xml',
  htm: 'xml',
  xml: 'xml',
  csproj: 'xml',
  props: 'xml',
  targets: 'xml',
  config: 'xml',
  resx: 'xml',
  svg: 'xml',
  xaml: 'xml',
  nuspec: 'xml',
  ruleset: 'xml',
  css: 'css',
  scss: 'scss',
  less: 'less',
  sql: 'sql',
  yml: 'yaml',
  yaml: 'yaml',
  md: 'markdown',
  ps1: 'powershell',
  psm1: 'powershell',
  psd1: 'powershell',
  sh: 'bash',
  bash: 'bash',
  ini: 'ini',
  editorconfig: 'ini',
  toml: 'ini',
};

const MAX_LINES = 30000;
const MAX_CHARS = 1500000;
const MAX_LINE_LENGTH = 3000;
const ENTITIES: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&#x27;': "'", '&#39;': "'" };
const OPEN = '<span class="';
const CLOSE = '</span>';

function own(table: Record<string, string>, key: string): string | null {
  return Object.hasOwn(table, key) ? table[key] : null;
}

export function languageFor(path: string): string | null {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  if (name === 'dockerfile') return 'dockerfile';
  const dot = name.lastIndexOf('.');
  if (dot === -1) return null;
  return own(BY_EXTENSION, name.slice(dot + 1));
}

const FENCE_ALIASES: Record<string, string> = {
  cs: 'csharp',
  'c#': 'csharp',
  csharp: 'csharp',
  ts: 'typescript',
  typescript: 'typescript',
  js: 'javascript',
  javascript: 'javascript',
  json: 'json',
  html: 'xml',
  xml: 'xml',
  css: 'css',
  scss: 'scss',
  less: 'less',
  sql: 'sql',
  yml: 'yaml',
  yaml: 'yaml',
  md: 'markdown',
  markdown: 'markdown',
  sh: 'bash',
  bash: 'bash',
  shell: 'bash',
  ps1: 'powershell',
  powershell: 'powershell',
  pwsh: 'powershell',
  ini: 'ini',
  dockerfile: 'dockerfile',
};

export function languageForFence(fence: string): string | null {
  return own(FENCE_ALIASES, fence.toLowerCase());
}

export function plainLines(lines: string[]): TokenLine[] {
  return lines.map((line) => (line ? [{ t: line, c: null }] : []));
}

function decode(value: string): string {
  return value.indexOf('&') === -1 ? value : value.replace(/&(?:lt|gt|amp|quot|#x27|#39);/g, (entity) => ENTITIES[entity]);
}

export function htmlToLines(html: string): TokenLine[] {
  const lines: TokenLine[] = [[]];
  const stack: string[] = [];
  let i = 0;
  while (i < html.length) {
    if (html.startsWith(OPEN, i)) {
      const end = html.indexOf('">', i);
      stack.push(html.slice(i + OPEN.length, end));
      i = end + 2;
      continue;
    }
    if (html.startsWith(CLOSE, i)) {
      stack.pop();
      i += CLOSE.length;
      continue;
    }
    let j = html.indexOf('<', i + (html[i] === '<' ? 1 : 0));
    if (j === -1) j = html.length;
    const text = decode(html.slice(i, j));
    const className = stack.length ? stack.join(' ') : null;
    const parts = text.split('\n');
    for (let k = 0; k < parts.length; k++) {
      if (k > 0) lines.push([]);
      if (parts[k]) lines[lines.length - 1].push({ t: parts[k], c: className });
    }
    i = j;
  }
  return lines;
}

const CONTAINERS = new Set(['hljs-function', 'hljs-params', 'hljs-class']);
const CONSTRUCTOR_PREFIX = /^(?:\s|\[[^\]]*\]|(?:public|private|protected|internal|static|extern|unsafe)\b)*$/;
const MEMBER_CALL = /\.\s*([A-Za-z_]\w*)(?=\s*(?:<[^<>()]*(?:<[^<>()]*>[^<>()]*)*>)?\s*\()/g;
const OPERATORS = '=!<>&|?:+-*/%^~';
const PREDEFINED_TYPE = /(?<![@.\w])(?:bool|byte|char|decimal|double|dynamic|float|int|long|nint|nuint|object|sbyte|short|string|uint|ulong|ushort)\b/g;
const QUERY_WORDS = new Set(['ascending', 'by', 'descending', 'equals', 'from', 'group', 'into', 'join', 'let', 'on', 'orderby', 'select']);
const QUERY_START = /^from\s+(?:[A-Za-z_][\w.]*(?:<[^<>]*>)?(?:\[\])?\??\s+)?@?[A-Za-z_]\w*\s+in\b/;
const WORD_OR_BRACKET = /[A-Za-z_]\w*|[()[\]{};]/g;
const CONTEXTUAL_KEYWORD = new RegExp(
  [
    String.raw`(?<=(?:^|[{;}\]]|\b(?:private|protected|internal|public|readonly))\s*)(?:get|set|init|add|remove)(?=\s*(?:;|\{|=>|$))`,
    String.raw`(?<![\w.@])file(?=\s+(?:(?:static|sealed|abstract|partial|readonly|ref|unsafe|public|internal)\s+)*(?:class|struct|interface|enum|record|delegate)\b)`,
    String.raw`(?<![\w.@])global(?=\s*::|\s+using\b)`,
    String.raw`(?<=\bextern\s+)alias\b`,
  ].join('|'),
  'g',
);

interface QueryState {
  active: boolean;
  base: number;
  depth: number;
}

function fillPlain(classes: Array<string | null>, start: number, end: number, c: string) {
  if (classes.slice(start, end).every((value) => value === null)) classes.fill(c, start, end);
}

function markQueries(text: string, classes: Array<string | null>, state: QueryState) {
  for (const match of text.matchAll(WORD_OR_BRACKET)) {
    const index = match.index;
    const word = match[0];
    if (classes[index] !== null) continue;
    if (word === '(' || word === '[' || word === '{') state.depth++;
    else if (word === ')' || word === ']' || word === '}') {
      state.depth--;
      if (state.depth < state.base) state.active = false;
    } else if (word === ';') {
      if (state.depth <= state.base) state.active = false;
    } else if (!/[.@]/.test(text[index - 1] ?? '')) {
      if (word === 'from' && QUERY_START.test(text.slice(index))) {
        if (!state.active) {
          state.active = true;
          state.base = state.depth;
        }
        fillPlain(classes, index, index + word.length, 'hljs-keyword');
      } else if (state.active && QUERY_WORDS.has(word)) fillPlain(classes, index, index + word.length, 'hljs-keyword');
    }
  }
}

function retagCsharp(c: string | null, text: string, position: number): string | null {
  if (!c) return null;
  const parts = c.split(' ');
  const last = parts[parts.length - 1];
  if (last === 'hljs-built_in') return 'hljs-keyword';
  if (last === 'hljs-title') {
    const before = text.slice(0, position);
    if (!parts.includes('hljs-function') || /[<,]\s*$/.test(before)) return null;
    return CONSTRUCTOR_PREFIX.test(before) ? 'hljs-ctor' : 'hljs-title function_';
  }
  return parts.every((part) => CONTAINERS.has(part)) ? null : c;
}

function refineCsharp(line: TokenLine, state: QueryState): TokenLine {
  if (line.length === 0) return line;
  const text = line.map((token) => token.t).join('');
  const classes: Array<string | null> = [];
  let position = 0;
  for (const token of line) {
    const c = retagCsharp(token.c, text, position);
    for (let k = 0; k < token.t.length; k++) classes.push(c);
    position += token.t.length;
  }
  markQueries(text, classes, state);
  for (const match of text.matchAll(CONTEXTUAL_KEYWORD)) fillPlain(classes, match.index, match.index + match[0].length, 'hljs-keyword');
  for (const match of text.matchAll(MEMBER_CALL)) {
    const end = match.index + match[0].length;
    fillPlain(classes, end - match[1].length, end, 'hljs-title function_');
  }
  for (const match of text.matchAll(PREDEFINED_TYPE)) fillPlain(classes, match.index, match.index + match[0].length, 'hljs-keyword');
  for (let k = 0; k < text.length; k++) if (classes[k] === null && OPERATORS.includes(text[k])) classes[k] = 'hljs-operator';
  const out: TokenLine = [];
  for (let k = 0; k < text.length; ) {
    let j = k + 1;
    while (j < text.length && classes[j] === classes[k]) j++;
    out.push({ t: text.slice(k, j), c: classes[k] });
    k = j;
  }
  return out;
}

function highlightSegment(lines: string[], language: string, state: QueryState): TokenLine[] {
  let result = htmlToLines(hljs.highlight(lines.join('\n'), { language, ignoreIllegals: true }).value);
  while (result.length < lines.length) result.push([]);
  if (result.length > lines.length) result = result.slice(0, lines.length);
  return language === 'csharp' ? result.map((line) => refineCsharp(line, state)) : result;
}

export function highlightLines(lines: string[], language: string | null): TokenLine[] {
  if (typeof language !== 'string' || !language || lines.length > MAX_LINES) return plainLines(lines);
  let size = 0;
  for (const line of lines) if (line.length <= MAX_LINE_LENGTH) size += line.length + 1;
  if (size > MAX_CHARS) return plainLines(lines);
  try {
    ensureLanguages();
    if (!hljs.getLanguage(language)) return plainLines(lines);
    const state: QueryState = { active: false, base: 0, depth: 0 };
    const out: TokenLine[] = [];
    let start = 0;
    const flush = (end: number) => {
      if (end > start) for (const line of highlightSegment(lines.slice(start, end), language, state)) out.push(line);
    };
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].length <= MAX_LINE_LENGTH) continue;
      flush(i);
      out.push(plainLines([lines[i]])[0]);
      start = i + 1;
    }
    flush(lines.length);
    return out;
  } catch {
    return plainLines(lines);
  }
}
