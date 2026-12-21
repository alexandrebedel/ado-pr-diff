import { useMemo, useState } from 'preact/hooks';
import { excerpt } from '../model/markdown';
import { threadLines, type Conversations } from '../model/threads';
import { basename } from '../model/tree';
import type { Thread } from '../model/types';
import { formatDate, timeAgo } from '../util';
import { useMentionNames } from './context';
import { Icon } from './icons';
import { Menu } from './Menu';
import { StatusMark } from './ThreadView';
import { markHidden } from './tokens';

const FIRST_RESOLVED = 5;

interface ConversationsMenuProps {
  conversations: Conversations;
  state: 'loading' | 'ready' | 'failed';
  showComments: boolean;
  onShowComments(value: boolean): void;
  onOpen(thread: Thread): void;
}

function ConversationRow({ thread, dated, onOpen }: { thread: Thread; dated: boolean; onOpen(): void }) {
  const names = useMentionNames(thread.mentions);
  const first = thread.comments[0];
  const last = thread.comments[thread.comments.length - 1];
  const text = useMemo(() => excerpt(first.content, names), [first.content, names]);
  const count = thread.comments.length;
  return (
    <button class="menu-item conversation" title={thread.path.replace(/^\//, '')} onClick={onOpen}>
      <StatusMark status={thread.status} />
      <span class="conversation-main">
        <span class="conversation-head">
          <b>{markHidden(basename(thread.path))}</b>
          <span class="muted" title={formatDate(last.date)}>
            {threadLines(thread)} · {count} {count > 1 ? 'comments' : 'comment'}
            {dated && ` · ${timeAgo(last.date)}`}
          </span>
        </span>
        <span class="conversation-text">
          <b>{first.author}</b> {text}
        </span>
      </span>
    </button>
  );
}

export function ConversationsMenu(p: ConversationsMenuProps) {
  const [all, setAll] = useState(false);
  const { open, resolved } = p.conversations;
  const shown = all ? resolved : resolved.slice(0, FIRST_RESOLVED);
  const more = resolved.length - shown.length;

  return (
    <Menu
      label={
        <>
          <Icon name="comment" class="narrow-3" />
          <span class="wide-3">Conversations</span>
          {open.length > 0 && <span class="counter">{open.length}</span>}
        </>
      }
      ariaLabel={open.length > 0 ? `Conversations, ${open.length} unresolved` : 'Conversations'}
      title="Conversations of these changes"
      buttonClass="btn folds"
      popoverClass="conversations"
      active={!p.showComments}
    >
      {(close) => (
        <>
          <label class="menu-item">
            <input type="checkbox" checked={p.showComments} onChange={(e) => p.onShowComments(e.currentTarget.checked)} />
            Show comments in the diff
          </label>
          <hr />
          {p.state === 'loading' && <p class="menu-hint">Loading conversations…</p>}
          {p.state === 'failed' && <p class="menu-hint">The conversations could not be loaded.</p>}
          {p.state === 'ready' && (
            <>
              <p class="menu-title">Unresolved · {open.length}</p>
              {open.length === 0 && <p class="menu-hint">No unresolved conversation in these changes.</p>}
              {open.map((thread) => (
                <ConversationRow
                  key={thread.id}
                  thread={thread}
                  dated
                  onOpen={() => {
                    close();
                    p.onOpen(thread);
                  }}
                />
              ))}
              {resolved.length > 0 && (
                <>
                  <hr />
                  <p class="menu-title">Resolved · {resolved.length}</p>
                  {shown.map((thread) => (
                    <ConversationRow
                      key={thread.id}
                      thread={thread}
                      dated={false}
                      onOpen={() => {
                        close();
                        p.onOpen(thread);
                      }}
                    />
                  ))}
                  {more > 0 && (
                    <button class="menu-item menu-action" onClick={() => setAll(true)}>
                      Show {more} more
                    </button>
                  )}
                </>
              )}
              {open.length > 0 && (
                <p class="menu-hint">
                  Press <kbd>u</kbd> to jump to the next unresolved conversation.
                </p>
              )}
            </>
          )}
        </>
      )}
    </Menu>
  );
}
