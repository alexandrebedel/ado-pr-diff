import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { AppliedSuggestion } from '../ado/suggestions';
import type { SuggestionVersions } from '../ado/versions';
import { errorMessage } from '../util';
import { markHidden } from './tokens';

export interface SuggestionActions {
  branch: string;
  message: string;
  start: number;
  count: number;
  compare(): Promise<SuggestionVersions | null>;
  commit(before: string[], after: string[], message: string): Promise<AppliedSuggestion>;
}

export type Attempt = { kind: 'editing'; message: string; error: string | null } | { kind: 'committing'; message: string } | AppliedSuggestion;

const attempts = new Map<string, Attempt>();
const watchers = new Map<string, Set<() => void>>();

function setAttempt(key: string, attempt: Attempt | null) {
  if (attempt) attempts.set(key, attempt);
  else attempts.delete(key);
  for (const notify of watchers.get(key) ?? []) notify();
}

export function useAttempt(key: string): [Attempt | null, (attempt: Attempt | null) => void] {
  const [, refresh] = useState(0);

  useLayoutEffect(() => {
    const notify = () => refresh((count) => count + 1);
    const known = watchers.get(key) ?? new Set();
    watchers.set(key, known.add(notify));
    return () => {
      known.delete(notify);
      if (known.size === 0 && watchers.get(key) === known) watchers.delete(key);
    };
  }, [key]);

  return [attempts.get(key) ?? null, (attempt) => setAttempt(key, attempt)];
}

interface CommitFormProps {
  actions: SuggestionActions;
  attempt: Extract<Attempt, { message: string }>;
  before: string[];
  after: string[];
  autoFocus: boolean;
  onAttempt(attempt: Attempt | null): void;
}

export function CommitForm({ actions, attempt, before, after, autoFocus, onAttempt }: CommitFormProps) {
  const input = useRef<HTMLInputElement>(null);
  const { message } = attempt;
  const busy = attempt.kind === 'committing';
  const error = attempt.kind === 'editing' ? attempt.error : null;

  useLayoutEffect(() => {
    if (!autoFocus) return;
    input.current?.focus();
    input.current?.select();
  }, []);

  const commit = async () => {
    if (busy || !message.trim()) return;
    onAttempt({ kind: 'committing', message });
    try {
      onAttempt(await actions.commit(before, after, message.trim()));
    } catch (e) {
      onAttempt({ kind: 'editing', message, error: errorMessage(e) });
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.isTrusted && !event.repeat) void commit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!busy) onAttempt(null);
    }
  };

  return (
    <div class="suggestion-commit" role="group" aria-label="Commit this change">
      <input
        ref={input}
        type="text"
        aria-label="Commit message"
        placeholder="Commit message"
        value={message}
        readOnly={busy}
        onInput={(event) => onAttempt({ kind: 'editing', message: event.currentTarget.value, error })}
        onKeyDown={onKeyDown}
      />
      <div class="suggestion-foot">
        <span class="suggestion-branch">
          Commits to <code title={actions.branch}>{markHidden(actions.branch)}</code>
        </span>
        <button class="btn" disabled={busy} onClick={() => onAttempt(null)}>
          Cancel
        </button>
        <button
          class="btn primary"
          disabled={busy || !message.trim()}
          onClick={(event) => {
            if (event.isTrusted) void commit();
          }}
        >
          {busy ? 'Committing…' : 'Commit change'}
        </button>
      </div>
      {error && (
        <div class="error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
