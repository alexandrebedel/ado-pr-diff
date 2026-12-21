import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import { rangeLabel, sameRange, sinceReview, toggleUpdate, type UpdateRange } from '../model/selection';
import type { Comparison, Iteration } from '../model/types';
import type { Reviewed } from '../reviewed';
import { formatDate, timeAgo } from '../util';
import { Menu } from './Menu';

interface UpdatesMenuProps {
  iterations: Iteration[];
  comparison: Comparison | null;
  reviewed: Reviewed | null;
  onComparison(comparison: Comparison): void;
}

export function UpdatesMenu({ iterations, comparison, reviewed, onComparison }: UpdatesMenuProps) {
  const anchor = useRef<number | null>(null);
  const last = iterations[iterations.length - 1]?.id ?? 1;
  const range: UpdateRange = comparison ? { from: comparison.base + 1, to: comparison.target } : { from: 1, to: last };
  const all = range.from <= 1 && range.to >= last;
  const unseen = sinceReview(last, reviewed?.update ?? null);
  const since = sameRange(range, unseen);

  const apply = (next: UpdateRange) => onComparison({ base: next.from - 1, target: next.to });

  const pick = (id: number, extend: boolean) => {
    const next = toggleUpdate(range, id, last, extend, anchor.current ?? (all ? null : range.from));
    if (!extend) anchor.current = id;
    apply(next);
  };

  const rows: ComponentChildren[] = [];
  for (const iteration of [...iterations].reverse()) {
    if (unseen && reviewed && iteration.id === reviewed.update) {
      rows.push(
        <p key="reviewed" class="reviewed-mark">
          <span title={formatDate(new Date(reviewed.at).toISOString())}>You reviewed up to here · {timeAgo(new Date(reviewed.at).toISOString())}</span>
        </p>,
      );
    }
    rows.push(
      <label
        key={iteration.id}
        class="menu-item update"
        onClick={(e) => {
          e.preventDefault();
          pick(iteration.id, e.shiftKey);
        }}
      >
        <input type="checkbox" checked={iteration.id >= range.from && iteration.id <= range.to} readOnly />
        <span class="update-main">
          <span class="update-head">
            <b>Update {iteration.id}</b>
            <span class="muted" title={formatDate(iteration.date)}>
              {timeAgo(iteration.date)}
            </span>
            {unseen && iteration.id >= unseen.from && <span class="tag new">New</span>}
          </span>
          {iteration.description && <span class="update-desc">{iteration.description}</span>}
        </span>
      </label>,
    );
  }

  return (
    <Menu label={since ? 'Since your last review' : rangeLabel(range, last)} title="Choose the updates to review" disabled={iterations.length === 0} wide>
      <p class="menu-title">Changes from</p>
      <label
        class="menu-item"
        onClick={(e) => {
          e.preventDefault();
          anchor.current = null;
          apply({ from: 1, to: last });
        }}
      >
        <input type="radio" checked={all} readOnly />
        All changes
        <span class="menu-count">
          {iterations.length} {iterations.length > 1 ? 'updates' : 'update'}
        </span>
      </label>
      {unseen && (
        <label
          class={`menu-item${since ? ' picked' : ''}`}
          onClick={(e) => {
            e.preventDefault();
            anchor.current = null;
            apply(unseen);
          }}
        >
          <input type="radio" checked={since} readOnly />
          Since your last review
          <span class="menu-count">{rangeLabel(unseen, last)}</span>
        </label>
      )}
      <hr />
      <p class="menu-hint above">Or pick updates. Shift + click selects a range.</p>
      {rows}
    </Menu>
  );
}
