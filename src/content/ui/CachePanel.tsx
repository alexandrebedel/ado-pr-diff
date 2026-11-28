import { useEffect, useState } from 'preact/hooks';
import type { CacheStats } from '../../cache/plan';
import { diskCache } from '../cache';
import { CACHE_DAYS } from '../settings';
import { formatBytes } from '../util';

interface CachePanelProps {
  prKey: string;
  days: number;
  onDays(days: number): void;
}

export function CachePanel({ prKey, days, onDays }: CachePanelProps) {
  const [stats, setStats] = useState<CacheStats | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = () => void diskCache.stats(prKey).then(setStats);

  useEffect(refresh, [prKey]);

  const clear = async () => {
    setBusy(true);
    await diskCache.clear();
    setBusy(false);
    refresh();
  };

  return (
    <>
      <div class="menu-row">
        <span>Delete unused files after</span>
        <span class="segmented" role="group" aria-label="Delete unused files after">
          {CACHE_DAYS.map((value) => (
            <button key={value} class={value === days ? 'on' : ''} aria-pressed={value === days} onClick={() => onDays(value)}>
              {value} days
            </button>
          ))}
        </span>
      </div>
      <p class="menu-hint">
        {stats
          ? `${formatBytes(stats.bytes)} · ${stats.files} ${stats.files === 1 ? 'file' : 'files'} · ${diskCache.hits()} loaded from the cache on this page`
          : 'Reading the cache…'}
      </p>
      {stats && stats.prFiles > 0 && (
        <p class="menu-hint">
          This pull request: {formatBytes(stats.prBytes)} · {stats.prFiles} {stats.prFiles === 1 ? 'file' : 'files'}
        </p>
      )}
      <button class="menu-item menu-action" disabled={busy || !stats?.files} onClick={(e) => {
          if (e.isTrusted) void clear();
        }}>
        Clear cache
      </button>
      <p class="menu-hint">Stored in this browser profile. Files of merged or abandoned pull requests are removed once a day.</p>
    </>
  );
}
