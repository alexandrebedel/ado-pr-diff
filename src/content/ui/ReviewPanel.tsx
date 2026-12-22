import { useMemo, useState } from 'preact/hooks';
import { deleteDraft, getDraft, setDraft } from '../drafts';
import { excerpt } from '../model/markdown';
import { decodeMentions } from '../model/mentions';
import { rangeLabel } from '../model/selection';
import { pendingPlace } from '../model/threads';
import { basename, dirname } from '../model/tree';
import type { Comparison, PendingComment, Person, PullRequest, Vote } from '../model/types';
import { errorMessage } from '../util';
import { useMentionNames } from './context';
import { Icon } from './icons';
import { MarkdownEditor } from './MarkdownEditor';
import { markHidden } from './tokens';

interface ReviewPanelProps {
  prKey: string;
  pending: PendingComment[];
  comparison: Comparison | null;
  lastUpdate: number;
  closed: PullRequest['closed'];
  vote: number;
  onOpen(item: PendingComment): void;
  onEdit(id: string, content: string, mentions: Record<string, string>): void;
  onRemove(id: string): void;
  onUpload(file: File): Promise<string>;
  onSearchPeople(query: string): Promise<Person[]>;
  onPostComments(progress: (done: number, total: number) => void): Promise<void>;
  onPostSummary(content: string): Promise<void>;
  onVote(vote: Vote): Promise<void>;
  onDiscard(): void;
  undo: { text: string; run(): void } | null;
  onSubmitted(): void;
}

type Step = 'comments' | 'summary' | 'vote';

const FAILURES: Record<Step, string> = {
  comments: 'Comment not posted',
  summary: 'Summary not posted',
  vote: 'Vote not recorded',
};

const CHOICES: Array<{ value: Vote | null; label: string; negative?: boolean }> = [
  { value: null, label: 'Comment' },
  { value: 10, label: 'Approve' },
  { value: 5, label: 'Approve with suggestions' },
  { value: -5, label: 'Wait for author', negative: true },
  { value: -10, label: 'Reject', negative: true },
];

const CAST: Record<number, string> = {
  10: 'approved',
  5: 'approved with suggestions',
  0: 'none',
  [-5]: 'waiting for author',
  [-10]: 'rejected',
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

export function storedVote(text: string | undefined): Vote | null {
  const value = Number(text);
  return value === 10 || value === 5 || value === -5 || value === -10 ? value : null;
}

interface PendingRowProps {
  item: PendingComment;
  draftKey: string;
  elsewhere: string | null;
  busy: boolean;
  onOpen(): void;
  onEdit(content: string, mentions: Record<string, string>): void;
  onRemove(): void;
  onSettle(): void;
  onUpload(file: File): Promise<string>;
  onSearchPeople(query: string): Promise<Person[]>;
}

function PendingRow({ item, draftKey, elsewhere, busy, onOpen, onEdit, onRemove, onSettle, onUpload, onSearchPeople }: PendingRowProps) {
  const [editing, setEditing] = useState(() => !!getDraft(draftKey));
  const close = () => {
    setEditing(false);
    onSettle();
  };
  const names = useMentionNames(item.mentions);
  const text = useMemo(() => excerpt(item.content, names), [item.content, names]);
  const initial = useMemo(() => decodeMentions(item.content, names), [item.content, names]);
  const folder = dirname(item.path).replace(/^\/|\/$/g, '');
  const continues = /\n\s*\n/.test(item.content.trim());

  return (
    <li class="pending-item">
      <div class="pending-head">
        <button class="pending-go" title="Go to this comment" onClick={onOpen}>
          <span class="pending-path" title={item.path.replace(/^\//, '')}>
            {folder && <span class="dir">{markHidden(folder)}</span>}
            {folder && <span class="slash">/</span>}
            <b>{markHidden(basename(item.path))}</b>
          </span>
          <span class="pending-line">· {pendingPlace(item)}</span>
        </button>
        {!editing && (
          <button class="ghost" title="Edit this pending comment" aria-label="Edit this pending comment" disabled={busy} onClick={() => setEditing(true)}>
            <Icon name="pencil" />
          </button>
        )}
        <button
          class="ghost"
          title="Delete this pending comment"
          aria-label="Delete this pending comment"
          disabled={busy}
          onClick={(event) => {
            if (!event.isTrusted) return;
            deleteDraft(draftKey);
            onSettle();
            onRemove();
          }}
        >
          <Icon name="trash" />
        </button>
      </div>
      {elsewhere && <span class="pending-elsewhere">written on {elsewhere}, not in this view</span>}
      {editing ? (
        <MarkdownEditor
          placeholder="Edit comment"
          submitLabel="Save"
          autoFocus
          draftKey={draftKey}
          initialText={initial.text}
          initialPeople={initial.people}
          mentions={names}
          onUpload={onUpload}
          onSearchPeople={onSearchPeople}
          onSubmit={async (content, mentions) => {
            onEdit(content, mentions);
            close();
          }}
          onCancel={close}
        />
      ) : (
        <button class="pending-text" title="Go to this comment" onClick={onOpen}>
          <span>
            {text}
            {continues && ' …'}
          </span>
        </button>
      )}
    </li>
  );
}

export function ReviewPanel(p: ReviewPanelProps) {
  const summaryKey = `${p.prKey}|review:summary`;
  const voteKey = `${p.prKey}|review:vote`;
  const editKey = (id: string) => `${p.prKey}|pending:${id}`;
  const [summary, setSummary] = useState({ content: '', uploading: false });
  const [editor, setEditor] = useState(0);
  const [vote, setVote] = useState<Vote | null>(() => storedVote(getDraft(voteKey)?.text));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unsaved, setUnsaved] = useState(0);
  const count = p.pending.length;
  const voting = vote !== null && !p.closed;
  const empty = count === 0 && !summary.content && !voting;
  const choice = CHOICES.find((item) => item.value === (voting ? vote : null)) ?? CHOICES[0];

  const pickVote = (value: Vote | null) => {
    setVote(value);
    if (value === null) deleteDraft(voteKey);
    else setDraft(voteKey, String(value), {});
  };

  const submit = async () => {
    const edited = p.pending.filter((item) => getDraft(editKey(item.id))).length;
    setUnsaved(edited);
    if (edited > 0) {
      setStatus(null);
      setError(null);
      return;
    }
    setBusy(true);
    setError(null);
    setStatus(null);
    let step: Step = 'comments';
    let posted = 0;
    let summarized = false;
    try {
      if (count > 0) {
        await p.onPostComments((done, total) => {
          posted = done;
          setStatus(`Posting comments ${done}/${total}…`);
        });
      }
      if (summary.content) {
        step = 'summary';
        setStatus('Posting the summary…');
        await p.onPostSummary(summary.content);
        summarized = true;
        deleteDraft(summaryKey);
        setEditor((value) => value + 1);
      }
      if (voting && vote !== null) {
        step = 'vote';
        setStatus('Recording the vote…');
        await p.onVote(vote);
        pickVote(null);
      }
      setStatus('Review submitted.');
      p.onSubmitted();
    } catch (e) {
      const done = [posted > 0 ? `${plural(posted, 'comment')} posted` : '', summarized ? 'summary posted' : ''].filter(Boolean).join(', ');
      setStatus(done ? `${done.charAt(0).toUpperCase()}${done.slice(1)}.` : null);
      setError(`${FAILURES[step]}: ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const shown = (item: PendingComment) =>
    !!item.reply || (!!p.comparison && item.comparison.base === p.comparison.base && item.comparison.target === p.comparison.target);

  const renderChoice = (item: (typeof CHOICES)[number]) => (
    <label key={item.label} class="menu-item">
      <input type="radio" name="review-vote" checked={vote === item.value} disabled={busy} onChange={() => pickVote(item.value)} />
      {item.label}
      {item.value === null && <span class="tag">no vote</span>}
    </label>
  );

  return (
    <div class="review-panel">
      <p class="menu-title">Finish your review</p>
      <MarkdownEditor
        key={editor}
        placeholder="Leave a comment"
        draftKey={summaryKey}
        disabled={busy}
        hint="Draft kept if this menu closes"
        onUpload={p.onUpload}
        onSearchPeople={p.onSearchPeople}
        onChange={(content, _mentions, uploading) => setSummary({ content, uploading })}
      />
      <p class="menu-title">
        Pending comments <span class="counter">{count}</span>
        {count > 0 && <span class="menu-note">· kept in this browser until you submit</span>}
      </p>
      {p.undo && (
        <p class="menu-hint pending-undo" role="status">
          {p.undo.text}
          <button
            class="link"
            disabled={busy}
            onClick={(event) => {
              if (event.isTrusted) p.undo?.run();
            }}
          >
            Undo
          </button>
        </p>
      )}
      {count === 0 ? (
        <p class="menu-hint">None yet. “Start a review” on a line keeps the comment here until you submit. Replies and file comments then join it.</p>
      ) : (
        <ul class="pending-list">
          {p.pending.map((item) => (
            <PendingRow
              key={item.id}
              item={item}
              draftKey={editKey(item.id)}
              elsewhere={shown(item) ? null : rangeLabel({ from: item.comparison.base + 1, to: item.comparison.target }, p.lastUpdate)}
              busy={busy}
              onOpen={() => p.onOpen(item)}
              onEdit={(content, mentions) => p.onEdit(item.id, content, mentions)}
              onRemove={() => p.onRemove(item.id)}
              onSettle={() => setUnsaved(0)}
              onUpload={p.onUpload}
              onSearchPeople={p.onSearchPeople}
            />
          ))}
        </ul>
      )}
      {p.closed ? (
        <p class="muted">This pull request is {p.closed}: comments can still be posted, votes cannot.</p>
      ) : (
        <>
          <p class="menu-title">
            Vote <span class="menu-note">your current vote: {CAST[p.vote] ?? 'none'}</span>
          </p>
          <div class="votes" role="radiogroup" aria-label="Vote">
            {CHOICES.filter((item) => !item.negative).map(renderChoice)}
            <hr />
            {CHOICES.filter((item) => item.negative).map(renderChoice)}
          </div>
        </>
      )}
      <div class="review-foot">
        {status && (
          <p class="muted" role="status">
            {status}
          </p>
        )}
        {unsaved > 0 && (
          <p class="error" role="alert">
            {unsaved > 1 ? `${unsaved} pending comments have unsaved changes. Save or cancel them, then submit.` : 'A pending comment has unsaved changes. Save or cancel it, then submit.'}
          </p>
        )}
        {error && (
          <p class="error" role="alert">
            {error}
          </p>
        )}
        <div class="review-actions">
          {count > 0 && (
            <button
              class="link danger"
              disabled={busy}
              onClick={(event) => {
                if (event.isTrusted && window.confirm(`Delete the ${plural(count, 'pending comment')} of this review?`)) p.onDiscard();
              }}
            >
              Discard {plural(count, 'comment')}…
            </button>
          )}
          <button
            class="btn primary"
            disabled={busy || empty || summary.uploading}
            onClick={(event) => {
              if (event.isTrusted) void submit();
            }}
          >
            {busy ? 'Submitting…' : `Submit · ${choice.label}`}
          </button>
        </div>
      </div>
    </div>
  );
}
