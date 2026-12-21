import type { Ref } from 'preact';
import { MAX_MATCHES } from '../model/search';
import { formatCount } from './Diffstat';
import { Icon } from './icons';

interface FindBarProps {
  value: string;
  count: number;
  position: number;
  searching: boolean;
  inputRef: Ref<HTMLInputElement>;
  onValue(value: string): void;
  onNext(): void;
  onPrevious(): void;
  onClose(): void;
}

function summary(p: FindBarProps): string {
  if (!p.value.trim()) return '';
  if (p.count === 0) return p.searching ? 'Searching…' : 'No results';
  const total = p.count >= MAX_MATCHES ? `${formatCount(MAX_MATCHES)}+` : formatCount(p.count);
  return p.position > 0 ? `${p.position} / ${total}` : `${total} results`;
}

export function FindBar(p: FindBarProps) {
  return (
    <div class="find-anchor">
      <div class="findbar" role="search">
        <input
          ref={p.inputRef}
          type="search"
          placeholder="Find in this pull request"
          aria-label="Find in this pull request"
          value={p.value}
          onInput={(event) => p.onValue(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              if (event.shiftKey) p.onPrevious();
              else p.onNext();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              p.onClose();
            }
          }}
        />
        <span class="find-count" aria-live="polite">
          {summary(p)}
        </span>
        <button class="ghost" aria-label="Previous result" title="Previous result (Shift+Enter)" disabled={p.count === 0} onClick={p.onPrevious}>
          <Icon name="chevronUp" />
        </button>
        <button class="ghost" aria-label="Next result" title="Next result (Enter)" disabled={p.count === 0} onClick={p.onNext}>
          <Icon name="chevronDown" />
        </button>
        <button class="ghost" aria-label="Close search" title="Close (Escape)" onClick={p.onClose}>
          <Icon name="x" />
        </button>
      </div>
    </div>
  );
}
