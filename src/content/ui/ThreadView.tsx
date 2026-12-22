import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { deleteDraft, getDraft } from '../drafts';
import { excerpt } from '../model/markdown';
import { decodeMentions } from '../model/mentions';
import type { Anchor } from '../model/selection';
import { isResolved, opensByDefault, threadPlace } from '../model/threads';
import type { Comment, PendingComment, Person, Thread, ThreadStatus } from '../model/types';
import type { WorkItemType } from '../model/workItems';
import { errorMessage, formatDate, timeAgo } from '../util';
import { useMentionNames } from './context';
import { hasFocusOrNone } from './focus';
import { Icon, type IconName } from './icons';
import { Markdown } from './Markdown';
import { MarkdownEditor } from './MarkdownEditor';
import { Menu } from './Menu';
import { outside } from './placement';
import type { SuggestionActions } from './SuggestionCommit';
import { markHidden } from './tokens';

const CHOICES: ThreadStatus[] = ['active', 'pending', 'fixed', 'wontFix', 'closed', 'byDesign'];
const COPIED_MS = 1500;
const REVEAL_EVENT = 'ado-pr-diff-reveal';
const openThreads = new Map<string, boolean>();

export function revealThread(element: HTMLElement) {
  element.dispatchEvent(new Event(REVEAL_EVENT));
}

export function findThread(root: ParentNode, id: number): HTMLElement | null {
  return root.querySelector<HTMLElement>(`.thread[data-thread="${id}"]`);
}
const LABELS: Record<ThreadStatus, string> = {
  active: 'Active',
  pending: 'Pending',
  fixed: 'Resolved',
  wontFix: "Won't fix",
  closed: 'Closed',
  byDesign: 'By design',
  unknown: 'Active',
};

const MARKS: Partial<Record<ThreadStatus, IconName>> = { fixed: 'checkCircleFill', closed: 'checkCircleFill', byDesign: 'checkCircleFill', wontFix: 'skip' };

export function StatusMark({ status }: { status: ThreadStatus }) {
  const icon = MARKS[status];
  return (
    <span class="mark" data-status={status}>
      {icon ? <Icon name={icon} size={14} /> : <i />}
    </span>
  );
}

function Avatar({ comment }: { comment: Comment }) {
  const [failed, setFailed] = useState(false);
  if (comment.avatarUrl && !failed) {
    return <img class="av" src={comment.avatarUrl} alt="" width={24} height={24} loading="lazy" onError={() => setFailed(true)} />;
  }
  const initials = comment.author
    .split(/\s+/)
    .map((part) => part[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return <span class="av">{initials}</span>;
}

export interface ThreadActions {
  link: string;
  onReply(content: string): Promise<void>;
  onStatus(status: ThreadStatus): Promise<void>;
  onEdit(commentId: number, content: string): Promise<void>;
  onDelete(commentId: number): Promise<void>;
  onLike(commentId: number, liked: boolean): Promise<void>;
  suggestions: SuggestionActions | null;
  onWorkItemTypes(): Promise<WorkItemType[]>;
  onCreateWorkItem(type: string, comments: Array<{ author: string; text: string }>): void;
}

export interface ThreadSource {
  file: { name: string; folder: string; onOpen(event: MouseEvent): void } | null;
}

export interface CodeToggle {
  label: string;
  onToggle(): void;
}

interface ThreadViewProps extends ThreadActions {
  thread: Thread;
  anchor: Anchor | null;
  detached?: boolean;
  source?: ThreadSource;
  code?: ComponentChildren;
  codeToggle?: CodeToggle;
  language: string | null;
  draftScope: string;
  onUpload(file: File): Promise<string>;
  onSearchPeople(query: string): Promise<Person[]>;
  onDiscard?(): void;
  onRevise?(content: string, mentions: Record<string, string>): void;
  onReviewReply?(content: string, mentions: Record<string, string>): void;
  onDiscardReply?(id: string): void;
  onReviseReply?(id: string, content: string, mentions: Record<string, string>): void;
  me: string | null;
}

function CommentItem({ comment, ...p }: ThreadViewProps & { comment: Comment }) {
  const draftKey = `${p.draftScope}|edit:${p.thread.id}:${comment.id}`;
  const [editing, setEditing] = useState(() => !!getDraft(draftKey));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const own = !!p.me && comment.authorId === p.me;
  const liked = !!p.me && comment.likes.includes(p.me);
  const names = useMentionNames(p.thread.mentions);
  const initial = useMemo(() => decodeMentions(comment.content, names), [comment.content, names]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article class="cmt">
      <span class="cmt-rail">
        <Avatar comment={comment} />
      </span>
      <div class="cmt-main">
        <p class="who">
          <b>{comment.author}</b>
          <span class="when" title={formatDate(comment.date)}>
            {timeAgo(comment.date)}
          </span>
          <span class="cmt-actions">
            {own && !editing && (
              <>
                <button class="ghost" title="Edit comment" aria-label="Edit comment" disabled={busy} onClick={() => setEditing(true)}>
                  <Icon name="pencil" />
                </button>
                <button
                  class="ghost"
                  title="Delete comment"
                  aria-label="Delete comment"
                  disabled={busy}
                  onClick={(event) => {
                    if (event.isTrusted && window.confirm('Delete this comment?')) void run(() => p.onDelete(comment.id));
                  }}
                >
                  <Icon name="trash" />
                </button>
              </>
            )}
            <button
              class={`ghost like${liked ? ' on' : ''}${comment.likes.length > 0 ? ' kept' : ''}`}
              disabled={busy || !p.me || liked}
              aria-pressed={liked}
              title={comment.likedBy.length ? `Liked by ${comment.likedBy.join(', ')}` : 'Like'}
              onClick={(event) => {
                if (event.isTrusted && !liked) void run(() => p.onLike(comment.id, true));
              }}
            >
              <Icon name="thumbsup" />
              {comment.likes.length > 0 && <span>{comment.likes.length}</span>}
            </button>
          </span>
        </p>
        {editing ? (
          <MarkdownEditor
            placeholder="Edit comment"
            submitLabel="Update comment"
            autoFocus
            draftKey={draftKey}
            initialText={initial.text}
            initialPeople={initial.people}
            mentions={names}
            anchor={p.anchor}
            language={p.language}
            onUpload={p.onUpload}
            onSearchPeople={p.onSearchPeople}
            onSubmit={async (content) => {
              await p.onEdit(comment.id, content);
              setEditing(false);
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <Markdown
            source={comment.content}
            mentions={names}
            language={p.language}
            anchor={p.anchor}
            suggestions={p.suggestions}
            suggestionKey={`${p.draftScope}|${p.thread.id}:${comment.id}`}
          />
        )}
        {error && <p class="error">{error}</p>}
      </div>
    </article>
  );
}

export function ThreadView(props: ThreadViewProps) {
  return props.thread.pendingId ? <DraftThread {...props} /> : <PostedThread {...props} />;
}

function DraftThread({ thread, anchor, language, draftScope, onDiscard, onRevise, onUpload, onSearchPeople }: ThreadViewProps) {
  const names = useMentionNames(thread.mentions);
  const place = threadPlace(thread, true);
  const comment = thread.comments[0];
  const draftKey = `${draftScope}|pending:${thread.pendingId}`;
  const [editing, setEditing] = useState(() => !!onRevise && !!getDraft(draftKey));
  const initial = useMemo(() => decodeMentions(comment.content, names), [comment.content, names]);

  return (
    <div class="thread pending" data-thread={thread.id}>
      <header class="th">
        <span class="th-lead">
          <Icon name="issueDraft" />
        </span>
        <b class="th-state">Draft</b>
        <span class="th-place">
          {place && `${place} · `}Only you can see it until you submit your review
        </span>
        <span class="thread-tools">
          {onRevise && !editing && (
            <button class="ghost tool" title="Edit this draft comment" aria-label="Edit this draft comment" onClick={() => setEditing(true)}>
              <Icon name="pencil" />
            </button>
          )}
          <button
            class="ghost tool"
            title="Delete this draft comment"
            aria-label="Delete this draft comment"
            onClick={(event) => {
              if (!event.isTrusted) return;
              deleteDraft(draftKey);
              onDiscard?.();
            }}
          >
            <Icon name="trash" />
          </button>
        </span>
      </header>
      <article class="cmt">
        <span class="cmt-rail" />
        <div class="cmt-main">
          {editing && onRevise ? (
            <MarkdownEditor
              placeholder="Edit comment"
              submitLabel="Save"
              autoFocus
              draftKey={draftKey}
              initialText={initial.text}
              initialPeople={initial.people}
              mentions={names}
              anchor={anchor}
              language={language}
              onUpload={onUpload}
              onSearchPeople={onSearchPeople}
              onSubmit={async (content, mentions) => {
                onRevise(content, mentions);
                setEditing(false);
              }}
              onCancel={() => setEditing(false)}
            />
          ) : (
            <Markdown source={comment.content} mentions={names} language={language} anchor={anchor} />
          )}
        </div>
      </article>
    </div>
  );
}

function DraftReply({ item, anchor, language, draftScope, onUpload, onSearchPeople, onDiscardReply, onReviseReply }: ThreadViewProps & { item: PendingComment }) {
  const names = useMentionNames(item.mentions);
  const draftKey = `${draftScope}|pending:${item.id}`;
  const [editing, setEditing] = useState(() => !!onReviseReply && !!getDraft(draftKey));
  const initial = useMemo(() => decodeMentions(item.content, names), [item.content, names]);

  return (
    <article class="cmt draft" data-draft={item.id}>
      <span class="cmt-rail">
        <span class="av">
          <Icon name="issueDraft" />
        </span>
      </span>
      <div class="cmt-main">
        <p class="who">
          <b>Draft reply</b>
          <span class="when">Only you can see it until you submit your review</span>
          <span class="cmt-actions">
            {onReviseReply && !editing && (
              <button class="ghost kept" title="Edit this draft reply" aria-label="Edit this draft reply" onClick={() => setEditing(true)}>
                <Icon name="pencil" />
              </button>
            )}
            <button
              class="ghost kept"
              title="Delete this draft reply"
              aria-label="Delete this draft reply"
              onClick={(event) => {
                if (!event.isTrusted) return;
                deleteDraft(draftKey);
                onDiscardReply?.(item.id);
              }}
            >
              <Icon name="trash" />
            </button>
          </span>
        </p>
        {editing && onReviseReply ? (
          <MarkdownEditor
            placeholder="Edit reply"
            submitLabel="Save"
            autoFocus
            draftKey={draftKey}
            initialText={initial.text}
            initialPeople={initial.people}
            mentions={names}
            anchor={anchor}
            language={language}
            onUpload={onUpload}
            onSearchPeople={onSearchPeople}
            onSubmit={async (content, mentions) => {
              onReviseReply(item.id, content, mentions);
              setEditing(false);
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <Markdown source={item.content} mentions={names} language={language} anchor={anchor} />
        )}
      </div>
    </article>
  );
}

function CopyLink({ link }: { link: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => setState('idle'), COPIED_MS);
    return () => clearTimeout(timer);
  }, [state]);

  return (
    <button
      class="ghost tool"
      title={state === 'copied' ? 'Link copied' : state === 'failed' ? 'Could not copy the link' : 'Copy link to this conversation'}
      aria-label="Copy link to this conversation"
      onClick={(event) => {
        if (!event.isTrusted) return;
        navigator.clipboard.writeText(link).then(
          () => setState('copied'),
          () => setState('failed'),
        );
      }}
    >
      <Icon name={state === 'copied' ? 'check' : 'link'} />
    </button>
  );
}

function WorkItemTypes({ load, onPick }: { load(): Promise<WorkItemType[]>; onPick(type: string): void }) {
  const [types, setTypes] = useState<WorkItemType[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    load().then(
      (list) => alive && setTypes(list),
      (e) => alive && setError(errorMessage(e)),
    );
    return () => {
      alive = false;
    };
  }, []);

  if (error) return <p class="menu-hint error">Could not load the work item types: {error}</p>;
  if (!types) return <p class="menu-hint">Loading…</p>;
  if (types.length === 0) return <p class="menu-hint">No work item type available.</p>;
  return (
    <>
      <p class="menu-title">New work item</p>
      {types.map((type) => (
        <button
          key={type.name}
          class="menu-item"
          onClick={(event) => {
            if (event.isTrusted) onPick(type.name);
          }}
        >
          <span class="type-mark" style={{ background: type.color || 'var(--muted)' }} />
          {type.name}
        </button>
      ))}
    </>
  );
}

function stillThere(box: HTMLElement): boolean {
  if (!hasFocusOrNone(box)) return false;
  const pane = box.closest('.files')?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth };
  return !outside(box.getBoundingClientRect(), pane);
}

function ThreadPlace({ thread, detached, source, link, folded }: { thread: Thread; detached: boolean; source?: ThreadSource; link: string; folded?: boolean }) {
  const place = threadPlace(thread, detached || !!source);
  if (!source) return place ? <span class="th-place">{place}</span> : null;
  if (!source.file) return folded ? null : <span class="th-place">General comment</span>;
  const name = (
    <>
      <b>{markHidden(source.file.name)}</b>
      <span>{place}</span>
    </>
  );
  if (folded) return <span class="th-file">{name}</span>;
  return (
    <a class="th-file" href={link} title="Open in Files" onClick={source.file.onOpen}>
      {name}
      <span class="th-folder">
        <bdi>{markHidden(source.file.folder)}</bdi>
      </span>
    </a>
  );
}

function Excerpt({ source, mentions }: { source: string; mentions: Record<string, string> }) {
  return <>{useMemo(() => excerpt(source, mentions), [source, mentions])}</>;
}

function PostedThread(props: ThreadViewProps) {
  const { thread, anchor, detached = false, source, language, draftScope, onUpload, onSearchPeople, onReply, onStatus, onReviewReply } = props;
  const resolved = isResolved(thread.status);
  const stateKey = (done: boolean) => `${draftScope}|${thread.id}|${done ? 'resolved' : 'active'}`;
  const openKey = stateKey(resolved);
  const replyKey = `${draftScope}|reply:${thread.id}`;
  const [open, setOpen] = useState(() => openThreads.get(openKey) ?? opensByDefault(thread));
  const [replying, setReplying] = useState(() => !!getDraft(replyKey));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const toggled = useRef(false);
  const focusReply = useRef(false);
  const names = useMentionNames(thread.mentions);
  const count = thread.comments.length;
  const place = <ThreadPlace thread={thread} detached={detached} source={source} link={props.link} folded={!open} />;

  const show = (next: boolean, focus = true) => {
    openThreads.set(openKey, next);
    toggled.current = focus;
    focusReply.current = focus;
    setOpen(next);
  };

  useEffect(() => {
    if (!toggled.current) return;
    toggled.current = false;
    if (!box.current?.matches(':focus-within')) toggle.current?.focus();
  }, [open]);

  // Before paint: `u` sends the event as soon as it finds the thread in the page.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const reveal = () => show(true, false);
    element.addEventListener(REVEAL_EVENT, reveal);
    return () => element.removeEventListener(REVEAL_EVENT, reveal);
  }, [open, openKey]);

  if (!open) {
    return (
      <div ref={box} class="thread folded" data-status={thread.status} data-thread={thread.id}>
        <button ref={toggle} class="th" aria-expanded={false} title="Show conversation" onClick={() => show(true)}>
          <span class="th-lead">
            <Icon name="chevronRight" />
          </span>
          <StatusMark status={thread.status} />
          <span class="th-state">{LABELS[thread.status]}</span>
          <span class="th-excerpt">
            <b>{thread.comments[0].author}</b> <Excerpt source={thread.comments[0].content} mentions={names} />
          </span>
          {place}
          <span class="th-count" title={`${count} ${count > 1 ? 'comments' : 'comment'}`}>
            <Icon name="comment" />
            {count}
          </span>
        </button>
      </div>
    );
  }

  const hasFocus = () => !!box.current?.matches(':focus-within');

  const changeStatus = async (status: ThreadStatus, focused = hasFocus()) => {
    const done = isResolved(status);
    setBusy(true);
    setError(null);
    try {
      await onStatus(status);
      if (done === resolved) return;
      const element = box.current;
      const keepOpen = !done || !!element?.querySelector('.editor, .suggestion-commit');
      openThreads.set(stateKey(done), keepOpen);
      if (keepOpen) return;
      toggled.current = focused && !!element && stillThere(element);
      setOpen(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const current = thread.status === 'unknown' ? 'active' : thread.status;

  return (
    <div ref={box} class="thread" data-status={thread.status} data-thread={thread.id}>
      <header class="th">
        <button ref={toggle} class="ghost th-lead" aria-expanded={true} aria-label="Hide conversation" title="Hide conversation" onClick={() => show(false)}>
          <Icon name="chevronDown" />
        </button>
        <Menu
          label={
            <>
              <StatusMark status={thread.status} />
              {LABELS[thread.status]}
            </>
          }
          title="Change the conversation status"
          buttonClass="ghost state"
          layer
        >
          {(close) =>
            CHOICES.map((choice) => (
              <button
                key={choice}
                class="menu-item"
                aria-pressed={current === choice}
                disabled={busy}
                onClick={(event) => {
                  if (!event.isTrusted) return;
                  close();
                  if (choice !== current) void changeStatus(choice);
                }}
              >
                <StatusMark status={choice} />
                {LABELS[choice]}
                <span class="menu-check">{current === choice && <Icon name="check" />}</span>
              </button>
            ))
          }
        </Menu>
        {place}
        <span class="thread-tools">
          {props.codeToggle && (
            <button class="ghost tool code-toggle" onClick={props.codeToggle.onToggle}>
              {props.codeToggle.label}
            </button>
          )}
          <CopyLink link={props.link} />
          <Menu icon="tasklist" title="Create a work item from this conversation" buttonClass="ghost tool" align="right" layer>
            {(close) => (
              <WorkItemTypes
                load={props.onWorkItemTypes}
                onPick={(type) => {
                  close();
                  props.onCreateWorkItem(
                    type,
                    thread.comments.map((comment) => ({ author: comment.author, text: decodeMentions(comment.content, names).text })),
                  );
                }}
              />
            )}
          </Menu>
        </span>
      </header>
      {props.code}
      {thread.comments.map((comment) => (
        <CommentItem key={comment.id} {...props} comment={comment} />
      ))}
      {thread.drafts?.map((item) => (
        <DraftReply key={item.id} {...props} item={item} />
      ))}
      <div class={`foot${replying ? ' replying' : ''}`}>
        {replying ? (
          <MarkdownEditor
            placeholder="Reply…"
            submitLabel={onReviewReply ? 'Add review comment' : 'Reply'}
            autoFocus={focusReply.current}
            draftKey={replyKey}
            anchor={anchor}
            language={language}
            onUpload={onUpload}
            onSearchPeople={onSearchPeople}
            mentions={names}
            onSubmit={async (content, mentions) => {
              if (onReviewReply) onReviewReply(content, mentions);
              else await onReply(content);
              setReplying(false);
            }}
            secondaryLabel={onReviewReply ? 'Add single comment' : resolved ? undefined : 'Reply and resolve'}
            onSecondary={async (content) => {
              const focused = hasFocus();
              await onReply(content);
              setReplying(false);
              if (!onReviewReply) void changeStatus('fixed', focused);
            }}
            onCancel={() => setReplying(false)}
          />
        ) : (
          <button
            class="reply-btn"
            onClick={() => {
              focusReply.current = true;
              setReplying(true);
            }}
          >
            Reply…
          </button>
        )}
        {!replying && (
          <button
            class="btn"
            disabled={busy}
            onClick={(event) => {
              if (event.isTrusted) void changeStatus(resolved ? 'active' : 'fixed');
            }}
          >
            {!resolved && <Icon name="check" />}
            {resolved ? 'Reactivate' : 'Resolve'}
          </button>
        )}
      </div>
      {error && <p class="error pad">{error}</p>}
    </div>
  );
}
