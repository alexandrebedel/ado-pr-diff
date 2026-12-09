import type { Comparison, Iteration, PullRequest, Vote } from '../model/types';
import type { Settings } from '../settings';
import { CachePanel } from './CachePanel';
import type { BuildState } from './App';
import { ReviewPanel } from './ReviewPanel';
import { Blocks, formatCount } from './Diffstat';
import { Icon } from './icons';
import { Menu } from './Menu';
import { UpdatesMenu } from './UpdatesMenu';

export interface ExtensionCount {
  extension: string;
  count: number;
  viewed: number;
}

interface ToolbarProps {
  iterations: Iteration[];
  comparison: Comparison | null;
  onComparison(comparison: Comparison): void;
  settings: Settings;
  onSettings(patch: Partial<Settings>): void;
  prKey: string;
  extensions: ExtensionCount[];
  viewedCount: number;
  commentedCount: number;
  fileCount: number;
  added: number;
  deleted: number;
  partial: boolean;
  pendingCount: number;
  onFind(): void;
  onShortcuts(): void;
  build: BuildState | null;
  closed: PullRequest['closed'];
  onPostReviewComments(progress: (done: number, total: number) => void): Promise<void>;
  onPostSummary(content: string): Promise<void>;
  onVote(vote: Vote): Promise<void>;
  onDiscardReview(): void;
  onExit(): void;
}

export function Toolbar(p: ToolbarProps) {
  const hidden = new Set(p.settings.hiddenExtensions);

  const toggleExtension = (extension: string) => {
    const next = new Set(hidden);
    if (next.has(extension)) next.delete(extension);
    else next.add(extension);
    p.onSettings({ hiddenExtensions: [...next] });
  };

  return (
    <div class="toolbar" role="toolbar" aria-label="Diff options">
      <button
        class={`btn icon${p.settings.treeOpen ? ' on' : ''}`}
        title={p.settings.treeOpen ? 'Hide file tree' : 'Show file tree'}
        aria-pressed={p.settings.treeOpen}
        onClick={() => p.onSettings({ treeOpen: !p.settings.treeOpen })}
      >
        <Icon name="sidebar" />
      </button>
      <UpdatesMenu iterations={p.iterations} comparison={p.comparison} onComparison={p.onComparison} />
      <Menu label="File filter" active={hidden.size > 0 || p.settings.hideViewed || p.settings.commentedOnly}>
        <p class="menu-title">File extensions</p>
        {p.extensions.map(({ extension, count, viewed }) => (
          <label class="menu-item" key={extension}>
            <input type="checkbox" checked={!hidden.has(extension)} onChange={() => toggleExtension(extension)} />
            {extension}
            <span class="menu-count">
              {p.settings.hideViewed && viewed > 0 ? `${viewed === count ? 'all' : viewed} viewed · ` : ''}
              {count}
            </span>
          </label>
        ))}
        {hidden.size > 0 && (
          <button class="menu-item menu-action" onClick={() => p.onSettings({ hiddenExtensions: [] })}>
            Select all file types
          </button>
        )}
        <hr />
        <label class="menu-item">
          <input type="checkbox" checked={p.settings.hideViewed} onChange={(e) => p.onSettings({ hideViewed: e.currentTarget.checked })} />
          Hide viewed files
          <span class="menu-count">{p.viewedCount}</span>
        </label>
        <label class="menu-item">
          <input type="checkbox" checked={p.settings.commentedOnly} onChange={(e) => p.onSettings({ commentedOnly: e.currentTarget.checked })} />
          Only files with comments
          <span class="menu-count">{p.commentedCount}</span>
        </label>
      </Menu>
      <Menu label="Conversations" active={!p.settings.showComments}>
        <label class="menu-item">
          <input type="checkbox" checked={p.settings.showComments} onChange={(e) => p.onSettings({ showComments: e.currentTarget.checked })} />
          Show comments
        </label>
      </Menu>
      <Menu icon="gear" title="Diff view settings" wide>
        <p class="menu-title">Layout</p>
        <label class="menu-item">
          <input type="radio" name="layout" checked={!p.settings.split} onChange={() => p.onSettings({ split: false })} />
          Unified
        </label>
        <label class="menu-item">
          <input type="radio" name="layout" checked={p.settings.split} onChange={() => p.onSettings({ split: true })} />
          Split
        </label>
        <hr />
        <label class="menu-item">
          <input type="checkbox" checked={p.settings.hideWhitespace} onChange={(e) => p.onSettings({ hideWhitespace: e.currentTarget.checked })} />
          Hide whitespace
        </label>
        <label class="menu-item">
          <input type="checkbox" checked={p.settings.wrap} onChange={(e) => p.onSettings({ wrap: e.currentTarget.checked })} />
          Wrap long lines
        </label>
        <label class="menu-item">
          <input type="checkbox" checked={p.settings.collapseGenerated} onChange={(e) => p.onSettings({ collapseGenerated: e.currentTarget.checked })} />
          Collapse generated and lock files
        </label>
        <hr />
        <button class="menu-item menu-action" onClick={p.onShortcuts}>
          Keyboard shortcuts
        </button>
        <hr />
        <p class="menu-title">File icons</p>
        <label class="menu-item">
          <input type="radio" name="icons" checked={p.settings.iconStyle === 'material'} onChange={() => p.onSettings({ iconStyle: 'material' })} />
          Colored (Material)
        </label>
        <label class="menu-item">
          <input type="radio" name="icons" checked={p.settings.iconStyle === 'minimal'} onChange={() => p.onSettings({ iconStyle: 'minimal' })} />
          Minimal (GitHub)
        </label>
        <hr />
        <p class="menu-title">Cache</p>
        <label class="menu-item">
          <input
            type="checkbox"
            checked={p.settings.cache}
            onChange={(e) => {
              if (e.isTrusted) p.onSettings({ cache: e.currentTarget.checked });
              else e.currentTarget.checked = p.settings.cache;
            }}
          />
          Keep file contents on disk
        </label>
        {p.settings.cache && <CachePanel prKey={p.prKey} days={p.settings.cacheDays} onDays={(cacheDays) => p.onSettings({ cacheDays })} />}
      </Menu>
      <div class="spacer" />
      <span class="viewed-count">
        <b>{formatCount(p.viewedCount)}</b> / {formatCount(p.fileCount)} files viewed
      </span>
      <span
        class="diffstat"
        title={`${p.partial ? 'At least ' : ''}${formatCount(p.added)} additions, ${formatCount(p.deleted)} deletions${p.partial ? ' (only the first files are counted)' : ''}`}
      >
        {p.partial && <span class="partial">≥</span>}
        <span class="a">+{formatCount(p.added)}</span>
        <span class="d">−{formatCount(p.deleted)}</span>
        <Blocks added={p.added} deleted={p.deleted} />
      </span>
      {p.build && (
        <a class={`btn build-chip ${p.build.state}`} href={p.build.url} target="_blank" rel="noreferrer" title={p.build.title}>
          <span class="build-dot" aria-hidden="true" />
          {p.build.label}
        </a>
      )}
      <button class="btn" title="Find in this pull request (Ctrl+F, twice for the browser search)" aria-label="Find in this pull request" onClick={p.onFind}>
        <Icon name="search" />
      </button>
      <Menu label={p.pendingCount ? `Review changes (${p.pendingCount})` : 'Review changes'} active={p.pendingCount > 0} align="right" wide>
        <ReviewPanel
          count={p.pendingCount}
          closed={p.closed}
          onPostComments={p.onPostReviewComments}
          onPostSummary={p.onPostSummary}
          onVote={p.onVote}
          onDiscard={p.onDiscardReview}
        />
      </Menu>
      <button class="btn" title="Back to the Azure DevOps view" onClick={p.onExit}>
        ADO view
      </button>
    </div>
  );
}
