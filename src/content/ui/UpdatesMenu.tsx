import { useRef } from 'preact/hooks';
import { rangeLabel, toggleUpdate, type UpdateRange } from '../model/selection';
import type { Comparison, Iteration } from '../model/types';
import { formatDate, timeAgo } from '../util';
import { Menu } from './Menu';

interface UpdatesMenuProps {
  iterations: Iteration[];
  comparison: Comparison | null;
  onComparison(comparison: Comparison): void;
}

export function UpdatesMenu({ iterations, comparison, onComparison }: UpdatesMenuProps) {
  const anchor = useRef<number | null>(null);
  const last = iterations[iterations.length - 1]?.id ?? 1;
  const range: UpdateRange = comparison ? { from: comparison.base + 1, to: comparison.target } : { from: 1, to: last };
  const all = range.from <= 1 && range.to >= last;

  const apply = (next: UpdateRange) => onComparison({ base: next.from - 1, target: next.to });

  const pick = (id: number, extend: boolean) => {
    const next = toggleUpdate(range, id, last, extend, anchor.current ?? (all ? null : range.from));
    if (!extend) anchor.current = id;
    apply(next);
  };

  return (
    <Menu label={rangeLabel(range, last)} title="Choose the updates to review" wide>
      <p class="menu-title">Changes from</p>
      <label
        class="menu-item"
        onClick={(e) => {
          e.preventDefault();
          anchor.current = null;
          apply({ from: 1, to: last });
        }}
      >
        <input type="checkbox" checked={all} readOnly />
        All changes
        <span class="menu-count">
          {iterations.length} {iterations.length > 1 ? 'updates' : 'update'}
        </span>
      </label>
      <hr />
      {[...iterations].reverse().map((iteration) => (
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
            </span>
            {iteration.description && <span class="update-desc">{iteration.description}</span>}
          </span>
        </label>
      ))}
      <p class="menu-hint">Shift + click to select a range of updates.</p>
    </Menu>
  );
}
