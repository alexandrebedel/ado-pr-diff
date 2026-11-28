import { computeDiff, lineStats, splitLines, type DiffModel } from '../model/diff';
import { highlightLines, type TokenLine } from '../model/highlight';
import { Lru } from '../model/lru';
import type { BlobContent, DiffStat, FileChange } from '../model/types';
import { offload, WorkerTimeout } from '../offload';
import { schedule, VISIBLE, type Priority } from '../scheduler';
import type { WorkRequest } from '../../worker/handle';
import { hasHiddenChars } from './tokens';

export const LARGE_DIFF = 1500;
const MAX_LINES = 100_000;
const MAX_CACHED_LINES = 400_000;

export type Invisible = 'endings' | 'encoding' | null;

export type Prepared =
  | { kind: 'binary' }
  | { kind: 'large' }
  | { kind: 'deferred'; model: DiffModel }
  | { kind: 'text'; model: DiffModel; newTokens: TokenLine[] | null; oldTokens: TokenLine[] | null; hidden: boolean; invisible: Invisible };

export interface Task {
  priority: Priority;
  rank: number;
  cancelled(): boolean;
}

function compute<T>(request: WorkRequest, local: () => T, task: Task, timedOut?: () => T): Promise<T> {
  const fallback = () => schedule(local, task.priority, task.rank, task.cancelled);
  const remote = offload<T>(request, task.priority, task.rank, task.cancelled);
  if (!remote) return fallback();
  return remote.catch((error: unknown) => {
    if (!(error instanceof WorkerTimeout)) return fallback();
    if (timedOut) return timedOut();
    throw error;
  });
}

function fits(lines: string[], maxLine: number, maxTotal: number): boolean {
  let total = 0;
  for (const line of lines) {
    total += line.length + 1;
    if (line.length > maxLine || total > maxTotal) return false;
  }
  return true;
}

function countLines(text: string): number {
  let count = 1;
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) count++;
  return count;
}

const tokens = new Lru<TokenLine[]>(300, MAX_CACHED_LINES, (value) => value.length);
const models = new Lru<DiffModel>(300, MAX_CACHED_LINES, (model) => model.lines.length);
const kinds = new Lru<Prepared>(300);
const hidden = new WeakMap<DiffModel, boolean>();
const invisible = new WeakMap<DiffModel, Invisible>();

const tokenKey = (id: string, language: string | null) => `${language ?? ''}|${id}`;
const fileKey = (file: FileChange) => `${file.originalObjectId ?? ''}|${file.objectId ?? ''}`;
const modelKey = (file: FileChange, ignoreWhitespace: boolean) => `${fileKey(file)}|${ignoreWhitespace ? 1 : 0}`;
const isLarge = (model: DiffModel) => model.added + model.deleted > LARGE_DIFF;
const tooLong = (text: string) => text.length > MAX_LINES && countLines(text) > MAX_LINES;

function textOf(content: BlobContent | null): string {
  return content?.kind === 'text' ? content.text : '';
}

function textResult(model: DiffModel, newTokens: TokenLine[] | null, oldTokens: TokenLine[] | null): Prepared {
  return { kind: 'text', model, newTokens, oldTokens, hidden: hidden.get(model) ?? false, invisible: invisible.get(model) ?? null };
}

function assemble(file: FileChange, model: DiffModel, language: string | null): Prepared | null {
  const needsNew = !!file.objectId && language !== null;
  const newTokens = needsNew && file.objectId ? tokens.get(tokenKey(file.objectId, language)) ?? null : null;
  if (needsNew && !newTokens) return null;
  const needsOld = language !== null && model.deleted > 0 && !!file.originalObjectId;
  const oldTokens = needsOld && file.originalObjectId ? tokens.get(tokenKey(file.originalObjectId, language)) ?? null : null;
  if (needsOld && !oldTokens) return null;
  return textResult(model, newTokens, oldTokens);
}

function invisibleChange(file: FileChange, oldText: string, newText: string, model: DiffModel): Invisible {
  if (model.lines.some((line) => line.kind !== 'ctx')) return null;
  if (oldText !== newText) return 'endings';
  return file.objectId && file.originalObjectId && file.objectId !== file.originalObjectId ? 'encoding' : null;
}

export function cachedPrepared(file: FileChange, language: string | null, ignoreWhitespace: boolean, force: boolean): Prepared | null {
  const kind = kinds.get(fileKey(file));
  if (kind) return kind;
  const model = models.get(modelKey(file, ignoreWhitespace));
  if (!model) return null;
  if (!force && isLarge(model)) return { kind: 'deferred', model };
  return assemble(file, model, language);
}

async function tokensFor(id: string, lines: string[], language: string, task: Task): Promise<TokenLine[]> {
  const key = tokenKey(id, language);
  const cached = tokens.get(key);
  if (cached) return cached;
  const plain = () => highlightLines(lines, null);
  const value = await compute<TokenLine[]>(
    { type: 'highlight', lines, language },
    () => (fits(lines, 1000, 300_000) ? highlightLines(lines, language) : plain()),
    task,
    plain,
  );
  tokens.set(key, value);
  return value;
}

export function highlightOffThread(lines: string[], language: string): Promise<TokenLine[]> {
  const plain = () => highlightLines(lines, null);
  return compute<TokenLine[]>(
    { type: 'highlight', lines, language },
    () => (fits(lines, 300, 20_000) ? highlightLines(lines, language) : plain()),
    { priority: () => VISIBLE, rank: 0, cancelled: () => false },
    plain,
  ).catch(plain);
}

const unreadable = (before: BlobContent | null, after: BlobContent | null) =>
  before?.kind === 'binary' || after?.kind === 'binary' || before?.kind === 'large' || after?.kind === 'large' || tooLong(textOf(before)) || tooLong(textOf(after));

export async function modelFor(file: FileChange, before: BlobContent | null, after: BlobContent | null, ignoreWhitespace: boolean, task: Task): Promise<DiffModel | null> {
  if (unreadable(before, after)) return null;
  const key = modelKey(file, ignoreWhitespace);
  const cached = models.get(key);
  if (cached) return cached;
  const oldText = textOf(before);
  const newText = textOf(after);
  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);
  const computed = await compute<DiffModel>({ type: 'diff', oldLines, newLines, ignoreWhitespace }, () => computeDiff(oldLines, newLines, ignoreWhitespace), task);
  hidden.set(computed, hasHiddenChars(oldText) || hasHiddenChars(newText));
  invisible.set(computed, invisibleChange(file, oldText, newText, computed));
  models.set(key, computed);
  return computed;
}

export async function prepare(
  file: FileChange,
  before: BlobContent | null,
  after: BlobContent | null,
  language: string | null,
  ignoreWhitespace: boolean,
  force: boolean,
  task: Task,
): Promise<Prepared> {
  const model = await modelFor(file, before, after, ignoreWhitespace, task);
  if (!model) {
    const kind: Prepared = before?.kind === 'binary' || after?.kind === 'binary' ? { kind: 'binary' } : { kind: 'large' };
    kinds.set(fileKey(file), kind);
    return kind;
  }
  if (!force && isLarge(model)) return { kind: 'deferred', model };
  const oldLines = splitLines(textOf(before));
  const newLines = splitLines(textOf(after));
  const newTokens = language && file.objectId ? await tokensFor(file.objectId, newLines, language, task) : null;
  const oldTokens = language && model.deleted > 0 && file.originalObjectId ? await tokensFor(file.originalObjectId, oldLines, language, task) : null;
  return textResult(model, newTokens, oldTokens);
}

export function statsFor(before: BlobContent | null, after: BlobContent | null, task: Task): Promise<DiffStat | null> {
  if (before?.kind === 'binary' || after?.kind === 'binary' || before?.kind === 'large' || after?.kind === 'large') return Promise.resolve(null);
  const oldText = textOf(before);
  const newText = textOf(after);
  if (tooLong(oldText) || tooLong(newText)) return Promise.resolve(null);
  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);
  return compute<DiffStat>({ type: 'stats', oldLines, newLines }, () => lineStats(oldLines, newLines), task);
}
