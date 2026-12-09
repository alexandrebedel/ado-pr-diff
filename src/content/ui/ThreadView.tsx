import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { getDraft } from '../drafts';
import { decodeMentions } from '../model/mentions';
import type { Anchor } from '../model/selection';
import type { Comment, Person, Thread, ThreadStatus } from '../model/types';
import type { WorkItemType } from '../model/workItems';
import { errorMessage, formatDate, timeAgo } from '../util';
import { useMentionNames } from './context';
import { Icon } from './icons';
import { Markdown } from './Markdown';
import { MarkdownEditor } from './MarkdownEditor';
import { Menu } from './Menu';

const RESOLVED: ThreadStatus[] = ['fixed', 'wontFix', 'closed', 'byDesign'];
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

interface ThreadViewProps {
  thread: Thread;
  anchor: Anchor | null;
  language: string | null;
  draftScope: string;
  onUpload(file: File): Promise<string>;
  onSearchPeople(query: string): Promise<Person[]>;
  onDiscard?(): void;
  onReply(content: string): Promise<void>;
  onStatus(status: ThreadStatus): Promise<void>;
  me: string | null;
  onEdit(commentId: number, content: string): Promise<void>;
  onDelete(commentId: number): Promise<void>;
  onLike(commentId: number, liked: boolean): Promise<void>;
  link: string;
  onWorkItemTypes(): Promise<WorkItemType[]>;
  onCreateWorkItem(type: string, comments: Array<{ author: string; text: string }>): void;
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
      <Avatar comment={comment} />
      <div class="cmt-main">
        <p class="who">
          <b>{comment.author}</b>
          <span class="when" title={formatDate(comment.date)}>
            {timeAgo(comment.date)}
          </span>
          <span class="cmt-actions">
            <button
              class={`ghost like${liked ? ' on' : ''}`}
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
          <Markdown source={comment.content} mentions={names} language={p.language} anchor={p.anchor} />
        )}
        {error && <p class="error">{error}</p>}
      </div>
    </article>
  );
}

export function ThreadView(props: ThreadViewProps) {
  const { thread, anchor, language, onDiscard } = props;
  const names = useMentionNames(thread.mentions);
  if (thread.pendingId) {
    return (
      <div class="thread pending">
        {thread.comments.map((comment) => (
          <article class="cmt" key={comment.id}>
            <div class="cmt-main">
              <p class="who">
                <b>{comment.author}</b>
                <span class="pending-badge">Pending</span>
              </p>
              <Markdown source={comment.content} mentions={names} language={language} anchor={anchor} />
            </div>
          </article>
        ))}
        <div class="foot">
          <span class="muted">Sent with your review.</span>
          <button
            class="btn"
            onClick={(event) => {
              if (event.isTrusted) onDiscard?.();
            }}
          >
            Delete
          </button>
        </div>
      </div>
    );
  }
  return <PostedThread {...props} />;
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

function PostedThread(props: ThreadViewProps) {
  const { thread, anchor, language, draftScope, onUpload, onSearchPeople, onReply, onStatus } = props;
  const resolved = RESOLVED.includes(thread.status);
  const openKey = `${draftScope}|${thread.id}|${resolved ? 'resolved' : 'active'}`;
  const [open, setOpen] = useState(() => openThreads.get(openKey) ?? !resolved);
  const [replying, setReplying] = useState(() => !!getDraft(`${draftScope}|reply:${thread.id}`));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const toggled = useRef(false);
  const focusReply = useRef(false);
  const names = useMentionNames(thread.mentions);
  const count = thread.comments.length;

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
        <button ref={toggle} class="fold-bar" aria-expanded={false} onClick={() => show(true)}>
          <Icon name="comment" />
          <span>
            {LABELS[thread.status]} conversation · {count} {count > 1 ? 'comments' : 'comment'}
          </span>
          <span class="link">Show</span>
        </button>
      </div>
    );
  }

  const changeStatus = async (status: ThreadStatus) => {
    setBusy(true);
    setError(null);
    try {
      await onStatus(status);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const current = thread.status === 'unknown' ? 'active' : thread.status;

  return (
    <div ref={box} class="thread" data-status={thread.status} data-thread={thread.id}>
      <div class="thread-bar">
        <Menu label={LABELS[thread.status]} title="Change the conversation status" buttonClass="ghost state">
          {(close) =>
            CHOICES.map((choice) => (
              <button
                key={choice}
                class="menu-item"
                role="menuitemradio"
                aria-checked={current === choice}
                disabled={busy}
                onClick={(event) => {
                  if (!event.isTrusted) return;
                  close();
                  if (choice !== current) void changeStatus(choice);
                }}
              >
                <span class="menu-check">{current === choice && <Icon name="check" />}</span>
                {LABELS[choice]}
              </button>
            ))
          }
        </Menu>
        <span class="thread-tools">
          <CopyLink link={props.link} />
          <Menu icon="tasklist" title="Create a work item from this conversation" buttonClass="ghost tool" align="right">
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
          <button ref={toggle} class="link" aria-expanded={true} onClick={() => show(false)}>
            Hide
          </button>
        </span>
      </div>
      {thread.comments.map((comment) => (
        <CommentItem key={comment.id} {...props} comment={comment} />
      ))}
      <div class={`foot${replying ? ' replying' : ''}`}>
        {replying ? (
          <MarkdownEditor
            placeholder="Reply…"
            submitLabel="Reply"
            autoFocus={focusReply.current}
            draftKey={`${draftScope}|reply:${thread.id}`}
            anchor={anchor}
            language={language}
            onUpload={onUpload}
            onSearchPeople={onSearchPeople}
            mentions={names}
            onSubmit={async (content) => {
              await onReply(content);
              setReplying(false);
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
        <button
          class="btn"
          disabled={busy}
          onClick={(event) => {
            if (event.isTrusted) void changeStatus(resolved ? 'active' : 'fixed');
          }}
        >
          {resolved ? 'Reactivate conversation' : 'Resolve conversation'}
        </button>
      </div>
      {error && <p class="error pad">{error}</p>}
    </div>
  );
}
