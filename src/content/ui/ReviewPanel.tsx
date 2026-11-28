import { useState } from 'preact/hooks';
import type { PullRequest, Vote } from '../model/types';
import { errorMessage } from '../util';

interface ReviewPanelProps {
  count: number;
  closed: PullRequest['closed'];
  onPostComments(progress: (done: number, total: number) => void): Promise<void>;
  onPostSummary(content: string): Promise<void>;
  onVote(vote: Vote): Promise<void>;
  onDiscard(): void;
}

type Step = 'comments' | 'summary' | 'vote';

const FAILURES: Record<Step, string> = {
  comments: 'Comment not posted',
  summary: 'Summary not posted',
  vote: 'Vote not recorded',
};

const CHOICES: Array<{ value: Vote | null; label: string }> = [
  { value: null, label: 'Comment' },
  { value: 10, label: 'Approve' },
  { value: 5, label: 'Approve with suggestions' },
  { value: -5, label: 'Wait for author' },
  { value: -10, label: 'Reject' },
];

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

export function ReviewPanel(p: ReviewPanelProps) {
  const [summary, setSummary] = useState('');
  const [vote, setVote] = useState<Vote | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const voting = vote !== null && !p.closed;
  const empty = p.count === 0 && !summary.trim() && !voting;

  const submit = async () => {
    setBusy(true);
    setError(null);
    setStatus(null);
    let step: Step = 'comments';
    let posted = 0;
    let summarized = false;
    try {
      if (p.count > 0) {
        await p.onPostComments((done, total) => {
          posted = done;
          setStatus(`Posting comments ${done}/${total}…`);
        });
      }
      const content = summary.trim();
      if (content) {
        step = 'summary';
        setStatus('Posting the summary…');
        await p.onPostSummary(content);
        summarized = true;
        setSummary('');
      }
      if (voting && vote !== null) {
        step = 'vote';
        setStatus('Recording the vote…');
        await p.onVote(vote);
        setVote(null);
      }
      setStatus('Review submitted.');
    } catch (e) {
      const done = [posted > 0 ? `${plural(posted, 'comment')} posted` : '', summarized ? 'summary posted' : ''].filter(Boolean).join(', ');
      setStatus(done ? `${done.charAt(0).toUpperCase()}${done.slice(1)}.` : null);
      setError(`${FAILURES[step]}: ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="review-panel">
      <p class="menu-title">Finish your review</p>
      <textarea placeholder="Leave a comment" rows={4} value={summary} disabled={busy} onInput={(e) => setSummary(e.currentTarget.value)} />
      {p.closed ? (
        <p class="muted">This pull request is {p.closed}: comments can still be posted, votes cannot.</p>
      ) : (
        <div class="votes" role="radiogroup" aria-label="Vote">
          {CHOICES.map((choice) => (
            <label key={choice.label} class="menu-item">
              <input type="radio" name="review-vote" checked={vote === choice.value} disabled={busy} onChange={() => setVote(choice.value)} />
              {choice.label}
            </label>
          ))}
        </div>
      )}
      <p class="muted">{plural(p.count, 'pending comment')}</p>
      <div class="review-actions">
        {p.count > 0 && (
          <button
            class="btn"
            disabled={busy}
            onClick={(event) => {
              if (event.isTrusted && window.confirm('Delete all pending comments of this review?')) p.onDiscard();
            }}
          >
            Discard
          </button>
        )}
        <button
          class="btn primary"
          disabled={busy || empty}
          onClick={(event) => {
            if (event.isTrusted) void submit();
          }}
        >
          {busy ? 'Submitting…' : 'Submit review'}
        </button>
      </div>
      {status && <p class="muted">{status}</p>}
      {error && <p class="error">{error}</p>}
    </div>
  );
}
