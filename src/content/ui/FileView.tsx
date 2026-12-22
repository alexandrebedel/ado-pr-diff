import type { ComponentChildren } from 'preact';
import { memo } from 'preact/compat';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AdoClient } from '../ado/api';
import { routeKey } from '../ado/route';
import type { Session } from '../ado/session';
import { hidesLines } from '../model/diff';
import { languageFor } from '../model/highlight';
import { isImage } from '../model/images';
import { isResolved } from '../model/threads';
import { basename, dirname } from '../model/tree';
import type { BuildIssue, ChangeKind, CommentRange, Comparison, DiffStat, FileChange, LineSpan, PendingReply, PrRoute, PullRequest, Thread } from '../model/types';
import { NEAR, VISIBLE } from '../scheduler';
import { errorMessage } from '../util';
import { checkBudget, trackBody, type Body } from './budget';
import { ScrollRoot } from './context';
import { DiffBody, ROW_HEIGHT, type Linked, type Restore, type Reveal, type ThreadContext } from './DiffBody';
import { Blocks, formatCount } from './Diffstat';
import { ErrorBoundary } from './ErrorBoundary';
import { Icon } from './icons';
import { ImageDiff } from './ImageDiff';
import { cachedPrepared, prepare, type Invisible, type Prepared } from './prepare';
import { MarkdownEditor } from './MarkdownEditor';
import { threadActions } from './threadActions';
import { ThreadView } from './ThreadView';
import { useTrackedThreads } from './trackedThreads';
import { WrittenCode } from './WrittenCode';
import { getDraft } from '../drafts';
import { holdScroll, type HoldTarget } from './shortcuts';
import { markHidden } from './tokens';
import { watchVisibility } from './visibility';

interface FileViewProps {
  file: FileChange;
  rank: number;
  hidden: boolean;
  stat: DiffStat | undefined;
  threads: Thread[];
  viewed: boolean;
  split: boolean;
  wrap: boolean;
  hideWhitespace: boolean;
  showComments: boolean;
  client: AdoClient;
  pr: PullRequest;
  route: PrRoute;
  comparison: Comparison;
  session: Session;
  focused: boolean;
  expandTick: number;
  onViewed(file: FileChange, viewed: boolean): boolean;
  onThreadAdded(thread: Thread): void;
  onThreadUpdated(id: number, update: (thread: Thread) => Thread): void;
  onCommitted(): void;
  reviewing: boolean;
  onReview(file: FileChange, comparison: Comparison, range: CommentRange | null, content: string, mentions: Record<string, string>, reply?: PendingReply): void;
  onDiscardPending(id: string): void;
  onRevisePending(id: string, content: string, mentions: Record<string, string>): void;
  query: string;
  reveal: Reveal | null;
  currentIndex: number | null;
  issues: BuildIssue[];
  generated: boolean;
  me: string | null;
  linked: Linked | null;
  onLink(file: FileChange, span: LineSpan): void;
  onLinkShown(): void;
}

interface Status {
  loading: boolean;
  error: string | null;
  result: Prepared | null;
}

const trimSlash = (path: string) => path.replace(/^\//, '');

function noChanges(kind: ChangeKind, empty: boolean, hideWhitespace: boolean, invisible: Invisible): string {
  if (empty && kind === 'add') return 'Empty file added.';
  if (empty && kind === 'delete') return 'Empty file deleted.';
  if (hideWhitespace) return 'Only whitespace changes, hidden by your settings.';
  if (invisible === 'endings') return 'Only line endings or the byte order mark changed.';
  if (invisible === 'encoding') return 'The changed bytes are not valid UTF-8 and cannot be shown.';
  return 'No changes.';
}

function readingLine(section: HTMLElement, root: HTMLElement): { index: number; margin: number } | null {
  const top = root.getBoundingClientRect().top;
  if (section.getBoundingClientRect().top >= top) return null;
  const below = section.querySelector('.fh')?.getBoundingClientRect().bottom ?? top;
  for (const cell of section.querySelectorAll<HTMLElement>('td.code[data-i]')) {
    const box = cell.getBoundingClientRect();
    if (box.bottom > below) return { index: Number(cell.dataset.i), margin: box.top - top };
  }
  return null;
}

function lineNear(section: HTMLElement, index: number, margin: number): HoldTarget | null {
  const exact = section.querySelector<HTMLElement>(`td.code[data-i="${index}"]`);
  if (exact) return { element: exact, margin };
  let before: HTMLElement | null = null;
  for (const cell of section.querySelectorAll<HTMLElement>('td.code[data-i]')) {
    if (Number(cell.dataset.i) > index) return { element: before ?? cell, margin };
    before = cell;
  }
  return before ? { element: before, margin } : null;
}

export const FileView = memo(FileViewImpl);

function FileViewImpl(p: FileViewProps) {
  const root = useContext(ScrollRoot);
  const ref = useRef<HTMLElement>(null);
  const onScreen = useRef(false);
  const rank = useRef(p.rank);
  rank.current = p.rank;
  const [inView, setInView] = useState(false);
  const [reached, setReached] = useState(false);
  const [open, setOpen] = useState(!p.viewed && !p.generated);
  const [force, setForce] = useState(false);
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState<Status>({ loading: false, error: null, result: null });
  const [showThreads, setShowThreads] = useState(true);
  const [full, setFull] = useState(false);
  const [copied, setCopied] = useState(false);
  const [released, setReleased] = useState(false);
  const restore = useRef<Restore | null>(null);
  const tracked = useRef<Body | null>(null);
  const firstRender = useRef(true);
  const applied = useRef({ split: p.split, wrap: p.wrap, hideWhitespace: p.hideWhitespace });
  if (inView || !reached) applied.current = { split: p.split, wrap: p.wrap, hideWhitespace: p.hideWhitespace };
  const { split, wrap, hideWhitespace } = applied.current;

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setOpen(!p.viewed);
  }, [p.viewed]);

  useEffect(() => {
    if (p.expandTick > 0) setOpen(true);
  }, [p.expandTick]);

  useEffect(() => {
    if (!p.reveal && !p.linked?.scroll) return;
    setOpen(true);
    setReached(true);
    setForce(true);
    setReleased(false);
  }, [p.reveal?.tick, p.linked?.scroll]);

  useEffect(() => {
    const body: Body = {
      keep: true,
      rows: 0,
      busy: false,
      release: () => {
        const section = ref.current;
        const element = section?.querySelector<HTMLElement>('.fbody');
        if (!section || !element || section.querySelector('.editor, .suggestion-commit')) return false;
        const active = (section.getRootNode() as Document | ShadowRoot).activeElement;
        if (active && section.contains(active)) return false;
        restore.current = { rows: body.rows, height: element.offsetHeight || body.rows * ROW_HEIGHT };
        setReleased(true);
        return true;
      },
    };
    tracked.current = body;
    return trackBody(body);
  }, []);

  useEffect(() => {
    const element = ref.current;
    if (!element || !root) return;
    return watchVisibility(root, element, (zones) => {
      onScreen.current = zones.visible;
      setInView(zones.near);
      if (zones.near) setReached(true);
      if (tracked.current) tracked.current.keep = zones.distant;
      if (zones.far) setReleased(false);
      if (!zones.distant) checkBudget();
    });
  }, [root]);

  useEffect(() => {
    if (!released) restore.current = null;
  }, [released]);

  const onBodyState = useCallback((rows: number, busy: boolean) => {
    const body = tracked.current;
    if (!body) return;
    body.rows = rows;
    body.busy = busy;
    checkBudget();
  }, []);

  const language = useMemo(() => languageFor(p.file.path), [p.file.path]);
  const prKey = useMemo(() => routeKey(p.route), [p.route]);
  const fileDraftKey = `${prKey}|file:${p.file.path}`;
  const [fileComposer, setFileComposer] = useState(() => !!getDraft(fileDraftKey));
  const unchangedRename = p.file.kind === 'rename' && !!p.file.objectId && p.file.objectId === p.file.originalObjectId;
  const deletedHidden = p.file.kind === 'delete' && !force;
  const image = isImage(p.file.path);
  const wanted = reached && open && !p.hidden && !unchangedRename && !deletedHidden && !image;
  const cached = useMemo(
    () => (wanted ? cachedPrepared(p.file, language, hideWhitespace, force) : null),
    [wanted, p.file, language, hideWhitespace, force],
  );
  const priority = useCallback(() => (onScreen.current ? VISIBLE : NEAR), []);

  useEffect(() => {
    if (!wanted || cached) return;
    let alive = true;
    setStatus((previous) => ({ loading: true, error: null, result: previous.result }));
    const { objectId, originalObjectId } = p.file;
    Promise.all([originalObjectId ? p.client.blob(originalObjectId) : null, objectId ? p.client.blob(objectId) : null])
      .then(([before, after]) =>
        prepare(p.file, before, after, language, hideWhitespace, force, { priority, rank: rank.current, cancelled: () => !alive }),
      )
      .then((result) => {
        if (alive) setStatus({ loading: false, error: null, result });
      })
      .catch((e) => {
        if (alive) setStatus({ loading: false, error: errorMessage(e), result: null });
      });
    return () => {
      alive = false;
    };
  }, [wanted, cached, p.file, p.client, language, hideWhitespace, force, retry, priority]);

  const result = cached ?? status.result;
  const model = result && (result.kind === 'text' || result.kind === 'deferred') ? result.model : null;
  const threads = useTrackedThreads(p.threads, model, p.client);
  const foldable = useMemo(() => result?.kind === 'text' && hidesLines(result.model.lines), [result]);
  const stat = model ? { added: model.added, deleted: model.deleted } : p.stat ?? null;
  const changed = (p.stat?.added ?? 0) + (p.stat?.deleted ?? 0);
  const estimate = Math.min(16000, (changed || 10) * 20 + 60);

  const upload = useCallback((file: File) => p.client.uploadAttachment(file), [p.client]);
  const searchPeople = useCallback((query: string) => p.client.searchPeople(query), [p.client]);
  const reviewComment = useCallback(
    (range: CommentRange, content: string, mentions: Record<string, string>) => p.onReview(p.file, p.comparison, range, content, mentions),
    [p.onReview, p.file, p.comparison],
  );
  const link = useCallback((span: LineSpan) => p.onLink(p.file, span), [p.onLink, p.file]);

  const createThread = useCallback(
    async (range: CommentRange, content: string) => {
      const thread = await p.client.createThread({
        path: p.file.path,
        range,
        content,
        changeTrackingId: p.file.changeTrackingId,
        comparison: p.comparison,
      });
      if (thread) p.onThreadAdded(thread);
    },
    [p.client, p.file, p.comparison, p.onThreadAdded],
  );

  const createFileThread = async (content: string) => {
    const thread = await p.client.createFileThread(p.file.path, content, p.file.changeTrackingId, p.comparison);
    if (thread) p.onThreadAdded(thread);
  };

  const renderThread = useCallback(
    (thread: Thread, context: ThreadContext) => (
      <ErrorBoundary key={thread.id} fallback={() => <p class="note error">Could not display this conversation.</p>}>
        <WrittenCode thread={thread} session={p.session} language={language}>
          {(code, codeToggle) => (
            <ThreadView
              thread={thread}
              anchor={context.anchor}
              detached={context.detached}
              code={code}
              codeToggle={codeToggle}
              draftScope={prKey}
              language={language}
              onUpload={upload}
              onSearchPeople={searchPeople}
              onDiscard={thread.pendingId ? () => p.onDiscardPending(thread.pendingId ?? '') : undefined}
              onRevise={thread.pendingId ? (content, mentions) => p.onRevisePending(thread.pendingId ?? '', content, mentions) : undefined}
              onReviewReply={
                p.reviewing && !thread.pendingId
                  ? (content, mentions) => p.onReview(p.file, p.comparison, null, content, mentions, { thread: thread.id, parent: thread.comments[0]?.id ?? 1 })
                  : undefined
              }
              onDiscardReply={p.onDiscardPending}
              onReviseReply={p.onRevisePending}
              me={p.me}
              {...threadActions(thread, {
                session: p.session,
                route: p.route,
                pr: p.pr,
                me: p.me,
                onCommitted: p.onCommitted,
                onThreadUpdated: p.onThreadUpdated,
              })}
            />
          )}
        </WrittenCode>
      </ErrorBoundary>
    ),
    [
      language,
      upload,
      searchPeople,
      prKey,
      p.client,
      p.onThreadUpdated,
      p.onDiscardPending,
      p.onRevisePending,
      p.onCommitted,
      p.me,
      p.route,
      p.pr,
      p.session,
      p.reviewing,
      p.onReview,
      p.file,
      p.comparison,
    ],
  );

  const copyPath = () => {
    void navigator.clipboard.writeText(trimSlash(p.file.path)).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const threadsShown = p.showComments && showThreads;
  const openThreads = p.threads.filter((thread) => !thread.pendingId && !isResolved(thread.status)).length;
  const errors = p.issues.filter((issue) => issue.severity === 'error').length;
  const warnings = p.issues.length - errors;
  let note: ComponentChildren = null;
  let content: ComponentChildren = null;
  if (open) {
    if (unchangedRename) note = <div class="note">File renamed without changes.</div>;
    else if (image) note = <ImageDiff client={p.client} file={p.file} reached={reached} shown={force} onShow={() => setForce(true)} />;
    else if (deletedHidden)
      note = (
        <div class="note">
          This file was deleted.{' '}
          <button class="link" onClick={() => setForce(true)}>
            Load diff
          </button>
        </div>
      );
    else if (status.error && !result)
      note = (
        <div class="note error">
          Could not load this file: {status.error}{' '}
          <button class="link" onClick={() => setRetry((value) => value + 1)}>
            Retry
          </button>
        </div>
      );
    else if (!result)
      content = (
        <div class="placeholder" style={{ height: `${estimate}px` }}>
          {status.loading && (
            <span class="loading">
              <span class="spinner" aria-hidden="true" />
              Loading diff…
            </span>
          )}
        </div>
      );
    else if (result.kind === 'binary') note = <div class="note">Binary file not shown.</div>;
    else if (result.kind === 'large') note = <div class="note">File too large to display.</div>;
    else if (result.kind === 'deferred')
      note =
        force && status.loading ? (
          <div class="note">
            <span class="loading">
              <span class="spinner" aria-hidden="true" />
              Loading diff…
            </span>
          </div>
        ) : (
          <div class="note">
            Large diffs are not rendered by default.{' '}
            <button class="link" onClick={() => setForce(true)}>
              Load diff
            </button>
          </div>
        );
    else if (!result.model.lines.some((line) => line.kind !== 'ctx')) note = <div class="note">{noChanges(p.file.kind, result.model.lines.length === 0, hideWhitespace, result.invisible)}</div>;
    else
      content = (
        <>
          {result.hidden && (
            <p class="hidden-note">
              This file contains hidden or bidirectional Unicode characters that may be interpreted or compiled differently than what appears below. They are
              marked in the diff.
            </p>
          )}
          {released ? (
            <div class="released" style={{ height: `${restore.current?.height ?? 0}px` }} />
          ) : (
            <DiffBody
              path={p.file.path}
              model={result.model}
              oldTokens={result.oldTokens}
              newTokens={result.newTokens}
              split={split}
              wrap={wrap}
              full={full}
              threads={threads}
              tracking={threads.length < p.threads.length}
              showThreads={threadsShown}
              language={language}
              onCreate={createThread}
              onUpload={upload}
              onSearchPeople={searchPeople}
              reviewing={p.reviewing}
              onReview={reviewComment}
              query={p.query}
              reveal={p.reveal}
              currentIndex={p.currentIndex}
              issues={p.issues}
              linked={p.linked}
              onLink={link}
              onLinkShown={p.onLinkShown}
              renderThread={renderThread}
              draftScope={`${prKey}|${p.comparison.base}-${p.comparison.target}`}
              restore={restore.current}
              onState={onBodyState}
            />
          )}
        </>
      );
  }
  const body = note ? (
    <>
      {note}
      {threadsShown && p.threads.length > 0 && <div class="orphans">{p.threads.map((thread) => renderThread(thread, { anchor: null, detached: true }))}</div>}
    </>
  ) : (
    content
  );

  const toggleFull = () => {
    const section = ref.current;
    const reading = section && root ? readingLine(section, root) : null;
    setFull(!full);
    setOpen(true);
    if (section && root && reading) holdScroll(root, () => lineNear(section, reading.index, reading.margin));
  };

  const fileUrl = `${p.route.base}/${p.route.project}/_git/${p.route.repo}?path=${encodeURIComponent(p.file.path)}&version=GB${encodeURIComponent(p.pr.sourceBranch)}&_a=contents`;

  return (
    <section class={`file${open ? '' : ' closed'}${p.focused ? ' focused' : ''}`} data-path={p.file.path} ref={ref} hidden={p.hidden}>
      <header class="fh">
        <button class="ghost" aria-label={open ? 'Collapse file' : 'Expand file'} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name={open ? 'chevronDown' : 'chevronRight'} />
        </button>
        {foldable && (
          <button
            class="ghost"
            title={full ? 'Collapse expanded lines' : 'Expand all lines'}
            aria-label={full ? 'Collapse expanded lines' : 'Expand all lines'}
            aria-pressed={full}
            onClick={toggleFull}
          >
            <Icon name={full ? 'fold' : 'unfold'} />
          </button>
        )}
        {stat && (
          <span class="stat" title={`${formatCount(stat.added)} additions, ${formatCount(stat.deleted)} deletions`}>
            {formatCount(stat.added + stat.deleted)}
            <Blocks added={stat.added} deleted={stat.deleted} />
          </span>
        )}
        {p.generated && (
          <span class="generated-badge" title="Generated or lock file, collapsed by default">
            Generated
          </span>
        )}
        <span class="path" title={trimSlash(p.file.path)}>
          {p.file.originalPath && <span class="dir">{markHidden(trimSlash(p.file.originalPath))} → </span>}
          <span class="dir">{markHidden(trimSlash(dirname(p.file.path)))}</span>
          <b>{markHidden(basename(p.file.path))}</b>
        </span>
        {errors > 0 && (
          <span class="issue-badge error" title={`${errors} build ${errors > 1 ? 'errors' : 'error'}`}>
            <Icon name="xCircleFill" size={12} />
            {errors}
          </span>
        )}
        {warnings > 0 && (
          <span class="issue-badge warning" title={`${warnings} build ${warnings > 1 ? 'warnings' : 'warning'}`}>
            <Icon name="alertFill" size={12} />
            {warnings}
          </span>
        )}
        <button class="ghost" aria-label="Copy file path" title="Copy file path" onClick={copyPath}>
          <Icon name={copied ? 'check' : 'copy'} />
        </button>
        <span class="tools">
          {p.threads.length > 0 && p.showComments && (
            <button
              class={`ghost count${showThreads ? '' : ' off'}`}
              title={showThreads ? 'Hide comments' : 'Show comments'}
              aria-label={showThreads ? `Hide the comments of this file (${p.threads.length})` : `Show the hidden comments of this file (${p.threads.length})`}
              onClick={() => setShowThreads(!showThreads)}
            >
              <Icon name={showThreads ? 'commentDiscussion' : 'eyeClosed'} />
              {p.threads.length}
              {showThreads ? openThreads > 0 && ` · ${openThreads} open` : ' hidden'}
            </button>
          )}
          <button
            class="ghost labelled"
            title="Comment on this file"
            aria-label="Comment on this file"
            onClick={() => {
              setOpen(true);
              setFileComposer(true);
            }}
          >
            <Icon name="comment" />
            <span>Comment</span>
          </button>
          <label class={`viewed${p.viewed ? ' on' : ''}`}>
            <input
              type="checkbox"
              checked={p.viewed}
              onChange={(e) => {
                if (!e.isTrusted) {
                  e.currentTarget.checked = p.viewed;
                  return;
                }
                if (p.onViewed(p.file, e.currentTarget.checked)) e.currentTarget.blur();
              }}
            />
            Viewed
          </label>
          {p.file.kind !== 'delete' && (
            <a class="ghost" href={fileUrl} target="_blank" rel="noreferrer" title="View file" aria-label="View file">
              <Icon name="linkExternal" />
            </a>
          )}
        </span>
      </header>
      {open && fileComposer && (
        <div class="file-composer">
          <MarkdownEditor
            placeholder="Comment on this file"
            submitLabel={p.reviewing ? 'Add review comment' : 'Add file comment'}
            secondaryLabel={p.reviewing ? 'Add single comment' : undefined}
            autoFocus
            draftKey={fileDraftKey}
            language={language}
            onUpload={upload}
            onSearchPeople={searchPeople}
            onSubmit={async (content, mentions) => {
              if (p.reviewing) p.onReview(p.file, p.comparison, null, content, mentions);
              else await createFileThread(content);
              setFileComposer(false);
            }}
            onSecondary={async (content) => {
              await createFileThread(content);
              setFileComposer(false);
            }}
            onCancel={() => setFileComposer(false)}
          />
        </div>
      )}
      {body && (
        <ErrorBoundary
          fallback={(error, reset) => (
            <div class="note error">
              Could not display this file: {errorMessage(error)}{' '}
              <button class="link" onClick={reset}>
                Retry
              </button>
            </div>
          )}
        >
          {body}
        </ErrorBoundary>
      )}
    </section>
  );
}
