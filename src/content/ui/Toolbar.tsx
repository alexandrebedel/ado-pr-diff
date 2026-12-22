import type { Conversations } from '../model/threads';
import type { Comparison, Iteration, PendingComment, Person, PullRequest, Thread, Vote } from '../model/types';
import type { Reviewed } from '../reviewed';
import { TAB_SIZES, tabSizeOf, type Settings } from '../settings';
import { CachePanel } from './CachePanel';
import type { BuildState } from './App';
import { ConversationsMenu } from './ConversationsMenu';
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
  reviewed: Reviewed | null;
  settings: Settings;
  onSettings(patch: Partial<Settings>): void;
  prKey: string;
  extensions: ExtensionCount[];
  viewedCount: number;
  commentedCount: number;
  fileCount: number | null;
  conversations: Conversations;
  threadsState: 'loading' | 'ready' | 'failed';
  onOpenThread(thread: Thread): void;
  added: number;
  deleted: number;
  partial: boolean;
  pending: PendingComment[];
  vote: number;
  onOpenPending(item: PendingComment): void;
  onEditPending(id: string, content: string, mentions: Record<string, string>): void;
  onDiscardPending(id: string): void;
  onUpload(file: File): Promise<string>;
  onSearchPeople(query: string): Promise<Person[]>;
  onReviewed(): void;
  onFind(): void;
  onShortcuts(): void;
  build: BuildState | null;
  closed: PullRequest['closed'];
  onPostReviewComments(progress: (done: number, total: number) => void): Promise<void>;
  onPostSummary(content: string): Promise<void>;
  onVote(vote: Vote): Promise<void>;
  onDiscardReview(): void;
  undo: { text: string; run(): void } | null;
  onExit(): void;
}

export function Toolbar(p: ToolbarProps) {
  const hidden = new Set(p.settings.hiddenExtensions);
  const filtering = hidden.size > 0 || p.settings.hideViewed || p.settings.commentedOnly;
  const pendingCount = p.pending.length;
  const lastUpdate = p.iterations[p.iterations.length - 1]?.id ?? 1;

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
      <UpdatesMenu iterations={p.iterations} comparison={p.comparison} reviewed={p.reviewed} onComparison={p.onComparison} />
      <Menu
        label={
          <>
            <Icon name="filter" class="narrow-3" />
            <span class="wide-3">File filter</span>
          </>
        }
        ariaLabel={filtering ? 'File filter, active' : 'File filter'}
        title="Filter the files"
        buttonClass="btn folds"
        active={filtering}
      >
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
          Only files with unresolved comments
          <span class="menu-count">{p.commentedCount}</span>
        </label>
      </Menu>
      <ConversationsMenu
        conversations={p.conversations}
        state={p.threadsState}
        showComments={p.settings.showComments}
        onShowComments={(showComments) => p.onSettings({ showComments })}
        onOpen={p.onOpenThread}
      />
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
        <div class="menu-row">
          <span>Tab size</span>
          <span class="segmented" role="group" aria-label="Tab size">
            {TAB_SIZES.map((value) => (
              <button
                key={value}
                class={value === tabSizeOf(p.settings) ? 'on' : ''}
                aria-pressed={value === tabSizeOf(p.settings)}
                onClick={() => p.onSettings({ tabSize: value })}
              >
                {value}
              </button>
            ))}
          </span>
        </div>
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
      {p.fileCount !== null && (
        <>
          <span class="viewed-count" title={`${formatCount(p.viewedCount)} of ${formatCount(p.fileCount)} files viewed`}>
            <b>{formatCount(p.viewedCount)}</b> / {formatCount(p.fileCount)}
            <span class="wide-2"> files viewed</span>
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
        </>
      )}
      {p.build && (
        <a class={`btn build-chip ${p.build.state}`} href={p.build.url} target="_blank" rel="noreferrer" title={p.build.title} aria-label={`${p.build.label}, opens the build results`}>
          <span class="build-dot" aria-hidden="true" />
          <span class="wide-1">{p.build.label}</span>
          <span class="narrow-1">{p.build.short}</span>
          <Icon name="linkExternal" size={12} class="wide-1" />
        </a>
      )}
      <button class="btn" title="Find in this pull request (Ctrl+F, twice for the browser search)" aria-label="Find in this pull request" onClick={p.onFind}>
        <Icon name="search" />
      </button>
      <span class="segmented view-switch" role="group" aria-label="View">
        <button class="on" aria-pressed="true" title="GitHub-style diff, the view shown now">
          GitHub
        </button>
        <button aria-pressed="false" title="Back to the Azure DevOps view" onClick={p.onExit}>
          ADO
        </button>
      </span>
      <Menu
        label={
          <>
            Review changes
            {pendingCount > 0 && <span class="counter">{pendingCount}</span>}
          </>
        }
        ariaLabel={pendingCount > 0 ? `Review changes, ${pendingCount} pending ${pendingCount > 1 ? 'comments' : 'comment'}` : 'Review changes'}
        buttonClass="btn primary"
        popoverClass="review"
        align="right"
      >
        {(close) => (
          <ReviewPanel
            prKey={p.prKey}
            pending={p.pending}
            comparison={p.comparison}
            lastUpdate={lastUpdate}
            closed={p.closed}
            vote={p.vote}
            onOpen={(item) => {
              close();
              p.onOpenPending(item);
            }}
            onEdit={p.onEditPending}
            onRemove={p.onDiscardPending}
            onUpload={p.onUpload}
            onSearchPeople={p.onSearchPeople}
            onPostComments={p.onPostReviewComments}
            onPostSummary={p.onPostSummary}
            onVote={p.onVote}
            onDiscard={p.onDiscardReview}
            undo={p.undo}
            onSubmitted={p.onReviewed}
          />
        )}
      </Menu>
    </div>
  );
}
