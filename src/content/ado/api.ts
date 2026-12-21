import { cleanMessage, dedupeIssues } from '../model/build';
import { splitLines } from '../model/diff';
import type {
  BlobContent,
  BuildIssue,
  BuildReport,
  ChangeKind,
  Comment,
  CommentRange,
  Comparison,
  FileChange,
  Iteration,
  Person,
  PrRoute,
  PullRequest,
  Thread,
  ThreadStatus,
  Vote,
} from '../model/types';
import { diskCache } from '../cache';
import { imageSize } from '../model/images';
import { creatableTypes, type RawWorkItemType, type RawWorkItemTypeCategory, type WorkItemType } from '../model/workItems';
import { limiter } from '../util';
import { isAzureOrigin, orgBase } from './hosts';
import { routeKey } from './route';
import { unzip } from './zip';

export class AdoError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

interface RawIdentity {
  id?: string;
  displayName?: string;
  imageUrl?: string;
  _links?: { avatar?: { href?: string } };
  descriptor?: string;
}

interface RawBuild {
  id: number;
  status?: string;
  result?: string;
  sourceVersion?: string;
  definition?: { id?: number; name?: string };
}

interface RawIssue {
  type?: string;
  message?: string;
  data?: Record<string, unknown>;
}

interface RawPerson {
  localId?: string;
  displayName?: string;
  mail?: string;
}

interface RawComment {
  id: number;
  parentCommentId?: number;
  author?: RawIdentity;
  content?: string;
  publishedDate?: string;
  commentType?: string | number;
  isDeleted?: boolean;
  usersLiked?: RawIdentity[];
}

interface RawPosition {
  line: number;
  offset: number;
}

export interface RawThread {
  id: number;
  status?: string | number;
  isDeleted?: boolean;
  comments?: RawComment[];
  identities?: Record<string, RawIdentity>;
  threadContext?: {
    filePath?: string;
    rightFileStart?: RawPosition;
    rightFileEnd?: RawPosition;
    leftFileStart?: RawPosition;
    leftFileEnd?: RawPosition;
  } | null;
  pullRequestThreadContext?: {
    iterationContext?: RawIterations | null;
    trackingCriteria?: RawIterations | null;
  } | null;
}

interface RawIterations {
  firstComparingIteration?: number;
  secondComparingIteration?: number;
}

function iterationsOf(raw: RawThread): Thread['context'] {
  const context = raw.pullRequestThreadContext;
  const found = context?.trackingCriteria ?? context?.iterationContext;
  const first = found?.firstComparingIteration;
  const second = found?.secondComparingIteration;
  return Number.isInteger(first) && Number.isInteger(second) ? { first: first ?? 0, second: second ?? 0 } : undefined;
}

export interface RawChange {
  changeTrackingId?: number;
  changeType?: string;
  originalPath?: string;
  sourceServerItem?: string;
  item?: { path?: string | null; objectId?: string; originalObjectId?: string; isFolder?: boolean; gitObjectType?: string };
}

interface RawIteration {
  id: number;
  description?: string;
  createdDate?: string;
  sourceRefCommit?: { commitId: string };
  commonRefCommit?: { commitId: string };
}

interface RawPullRequest {
  pullRequestId: number;
  title: string;
  status?: string | number;
  sourceRefName: string;
  targetRefName: string;
  forkSource?: unknown;
  repository: { id: string; project: { id: string } };
  reviewers?: Array<{ id?: string; vote?: number }>;
}

interface RawPush {
  refUpdates?: Array<{ newObjectId?: string }>;
  commits?: Array<{ commitId?: string }>;
}

export interface FileCommit {
  branch: string;
  tip: string;
  path: string;
  text: string;
  message: string;
}

export interface NewThread {
  path: string;
  range: CommentRange;
  content: string;
  changeTrackingId: number;
  comparison: Comparison;
}

const MAX_BLOB_BYTES = 3 * 1024 * 1024;
const MAX_ZIP_BYTES = 50 * 1024 * 1024;
const FIRST_BATCH_FILES = 10;
const BATCH_IDS = 120;
export const MAX_PREFETCH_FILES = 2000;
const BINARY_PATH =
  /\.(?:a?png|jpe?g|gif|webp|avif|ico|bmp|tiff?|pdf|zip|7z|gz|tgz|tar|rar|dll|exe|pdb|so|dylib|bin|nupkg|snk|pfx|p12|jks|keystore|woff2?|ttf|otf|eot|mp[34]|wav|ogg|webm|mov|avi|xlsx?|docx?|pptx?|dacpac|bacpac|db|sqlite|jar|class|apk|aab|ipa)$/i;
const VISIT_PROVIDER = 'ms.vss-code-web.pr-detail-visit-data-provider';
const CONTRIBUTION_ACCEPT =
  'application/json;api-version=5.0-preview.1;excludeUrls=true;enumsAsNumbers=true;msDateFormat=true;noArrayWrap=true';
const STATUSES: ThreadStatus[] = ['unknown', 'active', 'fixed', 'wontFix', 'closed', 'byDesign', 'pending'];

const blobQueue = limiter(16);
const BINARY_PROBE = 8000;
const BASE64_CHUNK = 0x8000;
const MAX_BATCHES = 3;
const MAX_BUILDS = 5;
const MAX_IDENTITIES = 300;
const IDENTITY_BATCH = 25;
const BLOB_BUDGET = 192 * 1024 * 1024;
const MARKER_SIZE = 64;
const OBJECT_ID = /^[0-9a-f]{40}$/i;
const NULL_OBJECT_ID = '0'.repeat(40);
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

interface Batch {
  ids: string[];
  started: boolean;
  requested: boolean;
  waiting: Map<string, Deferred<BlobContent>>;
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

class Budget {
  private readonly entries = new Map<string, { size: number; evict(): void }>();
  private total = 0;

  constructor(private readonly max: number) {}

  hold(key: string, size: number, evict: () => void) {
    this.release(key);
    this.entries.set(key, { size, evict });
    this.total += size;
    for (const [oldest, entry] of this.entries) {
      if (this.total <= this.max) break;
      if (oldest === key) continue;
      this.entries.delete(oldest);
      this.total -= entry.size;
      entry.evict();
    }
  }

  touch(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key);
    this.entries.set(key, entry);
  }

  release(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key);
    this.total -= entry.size;
  }
}

const budget = new Budget(BLOB_BUDGET);

function isTransient(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  return error instanceof AdoError && (error.status === 401 || error.status === 403 || error.status === 429 || error.status >= 500);
}

const objectIdOf = (value: unknown): string | null => (typeof value === 'string' && OBJECT_ID.test(value) ? value : null);

function toContent(bytes: Uint8Array | null, size: number): BlobContent {
  if (!bytes) return { kind: 'large', size };
  if (bytes.subarray(0, BINARY_PROBE).includes(0)) return { kind: 'binary' };
  return { kind: 'text', text: new TextDecoder('utf-8').decode(bytes) };
}

function strictText(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + BASE64_CHUNK));
  return btoa(binary);
}

async function readCapped(res: Response, max: number): Promise<Uint8Array | null> {
  const reader = res.body?.getReader();
  if (!reader) {
    const view = new Uint8Array(await res.arrayBuffer());
    if (view.length > max) return null;
    const copy = new Uint8Array(view.length);
    copy.set(view);
    return copy;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      void reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

async function call(url: string, init: RequestInit = {}, accept = 'application/json'): Promise<Response> {
  const headers: Record<string, string> = { Accept: accept, 'X-TFS-FedAuthRedirect': 'Suppress' };
  if (init.body) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, { ...init, credentials: 'same-origin', headers });
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const body = (await res.json()) as { message?: string };
      if (typeof body.message === 'string') message = body.message;
    } catch {
      message = `${res.status} ${res.statusText}`;
    }
    throw new AdoError(message, res.status);
  }
  return res;
}

async function json<T>(url: string, init?: RequestInit, accept?: string): Promise<T> {
  const res = await call(url, init, accept);
  return (await res.json()) as T;
}

function stripRef(ref: string): string {
  return ref.replace(/^refs\/heads\//, '');
}

function toStatus(value: unknown): ThreadStatus {
  if (typeof value === 'number') return STATUSES[value] ?? 'unknown';
  if (typeof value === 'string' && (STATUSES as string[]).includes(value)) return value as ThreadStatus;
  return 'unknown';
}

export function toKind(changeType = ''): ChangeKind {
  const type = changeType.toLowerCase();
  if (type.includes('delete')) return 'delete';
  if (type.includes('add')) return 'add';
  if (type.includes('rename')) return 'rename';
  return 'edit';
}

export function mapChange(entry: RawChange): FileChange | null {
  const item = entry.item ?? {};
  const kind = toKind(entry.changeType);
  const path = item.path || (kind === 'delete' ? entry.originalPath || entry.sourceServerItem : null);
  if (item.isFolder || item.gitObjectType === 'tree' || !path) return null;
  return {
    path,
    originalPath: kind === 'rename' ? entry.originalPath ?? entry.sourceServerItem ?? null : null,
    kind,
    objectId: kind === 'delete' ? null : objectIdOf(item.objectId),
    originalObjectId: kind === 'add' ? null : objectIdOf(item.originalObjectId),
    changeTrackingId: Number.isInteger(entry.changeTrackingId) ? entry.changeTrackingId ?? 0 : 0,
  };
}

function avatarOf(identity?: RawIdentity): string | null {
  const url = identity?._links?.avatar?.href ?? identity?.imageUrl;
  if (typeof url !== 'string') return null;
  try {
    return isAzureOrigin(new URL(url).origin) ? url : null;
  } catch {
    return null;
  }
}

const SERVICE_ACCOUNT = /^(?:svc|aadsp)\./;

function mapComment(raw: RawComment): Comment {
  return {
    id: raw.id,
    parentId: raw.parentCommentId ?? 0,
    author: raw.author?.displayName ?? 'Unknown',
    authorId: (raw.author?.id ?? '').toLowerCase(),
    avatarUrl: avatarOf(raw.author),
    content: raw.content ?? '',
    date: raw.publishedDate ?? '',
    likes: (raw.usersLiked ?? []).flatMap((user) => (user.id ? [user.id.toLowerCase()] : [])),
    likedBy: (raw.usersLiked ?? []).flatMap((user) => (user.displayName ? [user.displayName] : [])),
    automated: SERVICE_ACCOUNT.test(raw.author?.descriptor ?? ''),
  };
}

function isSystem(raw: RawComment): boolean {
  return raw.commentType === 'system' || raw.commentType === 3;
}

export function mapThread(raw: RawThread): Thread | null {
  return raw.threadContext?.filePath ? mapConversation(raw) : null;
}

export function mapConversation(raw: RawThread): Thread | null {
  const context = raw.threadContext;
  if (raw.isDeleted || !Number.isInteger(raw.id)) return null;
  const comments = (raw.comments ?? []).filter((c) => !c.isDeleted && !isSystem(c) && Number.isInteger(c.id)).map(mapComment);
  if (comments.length === 0) return null;
  const position = context?.rightFileStart ?? context?.leftFileStart;
  const end = context?.rightFileStart ? context.rightFileEnd : context?.leftFileEnd;
  const mentions: Record<string, string> = {};
  for (const identity of Object.values(raw.identities ?? {})) {
    if (identity.id && identity.displayName) mentions[identity.id.toLowerCase()] = identity.displayName;
  }
  return {
    id: raw.id,
    status: toStatus(raw.status),
    path: context?.filePath ?? '',
    side: context?.rightFileStart ? 'right' : context?.leftFileStart ? 'left' : 'file',
    line: position?.line ?? 0,
    startOffset: position?.offset ?? 1,
    endLine: end?.line ?? position?.line ?? 0,
    endOffset: end?.offset ?? 1,
    comments,
    mentions,
    context: iterationsOf(raw),
  };
}

export function viewedKey(file: FileChange): string {
  const objectId = (file.kind === 'delete' ? NULL_OBJECT_ID : file.objectId ?? file.originalObjectId ?? '').slice(0, 8).toUpperCase();
  return `1@${objectId}@${file.path}`;
}

function isActive(status: string | number | undefined): boolean {
  return status === 'active' || status === 1;
}

function closedAs(status: string | number | undefined): PullRequest['closed'] {
  if (status === 'completed' || status === 3) return 'completed';
  if (status === 'abandoned' || status === 2) return 'abandoned';
  return null;
}

interface PickerResult {
  results?: Array<{ identities?: RawPerson[] }>;
}

export function namesFromPicker(raw: PickerResult, wanted: ReadonlySet<string>): Map<string, string> {
  const names = new Map<string, string>();
  for (const result of raw.results ?? []) {
    for (const identity of result.identities ?? []) {
      const id = typeof identity.localId === 'string' ? identity.localId.toLowerCase() : '';
      if (wanted.has(id) && typeof identity.displayName === 'string' && identity.displayName) names.set(id, identity.displayName);
    }
  }
  return names;
}

export async function pullRequestState(key: string): Promise<'active' | 'closed' | 'unknown'> {
  const [org, project, repo, id] = key.split('/');
  const base = org ? orgBase(org, location.hostname) : null;
  if (base === null || !project || !repo || !id) return 'unknown';
  try {
    const raw = await json<{ status?: string | number }>(`${base}/${project}/_apis/git/repositories/${repo}/pullRequests/${id}?api-version=7.1`);
    return isActive(raw.status) ? 'active' : 'closed';
  } catch (error) {
    return error instanceof AdoError && error.status === 404 ? 'closed' : 'unknown';
  }
}

export class AdoClient {
  private readonly git: string;
  private readonly pr: string;
  private readonly key: string;
  private readonly blobs = new Map<string, Promise<BlobContent>>();
  private readonly batches = new Map<string, Batch>();
  private readonly queue: Batch[] = [];
  private readonly people = new Map<string, Promise<Person[]>>();
  private readonly identities = new Map<string, Promise<string | null>>();
  private readonly mergeSources = new Map<string, Promise<string | null>>();
  private readonly versions = new Map<string, Promise<string[] | null>>();
  private readonly sizes = new Map<string, Promise<number | null>>();
  private types: Promise<WorkItemType[]> | null = null;
  private running = 0;
  private background = false;

  constructor(readonly route: PrRoute) {
    this.git = `${route.base}/${route.project}/_apis/git/repositories/${route.repo}`;
    this.pr = `${this.git}/pullRequests/${route.prId}`;
    this.key = routeKey(route);
  }

  async pullRequest(): Promise<PullRequest> {
    const raw = await json<RawPullRequest>(`${this.pr}?api-version=7.1`);
    return {
      id: raw.pullRequestId,
      title: raw.title,
      active: isActive(raw.status),
      closed: closedAs(raw.status),
      projectId: raw.repository.project.id,
      repoId: raw.repository.id,
      sourceBranch: stripRef(raw.sourceRefName),
      targetBranch: stripRef(raw.targetRefName),
      fork: !!raw.forkSource,
      votes: Object.fromEntries((raw.reviewers ?? []).flatMap((reviewer) => (reviewer.id ? [[reviewer.id.toLowerCase(), reviewer.vote ?? 0]] : []))),
    };
  }

  async iterations(): Promise<Iteration[]> {
    const raw = await json<{ value: RawIteration[] }>(`${this.pr}/iterations?api-version=7.1`);
    return raw.value.map((i) => ({
      id: i.id,
      sourceCommit: i.sourceRefCommit?.commitId ?? '',
      commonCommit: i.commonRefCommit?.commitId ?? '',
      date: i.createdDate ?? '',
      description: i.description ?? '',
    }));
  }

  async changes(comparison: Comparison): Promise<FileChange[]> {
    const files: FileChange[] = [];
    let skip = 0;
    for (let page = 0; page < 50; page++) {
      const raw = await json<{ changeEntries?: RawChange[]; nextSkip?: number }>(
        `${this.pr}/iterations/${comparison.target}/changes?$top=2000&$skip=${skip}&$compareTo=${comparison.base}&api-version=7.1`,
      );
      for (const entry of raw.changeEntries ?? []) {
        const file = mapChange(entry);
        if (file) files.push(file);
      }
      const next = raw.nextSkip;
      if (typeof next !== 'number' || !Number.isInteger(next) || next <= skip) break;
      skip = next;
    }
    return files;
  }

  searchPeople(query: string): Promise<Person[]> {
    const key = query.trim().toLowerCase();
    const cached = this.people.get(key);
    if (cached) return cached;
    const request = json<{ results?: Array<{ identities?: RawPerson[] }> }>(
      `${this.route.base}/_apis/IdentityPicker/Identities?api-version=5.0-preview.1`,
      {
        method: 'POST',
        body: JSON.stringify({
          query: key,
          identityTypes: ['user', 'group'],
          operationScopes: ['ims', 'source'],
          options: { MinResults: 5, MaxResults: 8 },
          properties: ['DisplayName', 'Mail'],
        }),
      },
    ).then((raw) =>
      (raw.results?.[0]?.identities ?? []).flatMap((identity) =>
        typeof identity.localId === 'string' && GUID.test(identity.localId) && identity.displayName
          ? [{ id: identity.localId, name: identity.displayName, detail: identity.mail ?? '' }]
          : [],
      ),
    );
    this.people.set(key, request);
    request.catch(() => this.people.delete(key));
    if (this.people.size > 50) {
      const oldest = this.people.keys().next();
      if (!oldest.done) this.people.delete(oldest.value);
    }
    return request;
  }

  async resolvePeople(ids: string[]): Promise<Record<string, string>> {
    const wanted = [...new Set(ids.map((id) => id.toLowerCase()))].filter((id) => GUID.test(id));
    const missing = wanted.filter((id) => !this.identities.has(id)).slice(0, Math.max(0, MAX_IDENTITIES - this.identities.size));
    for (let start = 0; start < missing.length; start += IDENTITY_BATCH) {
      const chunk = missing.slice(start, start + IDENTITY_BATCH);
      const request = json<PickerResult>(`${this.route.base}/_apis/IdentityPicker/Identities?api-version=5.0-preview.1`, {
        method: 'POST',
        body: JSON.stringify({
          query: chunk.join(';'),
          identityTypes: ['user', 'group'],
          operationScopes: ['ims', 'source'],
          queryTypeHint: 'uid',
          options: { MinResults: 1, MaxResults: 5 },
          properties: ['DisplayName'],
        }),
      }).then((raw) => namesFromPicker(raw, new Set(chunk)));
      for (const id of chunk) {
        this.identities.set(
          id,
          request.then(
            (names) => names.get(id) ?? null,
            () => {
              this.identities.delete(id);
              return null;
            },
          ),
        );
      }
    }
    const found = await Promise.all(wanted.map(async (id) => [id, (await this.identities.get(id)) ?? null] as const));
    return Object.fromEntries(found.filter((entry): entry is readonly [string, string] => entry[1] !== null));
  }

  async currentUser(): Promise<string | null> {
    const raw = await json<{ authenticatedUser?: { id?: string } }>(`${this.route.base}/_apis/connectionData`);
    return raw.authenticatedUser?.id ?? null;
  }

  prefetchable(file: FileChange): boolean {
    return !BINARY_PATH.test(file.path) && !(file.kind === 'rename' && file.objectId === file.originalObjectId);
  }

  prefetch(files: FileChange[], all = true) {
    const ids: string[] = [];
    const firstIds: string[] = [];
    const seen = new Set<string>();
    files.slice(0, MAX_PREFETCH_FILES).forEach((file, index) => {
      if (!this.prefetchable(file)) return;
      for (const id of [file.objectId, file.originalObjectId]) {
        if (!id || this.blobs.has(id) || seen.has(id)) continue;
        seen.add(id);
        (index < FIRST_BATCH_FILES ? firstIds : ids).push(id);
      }
    });
    const groups = firstIds.length ? [firstIds] : [];
    for (let i = 0; i < ids.length; i += BATCH_IDS) groups.push(ids.slice(i, i + BATCH_IDS));
    const created = groups.map((group) => {
      const batch: Batch = { ids: group, started: false, requested: false, waiting: new Map() };
      for (const id of group) {
        const slot = deferred<BlobContent>();
        batch.waiting.set(id, slot);
        this.batches.set(id, batch);
        this.remember(id, slot.promise);
      }
      return batch;
    });
    if (created[0] && firstIds.length) created[0].requested = true;
    this.queue.unshift(...created);
    if (all) this.background = true;
    this.pump();
  }

  pause() {
    this.background = false;
  }

  private pump() {
    while (this.running < MAX_BATCHES) {
      const batch = this.queue.find((item) => item.requested) ?? (this.background && this.running === 0 ? this.queue[0] : undefined);
      if (!batch) return;
      this.queue.splice(this.queue.indexOf(batch), 1);
      batch.started = true;
      this.running++;
      void this.run(batch).finally(() => {
        this.running--;
        this.pump();
      });
    }
  }

  private async run(batch: Batch): Promise<void> {
    let found = new Map<string, BlobContent>();
    let failure: unknown = null;
    try {
      found = await this.fetchBatch(batch.ids);
    } catch (error) {
      if (isTransient(error)) failure = error;
    }
    for (const [id, slot] of batch.waiting) {
      this.batches.delete(id);
      const content = found.get(id);
      if (content) slot.resolve(content);
      else if (failure) slot.reject(failure);
      else this.cachedBlob(id).then(slot.resolve, slot.reject);
    }
  }

  private async fetchBatch(ids: string[]): Promise<Map<string, BlobContent>> {
    const pr = routeKey(this.route);
    const found = await diskCache.getMany(ids, pr);
    const missing = ids.filter((id) => !found.has(id));
    if (!missing.length) return found;
    const res = await call(`${this.git}/blobs?api-version=7.1`, { method: 'POST', body: JSON.stringify(missing) }, 'application/zip');
    const bytes = await readCapped(res, MAX_ZIP_BYTES);
    if (!bytes) return found;
    const entries = await unzip(bytes, MAX_BLOB_BYTES);
    for (const id of missing) {
      const entry = entries.get(id.toLowerCase());
      if (!entry) continue;
      const content = toContent(entry.data, entry.size);
      found.set(id, content);
      diskCache.put(id, content, pr);
    }
    return found;
  }

  peek(objectId: string): Promise<BlobContent> | undefined {
    return this.blobs.get(objectId);
  }

  blob(objectId: string): Promise<BlobContent> {
    const batch = this.batches.get(objectId);
    if (batch && !batch.started && !batch.requested) {
      batch.requested = true;
      this.pump();
    }
    const pending = this.blobs.get(objectId);
    if (pending) {
      budget.touch(`${this.key}|${objectId}`);
      return pending;
    }
    const created = this.cachedBlob(objectId);
    this.remember(objectId, created);
    return created;
  }

  private remember(id: string, promise: Promise<BlobContent>) {
    this.blobs.set(id, promise);
    const key = `${this.key}|${id}`;
    promise.then(
      (content) => {
        if (this.blobs.get(id) !== promise) return;
        budget.hold(key, content.kind === 'text' ? content.text.length : MARKER_SIZE, () => {
          if (this.blobs.get(id) === promise) this.blobs.delete(id);
        });
      },
      () => {
        if (this.blobs.get(id) === promise) this.blobs.delete(id);
      },
    );
  }

  private async cachedBlob(objectId: string): Promise<BlobContent> {
    const pr = routeKey(this.route);
    const cached = await diskCache.get(objectId, pr);
    if (cached) return cached;
    const content = await blobQueue(() => this.fetchBlob(objectId));
    diskCache.put(objectId, content, pr);
    return content;
  }

  private async fetchBlob(objectId: string): Promise<BlobContent> {
    const res = await call(`${this.git}/blobs/${objectId}?$format=octetstream&api-version=7.1`, {}, 'application/octet-stream');
    const declared = Number(res.headers.get('content-length') ?? 0);
    if (declared > MAX_BLOB_BYTES) {
      void res.body?.cancel();
      return { kind: 'large', size: declared };
    }
    const bytes = await readCapped(res, MAX_BLOB_BYTES);
    return toContent(bytes, declared || MAX_BLOB_BYTES + 1);
  }

  imageUrl(objectId: string): string {
    return `${this.git}/blobs/${objectId}?$format=octetstream&resolveLfs=true&api-version=7.1`;
  }

  imageSize(objectId: string): Promise<number | null> {
    const cached = this.sizes.get(objectId);
    if (cached) return cached;
    const request = blobQueue(() => json<{ size?: unknown }>(`${this.git}/blobs/${objectId}?api-version=7.1`)).then(
      (raw) => imageSize(raw.size),
      () => {
        this.sizes.delete(objectId);
        return null;
      },
    );
    this.sizes.set(objectId, request);
    return request;
  }

  private async bytesAt(path: string, commit: string): Promise<Uint8Array | null> {
    const query = `path=${encodeURIComponent(path)}&versionDescriptor.version=${encodeURIComponent(commit)}&versionDescriptor.versionType=commit`;
    const res = await call(`${this.git}/items?${query}&$format=octetStream&api-version=7.1`, {}, 'application/octet-stream');
    return readCapped(res, MAX_BLOB_BYTES);
  }

  async sourceText(path: string, commit: string): Promise<string> {
    const bytes = await this.bytesAt(path, commit);
    if (!bytes) throw new Error('This file is too large to be changed here.');
    const text = strictText(bytes);
    if (text === null) throw new Error('This file is not UTF-8 text, so it cannot be changed here.');
    return text;
  }

  async branchTip(branch: string): Promise<string | null> {
    const raw = await json<{ value?: Array<{ name?: string; objectId?: string }> }>(`${this.git}/refs?filter=${encodeURIComponent(`heads/${branch}`)}&api-version=7.1`);
    return objectIdOf(raw.value?.find((ref) => ref.name === `refs/heads/${branch}`)?.objectId);
  }

  async commitFile({ branch, tip, path, text, message }: FileCommit): Promise<string | null> {
    const newContent = { content: toBase64(new TextEncoder().encode(text)), contentType: 'base64encoded' };
    const raw = await json<RawPush>(`${this.git}/pushes?api-version=7.1`, {
      method: 'POST',
      body: JSON.stringify({
        refUpdates: [{ name: `refs/heads/${branch}`, oldObjectId: tip }],
        commits: [{ comment: message, changes: [{ changeType: 'edit', item: { path }, newContent }] }],
      }),
    });
    return objectIdOf(raw.refUpdates?.[0]?.newObjectId) ?? objectIdOf(raw.commits?.[0]?.commitId);
  }

  /** Lines of a file as of a commit, or null for a binary or too large file. */
  fileAt(path: string, commit: string): Promise<string[] | null> {
    const key = `${commit}:${path}`;
    const cached = this.versions.get(key);
    if (cached) return cached;
    const request = this.bytesAt(path, commit).then((bytes) => {
      const content = toContent(bytes, MAX_BLOB_BYTES + 1);
      return content.kind === 'text' ? splitLines(content.text) : null;
    });
    this.versions.set(key, request);
    request.catch(() => this.versions.delete(key));
    return request;
  }

  async threads(comparison: Comparison): Promise<Thread[]> {
    const raw = await json<{ value: RawThread[] }>(
      `${this.pr}/threads?$iteration=${comparison.target}&$baseIteration=${comparison.base}&api-version=7.1`,
    );
    return raw.value.map(mapThread).filter((t): t is Thread => t !== null);
  }

  async conversations(): Promise<Thread[]> {
    const raw = await json<{ value: RawThread[] }>(`${this.pr}/threads?api-version=7.1`);
    return raw.value.map(mapConversation).filter((t): t is Thread => t !== null);
  }

  async createThread(input: NewThread): Promise<Thread | null> {
    const { side, start, end } = input.range;
    const threadContext =
      side === 'left'
        ? { filePath: input.path, leftFileStart: start, leftFileEnd: end }
        : { filePath: input.path, rightFileStart: start, rightFileEnd: end };
    const body = {
      comments: [{ parentCommentId: 0, content: input.content, commentType: 1 }],
      status: 1,
      threadContext,
      pullRequestThreadContext: {
        changeTrackingId: input.changeTrackingId,
        iterationContext: {
          firstComparingIteration: input.comparison.base === 0 ? input.comparison.target : input.comparison.base,
          secondComparingIteration: input.comparison.target,
        },
      },
    };
    const raw = await json<RawThread>(`${this.pr}/threads?api-version=7.1`, { method: 'POST', body: JSON.stringify(body) });
    return mapThread(raw);
  }

  async buildReport(repoId: string): Promise<BuildReport> {
    const project = `${this.route.base}/${this.route.project}`;
    const branch = encodeURIComponent(`refs/pull/${this.route.prId}/merge`);
    const raw = await json<{ value?: RawBuild[] }>(
      `${project}/_apis/build/builds?branchName=${branch}&repositoryId=${encodeURIComponent(repoId)}&repositoryType=TfsGit&queryOrder=queueTimeDescending&$top=20&api-version=7.1`,
    );
    const latest = new Map<number, RawBuild>();
    for (const build of raw.value ?? []) {
      const definition = build.definition?.id;
      if (Number.isInteger(build.id) && typeof definition === 'number' && !latest.has(definition)) latest.set(definition, build);
    }
    const chosen = [...latest.values()].slice(0, MAX_BUILDS);
    const [timelines, sources] = await Promise.all([
      Promise.all(
        chosen.map((build) =>
          json<{ records?: Array<{ issues?: RawIssue[] }> }>(`${project}/_apis/build/builds/${build.id}/timeline?api-version=7.1`).catch(() => ({ records: [] })),
        ),
      ),
      Promise.all(chosen.map((build) => this.sourceOfMerge(build.sourceVersion))),
    ]);
    const issues: BuildIssue[] = [];
    timelines.forEach((timeline, index) => {
      const found: BuildIssue[] = [];
      for (const record of timeline.records ?? []) {
        for (const issue of record.issues ?? []) {
          const data = Object.fromEntries(Object.entries(issue.data ?? {}).map(([key, value]) => [key.toLowerCase(), String(value)]));
          if (!data.sourcepath) continue;
          found.push({
            source: data.sourcepath,
            line: Number.parseInt(data.linenumber ?? '0', 10) || 0,
            column: Number.parseInt(data.columnnumber ?? '0', 10) || 0,
            code: data.code ?? '',
            severity: issue.type === 'error' ? 'error' : 'warning',
            message: cleanMessage(String(issue.message ?? '')),
            build: chosen[index].id,
          });
        }
      }
      issues.push(...dedupeIssues(found));
    });
    return {
      builds: chosen.map((build, index) => ({
        id: build.id,
        name: build.definition?.name ?? 'Build',
        status: build.status ?? '',
        result: build.result ?? '',
        url: `${project}/_build/results?buildId=${build.id}`,
        source: sources[index] ?? '',
      })),
      issues,
    };
  }

  private sourceOfMerge(commit: string | undefined): Promise<string | null> {
    if (!commit || !OBJECT_ID.test(commit)) return Promise.resolve(null);
    const cached = this.mergeSources.get(commit);
    if (cached) return cached;
    const request = json<{ parents?: unknown[] }>(`${this.git}/commits/${commit}?api-version=7.1`).then(
      (raw) => {
        const source = raw.parents?.[1];
        return typeof source === 'string' && OBJECT_ID.test(source) ? source.toLowerCase() : null;
      },
      () => {
        this.mergeSources.delete(commit);
        return null;
      },
    );
    this.mergeSources.set(commit, request);
    return request;
  }

  async createFileThread(path: string, content: string, changeTrackingId: number, comparison: Comparison): Promise<Thread | null> {
    const body = {
      comments: [{ parentCommentId: 0, content, commentType: 1 }],
      status: 1,
      threadContext: { filePath: path },
      pullRequestThreadContext: {
        changeTrackingId,
        iterationContext: {
          firstComparingIteration: comparison.base === 0 ? comparison.target : comparison.base,
          secondComparingIteration: comparison.target,
        },
      },
    };
    const raw = await json<RawThread>(`${this.pr}/threads?api-version=7.1`, { method: 'POST', body: JSON.stringify(body) });
    return mapThread(raw);
  }

  async editComment(threadId: number, commentId: number, content: string): Promise<Comment> {
    const raw = await json<RawComment>(`${this.pr}/threads/${threadId}/comments/${commentId}?api-version=7.1`, {
      method: 'PATCH',
      body: JSON.stringify({ content }),
    });
    return mapComment(raw);
  }

  async deleteComment(threadId: number, commentId: number): Promise<void> {
    await call(`${this.pr}/threads/${threadId}/comments/${commentId}?api-version=7.1`, { method: 'DELETE' });
  }

  async setLike(threadId: number, commentId: number, liked: boolean): Promise<void> {
    await call(`${this.pr}/threads/${threadId}/comments/${commentId}/likes?api-version=7.1-preview.1`, { method: liked ? 'POST' : 'DELETE' });
  }

  async createGeneralThread(content: string): Promise<void> {
    await call(`${this.pr}/threads?api-version=7.1`, {
      method: 'POST',
      body: JSON.stringify({ comments: [{ parentCommentId: 0, content, commentType: 1 }], status: 1 }),
    });
  }

  async vote(value: Vote): Promise<void> {
    const reviewer = await this.currentUser();
    if (!reviewer || !GUID.test(reviewer)) throw new AdoError('Could not identify the signed-in user.', 0);
    await call(`${this.pr}/reviewers/${reviewer}?api-version=7.1`, { method: 'PUT', body: JSON.stringify({ vote: value }) });
  }

  async reply(threadId: number, parentId: number, content: string): Promise<Comment> {
    const raw = await json<RawComment>(`${this.pr}/threads/${threadId}/comments?api-version=7.1`, {
      method: 'POST',
      body: JSON.stringify({ content, parentCommentId: parentId, commentType: 1 }),
    });
    return mapComment(raw);
  }

  async uploadAttachment(file: File): Promise<string> {
    const safeName = file.name.replace(/[^\w.-]+/g, '-').slice(-80) || 'attachment';
    const fileName = `${Date.now()}-${safeName}`;
    const res = await fetch(`${this.pr}/attachments/${encodeURIComponent(fileName)}?api-version=7.1-preview.1`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': 'application/octet-stream', 'X-TFS-FedAuthRedirect': 'Suppress' },
      body: file,
    });
    if (!res.ok) throw new AdoError(`Upload failed: ${res.status} ${res.statusText}`, res.status);
    const body = (await res.json()) as { url?: string };
    if (!body.url) throw new AdoError('Upload failed: no URL returned', res.status);
    return body.url;
  }

  async setStatus(threadId: number, status: ThreadStatus): Promise<void> {
    await call(`${this.pr}/threads/${threadId}?api-version=7.1`, { method: 'PATCH', body: JSON.stringify({ status }) });
  }

  workItemTypes(): Promise<WorkItemType[]> {
    if (!this.types) {
      const wit = `${this.route.base}/${this.route.project}/_apis/wit`;
      const loading = Promise.all([
        json<{ value: RawWorkItemType[] }>(`${wit}/workitemtypes?api-version=7.1`),
        json<{ value: RawWorkItemTypeCategory[] }>(`${wit}/workitemtypecategories?api-version=7.1`),
      ]).then(([types, categories]) => creatableTypes(types.value, categories.value));
      loading.catch(() => {
        if (this.types === loading) this.types = null;
      });
      this.types = loading;
    }
    return this.types;
  }

  private async visit(pr: PullRequest, extra: Record<string, unknown> = {}): Promise<{ viewedState?: string | null } | null> {
    const body = {
      contributionIds: [VISIT_PROVIDER],
      dataProviderContext: { properties: { repositoryId: pr.repoId, pullRequestId: pr.id, ...extra } },
    };
    const raw = await json<{ dataProviders?: Record<string, { visit?: { viewedState?: string | null } } | null> }>(
      `${this.route.base}/_apis/Contribution/HierarchyQuery/project/${pr.projectId}`,
      { method: 'POST', body: JSON.stringify(body) },
      CONTRIBUTION_ACCEPT,
    );
    return raw.dataProviders?.[VISIT_PROVIDER]?.visit ?? null;
  }

  async viewed(pr: PullRequest): Promise<Set<string>> {
    const visit = await this.visit(pr);
    const keys = new Set<string>();
    if (!visit?.viewedState) return keys;
    const state = JSON.parse(visit.viewedState) as { hashes?: Record<string, number> };
    for (const [key, value] of Object.entries(state.hashes ?? {})) if (value === 2) keys.add(key);
    return keys;
  }

  async setViewed(pr: PullRequest, keys: string[], viewed: boolean): Promise<void> {
    await this.visit(pr, { modifyHashes: keys, modifyViewedStatus: viewed ? 2 : 1 });
  }
}
