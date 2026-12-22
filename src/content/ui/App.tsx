import type { ComponentChildren } from 'preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { AdoError, MAX_PREFETCH_FILES, pullRequestState, viewedKey } from '../ado/api';
import { routeKey } from '../ado/route';
import type { Session } from '../ado/session';
import { diskCache, maintainDiskCache } from '../cache';
import { watchNativeNewChanges } from '../early';
import { failureCode, failureHint, type Failure } from '../model/failure';
import { hiddenViewedCount, pathsWith, searchedFiles, shownFiles, withForced, withHeld } from '../model/filters';
import { conversations, isResolved, keepUnchanged, openCounts } from '../model/threads';
import { buildTree } from '../model/tree';
import { viewedJump } from '../model/viewed';
import type {
  BuildIssue,
  BuildReport,
  CommentRange,
  Comparison,
  DiffStat,
  FileChange,
  Iteration,
  LineSpan,
  PendingComment,
  PendingReply,
  PrRoute,
  PullRequest,
  Thread,
  Vote,
} from '../model/types';
import { dedupeIssues, issuesByPath } from '../model/build';
import { isGenerated } from '../model/generated';
import type { DiffModel } from '../model/diff';
import { initialComparison, lineLink, spanLabel } from '../model/links';
import { findMatches, normalizeQuery, stepMatch } from '../model/search';
import { loadPending, MAX_PENDING, removePending, storePending, watchPending } from '../review';
import { loadReviewed, storeReviewed, type Reviewed } from '../reviewed';
import { BACKGROUND } from '../scheduler';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, tabSizeOf, watchSettings, type Settings } from '../settings';
import { errorMessage, extensionOf } from '../util';
import { PeopleContext, ScrollRoot, TabSize } from './context';
import { formatCount } from './Diffstat';
import { FileTree } from './FileTree';
import { FileView } from './FileView';
import { FindBar } from './FindBar';
import { Icon } from './icons';
import {
  commentOnLine,
  currentSection,
  fileSections,
  holdScroll,
  isEditable,
  MARGIN,
  markLine,
  nextUnresolved,
  scrollToElement,
  sectionOf,
  SHORTCUTS,
  startsOnScreen,
  stepChange,
  stepFile,
  threadsReady,
} from './shortcuts';
import { useCurrentUser, usePeople } from './people';
import { modelFor, statsFor } from './prepare';
import { clampWidth, Resizer } from './Resizer';
import { findThread, revealThread } from './ThreadView';
import { Toolbar, type ExtensionCount } from './Toolbar';

const NO_THREADS: Thread[] = [];
const NO_ISSUES: BuildIssue[] = [];
const BUILD_REFRESH_MS = 60_000;
const THREADS_REFRESH_MS = 60_000;
const UPDATE_CHECK_MS = 60_000;
const UPDATE_GAP_MS = 30_000;
const COMMIT_SETTLE_MS = 3000;
const TOAST_MS = 4000;
const MAX_FILES = 3000;

export interface LinkedLines extends LineSpan {
  path: string;
  scroll: number;
  copied?: boolean;
}

function escapeClearsHighlight(pane: HTMLElement, event: KeyboardEvent, target: EventTarget | null): boolean {
  const root = pane.getRootNode();
  const scope = root instanceof ShadowRoot ? root : document;
  if (event.defaultPrevented || scope.querySelector('.menu > .popover')) return false;
  const host = root instanceof ShadowRoot ? root.host : pane;
  return event.composedPath().includes(host) || target === document.body || target === document.documentElement;
}

export interface BuildState {
  state: 'failed' | 'running' | 'passed' | 'other';
  label: string;
  short: string;
  url: string;
  title: string;
}

function summarizeBuilds(report: BuildReport | null, source: string): BuildState | null {
  if (!report || report.builds.length === 0) return null;
  const issues = dedupeIssues(report.issues);
  const errors = issues.filter((issue) => issue.severity === 'error').length;
  const warnings = issues.length - errors;
  const failed = report.builds.find((item) => item.result === 'failed' || item.result === 'partiallySucceeded');
  const running = report.builds.find((item) => item.status === 'inProgress' || item.status === 'notStarted');
  const plural = (value: number, word: string) => `${value} ${word}${value > 1 ? 's' : ''}`;
  const count = (value: number, word: string) => (value ? ` · ${plural(value, word)}` : '');
  const other = !!source && report.builds.every((item) => item.source !== source);
  const suffix = other ? ' · other update' : '';
  const title = other ? 'The latest build ran on another update of this pull request. Open its results' : 'Open the build results';
  const summary = (state: BuildState['state'], label: string, short: string, url: string): BuildState => ({ state, label: `${label}${suffix}`, short, url, title });
  if (failed) return summary('failed', `Build failed${count(errors, 'error')}`, errors ? plural(errors, 'error') : 'Failed', failed.url);
  if (running) return summary('running', 'Build running', 'Running', running.url);
  if (report.builds.every((item) => item.result === 'succeeded')) {
    return summary('passed', `Build passed${count(warnings, 'warning')}`, warnings ? plural(warnings, 'warning') : 'Passed', report.builds[0].url);
  }
  const outcome = report.builds[0].result || report.builds[0].status;
  return summary('other', `Build ${outcome}`, outcome, report.builds[0].url);
}

interface Notice {
  kind: 'info' | 'error';
  text: string;
  action?: { label: string; run(): void };
  comparison?: Comparison;
}
const FIRST_FILES = 12;
const FILE_STEP = 12;
const STATS_FLUSH_MS = 120;

function pendingThread(item: PendingComment, index: number): Thread {
  const { range } = item;
  return {
    id: -1 - index,
    status: 'active',
    path: item.path,
    side: range?.side ?? 'file',
    line: range?.start.line ?? 0,
    startOffset: range?.start.offset ?? 0,
    endLine: range?.end.line ?? 0,
    endOffset: range?.end.offset ?? 0,
    comments: [
      { id: 1, parentId: 0, author: 'You', authorId: '', avatarUrl: null, content: item.content, date: new Date(item.created).toISOString(), likes: [], likedBy: [] },
    ],
    mentions: item.mentions,
    pendingId: item.id,
  };
}

interface AppProps {
  route: PrRoute;
  session: Session;
  theme: 'light' | 'dark';
  onExit(): void;
}

export function App({ route, session, theme, onExit }: AppProps) {
  const client = session.client;
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [pr, setPr] = useState<PullRequest | null>(null);
  const me = useCurrentUser(client);
  const [iterations, setIterations] = useState<Iteration[]>([]);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const comparisonRef = useRef(comparison);
  comparisonRef.current = comparison;
  const [files, setFiles] = useState<FileChange[] | null>(null);
  const filesRef = useRef(files);
  filesRef.current = files;
  const [stats, setStats] = useState<Map<string, DiffStat>>(() => new Map());
  const [threads, setThreads] = useState<Thread[]>([]);
  const [threadsState, setThreadsState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [viewed, setViewed] = useState<ReadonlySet<string>>(() => new Set());
  const [error, setError] = useState<Failure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [reload, setReload] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [undo, setUndo] = useState<{ text: string; run(): void } | null>(null);
  const [reviewed, setReviewed] = useState<Reviewed | null>(null);
  const [cast, setCast] = useState<number | null>(null);
  const jump = useRef<{ path: string; thread: number } | null>(null);
  const [pending, setPending] = useState<PendingComment[]>([]);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState('');
  const [needle, setNeedle] = useState('');
  const [searchModels, setSearchModels] = useState<Map<string, DiffModel | null>>(() => new Map());
  const [reveal, setReveal] = useState<{ path: string; index: number; tick: number } | null>(null);
  const findInput = useRef<HTMLInputElement>(null);
  const [buildReport, setBuildReport] = useState<BuildReport | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [query, setQuery] = useState('');
  const [pane, setPane] = useState<HTMLDivElement | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const cursor = useRef<HTMLElement | null>(null);
  const jumping = useRef<string | null>(null);
  const seeking = useRef(0);
  const [expandRequest, setExpandRequest] = useState<{ path: string; tick: number } | null>(() => (route.path ? { path: route.path, tick: 1 } : null));
  const [treeWidth, setTreeWidth] = useState(DEFAULT_SETTINGS.treeWidth);
  const [mounting, setMounting] = useState<{ files: FileChange[] | null; count: number }>({ files: null, count: FIRST_FILES });
  const pendingPath = useRef<string | null>(route.path);
  const previousThreads = useRef(new Map<string, Thread[]>());
  const held = useRef<{ comparison: Comparison | null; paths: ReadonlySet<string> } | null>(null);
  const mountCount = mounting.files === files ? mounting.count : FIRST_FILES;
  const [linked, setLinked] = useState<LinkedLines | null>(() => (route.path && route.line ? { path: route.path, ...route.line, scroll: 1 } : null));
  const [forcedPath, setForcedPath] = useState<string | null>(() => route.path);
  const [searchShown, setSearchShown] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef(0);
  const [fresh, setFresh] = useState<Iteration[] | null>(null);
  const latestRef = useRef(0);
  const dismissedRef = useRef(0);

  const showToast = useCallback((message: string) => {
    clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = window.setTimeout(() => setToast(null), TOAST_MS);
  }, []);

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const warn = useCallback((text: string) => setNotice({ kind: 'error', text }), []);
  const fail = useCallback((e: unknown) => setError({ message: errorMessage(e), status: e instanceof AdoError ? e.status : 0 }), []);

  const changeComparison = useCallback((next: Comparison) => {
    setLinked(null);
    setForcedPath(null);
    setSearchShown(null);
    setExpandRequest(null);
    setComparison(next);
  }, []);

  const changeQuery = useCallback((value: string) => {
    setForcedPath(null);
    setSearchShown(null);
    setQuery(value);
  }, []);

  useEffect(() => {
    void loadSettings().then((loaded) => {
      setSettings(loaded);
      setTreeWidth(clampWidth(loaded.treeWidth));
    });
  }, []);

  useEffect(() => watchSettings(setSettings), []);

  const settingsNow = useRef(settings);
  settingsNow.current = settings;

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((previous) => ({ ...previous, ...patch }));
    return saveSettings(patch);
  }, []);

  const changeSettings = useCallback(
    (patch: Partial<Settings>) => {
      if (patch.cache !== undefined) diskCache.setSetting(patch.cache);
      if (patch.hiddenExtensions !== undefined || patch.hideViewed !== undefined || patch.commentedOnly !== undefined) {
        setForcedPath(null);
        setSearchShown(null);
      }
      const saved = updateSettings(patch);
      if (patch.cache === false) void saved.then(() => diskCache.clear());
    },
    [updateSettings],
  );

  const prKey = routeKey(route);

  useEffect(() => {
    diskCache.setSetting(settings.cache);
    if (!settings.cache || !pr) return;
    void session.openCache().then((opened) => maintainDiskCache(prKey, pr.active, opened, pullRequestState));
  }, [settings.cache, pr, prKey, session]);

  useEffect(() => {
    let alive = true;
    Promise.all([session.pullRequest(), session.iterations()])
      .then(([pullRequest, list]) => {
        if (!alive) return;
        setPr(pullRequest);
        setIterations(list);
        setComparison(initialComparison(list, route.comparison));
      })
      .catch((e) => {
        if (alive) fail(e);
      });
    return () => {
      alive = false;
    };
  }, [session, attempt, fail]);

  useEffect(() => {
    let alive = true;
    setReviewed(null);
    void loadReviewed(prKey).then((found) => {
      if (alive) setReviewed(found);
    });
    return () => {
      alive = false;
    };
  }, [prKey]);

  const markReviewed = useCallback(() => {
    const at = comparisonRef.current;
    if (!at) return;
    void storeReviewed(prKey, at.target).then((stored) => {
      if (stored) setReviewed(stored);
    });
  }, [prKey]);

  const loadThreads = useCallback(
    (at: Comparison, alive: () => boolean) => {
      if (!alive()) return;
      setThreadsState('loading');
      session.threads(at).then(
        (list) => {
          if (!alive()) return;
          setThreads(list);
          setThreadsState('ready');
        },
        (e) => {
          if (!alive()) return;
          setThreadsState('failed');
          setNotice({
            kind: 'error',
            text: `Could not load comments: ${errorMessage(e)}`,
            comparison: at,
            action: {
              label: 'Retry',
              run: () => {
                setNotice(null);
                loadThreads(at, () => comparisonRef.current === at);
              },
            },
          });
        },
      );
    },
    [session],
  );

  useEffect(() => {
    if (!pr || !comparison) return;
    let alive = true;
    setFiles(null);
    setStats(new Map());
    setThreads([]);
    setError(null);
    setNotice((current) => (current?.comparison ? null : current));
    Promise.all([session.changes(comparison), session.viewed(pr).catch(() => new Set<string>())])
      .then(([list, seen]) => {
        if (!alive) return;
        setFiles(list.length > MAX_FILES ? list.slice(0, MAX_FILES) : list);
        setViewed(seen);
        if (list.length > MAX_FILES) {
          setNotice({
            kind: 'info',
            text: `Showing the first ${formatCount(MAX_FILES)} of ${formatCount(list.length)} files.`,
            action: { label: 'Open the ADO view', run: onExit },
          });
        }
      })
      .catch((e) => {
        if (alive) fail(e);
      });
    loadThreads(comparison, () => alive);
    return () => {
      alive = false;
    };
  }, [session, pr, comparison, reload, fail, loadThreads]);

  const retry = () => {
    setError(null);
    if (pr && comparison) setReload((value) => value + 1);
    else setAttempt((value) => value + 1);
  };

  const people = usePeople(threads, client);
  const { remember } = people;

  useEffect(() => {
    if (!files) return;
    let alive = true;
    let timer = 0;
    const pending = new Map<string, DiffStat>();
    const flush = () => {
      timer = 0;
      if (!alive || pending.size === 0) return;
      const batch = [...pending];
      pending.clear();
      setStats((previous) => new Map([...previous, ...batch]));
    };
    client.prefetch(files);
    files.forEach((file, rank) => {
      const before = file.originalObjectId ? client.peek(file.originalObjectId) : null;
      const after = file.objectId ? client.peek(file.objectId) : null;
      if (before === undefined || after === undefined) return;
      Promise.all([before, after])
        .then(([old, next]) => statsFor(old, next, { priority: () => BACKGROUND, rank, cancelled: () => !alive }))
        .then((stat) => {
          if (!alive || !stat) return;
          pending.set(file.path, stat);
          if (!timer) timer = window.setTimeout(flush, STATS_FLUSH_MS);
        })
        .catch(() => undefined);
    });
    return () => {
      alive = false;
      clearTimeout(timer);
      client.pause();
    };
  }, [files, client]);

  useEffect(() => {
    if (!files || mountCount >= files.length) return;
    const timer = setTimeout(() => {
      setMounting((previous) => ({ files, count: (previous.files === files ? previous.count : FIRST_FILES) + FILE_STEP }));
    }, 0);
    return () => clearTimeout(timer);
  }, [files, mountCount]);

  const ensureMounted = useCallback(
    (path: string) => {
      const index = files?.findIndex((file) => file.path === path) ?? -1;
      if (index < 0) return;
      setMounting((previous) => ({ files, count: Math.max(previous.files === files ? previous.count : FIRST_FILES, index + 1) }));
    },
    [files],
  );

  const isViewed = useCallback((file: FileChange) => viewed.has(viewedKey(file)), [viewed]);

  const pendingThreads = useMemo(
    () =>
      pending.flatMap((item, index) =>
        !item.reply && comparison && item.comparison.base === comparison.base && item.comparison.target === comparison.target ? [pendingThread(item, index)] : [],
      ),
    [pending, comparison],
  );

  const repliesByThread = useMemo(() => {
    const map = new Map<number, PendingComment[]>();
    for (const item of pending) {
      if (!item.reply) continue;
      const list = map.get(item.reply.thread);
      if (list) list.push(item);
      else map.set(item.reply.thread, [item]);
    }
    return map;
  }, [pending]);

  const threadsByPath = useMemo(() => {
    const map = new Map<string, Thread[]>();
    for (const posted of [...threads, ...pendingThreads]) {
      const drafts = repliesByThread.get(posted.id);
      const thread = drafts ? { ...posted, drafts } : posted;
      const list = map.get(thread.path);
      if (list) list.push(thread);
      else map.set(thread.path, [thread]);
    }
    for (const [path, list] of map) {
      const previous = previousThreads.current.get(path);
      if (previous && previous.length === list.length && previous.every((thread, i) => thread === list[i])) map.set(path, previous);
    }
    previousThreads.current = map;
    return map;
  }, [threads, pendingThreads, repliesByThread]);

  const commented = useMemo(() => new Set(threadsByPath.keys()), [threadsByPath]);
  const talk = useMemo(() => conversations((files ?? []).map((file) => file.path), threadsByPath), [files, threadsByPath]);
  const unresolved = useMemo(() => openCounts(talk.open), [talk]);
  const discussed = useMemo(() => pathsWith(threadsByPath, (thread) => !isResolved(thread.status)), [threadsByPath]);
  const kept = useMemo(() => {
    const previous = settings.commentedOnly && held.current?.comparison === comparison ? held.current.paths : null;
    const paths = previous ? withHeld(previous, discussed) : discussed;
    held.current = settings.commentedOnly ? { comparison, paths } : null;
    return paths;
  }, [settings.commentedOnly, comparison, discussed]);

  const matchingFiles = useMemo(() => {
    if (!files) return [];
    const needle = query.trim().toLowerCase();
    const hidden = new Set(settings.hiddenExtensions);
    return files.filter((file) => (!needle || file.path.toLowerCase().includes(needle)) && !hidden.has(extensionOf(file.path)));
  }, [files, query, settings.hiddenExtensions]);

  const fileRules = useMemo(
    () => ({ hideViewed: settings.hideViewed, commentedOnly: settings.commentedOnly, isViewed, commented: kept }),
    [settings.hideViewed, settings.commentedOnly, isViewed, kept],
  );
  const filteredFiles = useMemo(() => shownFiles(files ?? [], matchingFiles, fileRules, forcedPath), [files, matchingFiles, fileRules, forcedPath]);
  const visibleFiles = useMemo(() => withForced(files ?? [], filteredFiles, searchShown), [files, filteredFiles, searchShown]);
  const searchScope = useMemo(
    () => searchedFiles(matchingFiles, { commentedOnly: settings.commentedOnly, commented: kept }),
    [matchingFiles, settings.commentedOnly, kept],
  );
  const searchFiles = useMemo(() => withForced(files ?? [], searchScope, forcedPath), [files, searchScope, forcedPath]);
  const commentedCount = useMemo(() => (files ?? []).filter((file) => discussed.has(file.path)).length, [files, discussed]);
  const tabSize = tabSizeOf(settings);

  const visiblePaths = useMemo(() => new Set(visibleFiles.map((file) => file.path)), [visibleFiles]);
  const hiddenViewed = hiddenViewedCount(matchingFiles, fileRules, visiblePaths);
  const tree = useMemo(() => buildTree(visibleFiles), [visibleFiles]);
  const extensions = useMemo(() => {
    const counts = new Map<string, ExtensionCount>();
    for (const file of files ?? []) {
      const extension = extensionOf(file.path);
      const entry = counts.get(extension) ?? { extension, count: 0, viewed: 0 };
      entry.count++;
      if (isViewed(file)) entry.viewed++;
      counts.set(extension, entry);
    }
    return [...counts.values()].sort((a, b) => a.extension.localeCompare(b.extension));
  }, [files, isViewed]);

  const filtered = !!files && visibleFiles.length < files.length;
  const clearFilters = () => {
    setQuery('');
    updateSettings({ hiddenExtensions: [], hideViewed: false, commentedOnly: false });
  };

  const totals = useMemo(() => {
    let added = 0;
    let deleted = 0;
    for (const stat of stats.values()) {
      added += stat.added;
      deleted += stat.deleted;
    }
    return { added, deleted, partial: (files?.length ?? 0) > MAX_PREFETCH_FILES };
  }, [stats, files]);

  const viewedCount = files ? files.filter(isViewed).length : 0;

  const scrollToFile = useCallback(
    (path: string, discussion: number | null = null, hold = true) => {
      if (!pane) return;
      const find = () => [...pane.querySelectorAll<HTMLElement>('section.file')].find((section) => section.dataset.path === path) ?? null;
      let section = find();
      if (!section) return;
      pane.scrollTo({ top: section.offsetTop - 8 });
      cursor.current = section;
      if (!hold) return;
      let thread: HTMLElement | null = null;
      holdScroll(pane, () => {
        if (discussion && !thread?.isConnected) {
          thread = findThread(pane, discussion);
          if (thread) {
            revealThread(thread);
            cursor.current = thread;
          }
        }
        if (thread?.isConnected) return { element: thread, margin: MARGIN };
        if (!section?.isConnected) section = find();
        return section ? { element: section, margin: 8, waiting: discussion !== null } : null;
      });
    },
    [pane],
  );

  const selectFile = useCallback(
    (path: string) => {
      ensureMounted(path);
      setFocused(path);
      setExpandRequest((previous) => ({ path, tick: (previous?.tick ?? 0) + 1 }));
      requestAnimationFrame(() => scrollToFile(path));
    },
    [scrollToFile, ensureMounted],
  );

  useEffect(() => {
    if (!files || !pane || !pendingPath.current) return;
    const path = pendingPath.current;
    pendingPath.current = null;
    ensureMounted(path);
    requestAnimationFrame(() => scrollToFile(path, route.discussion, !route.line));
  }, [files, pane, scrollToFile, ensureMounted, route]);

  const linkedNow = useRef(linked);
  linkedNow.current = linked;
  const copyLink = useCallback(
    (file: FileChange, span: LineSpan) => {
      if (!comparison) return;
      const current = linkedNow.current;
      if (current?.copied && current.path === file.path && current.side === span.side && current.start === span.start && current.end === span.end) {
        setLinked(null);
        return;
      }
      setLinked({ path: file.path, ...span, scroll: 0, copied: true });
      navigator.clipboard.writeText(lineLink(route, comparison, file.path, span)).then(
        () => showToast(`Link to ${spanLabel(span)} copied. ${span.start === span.end ? 'Click the line number again or press Esc' : 'Press Esc'} to clear the highlight.`),
        (e) => warn(`Could not copy the link: ${errorMessage(e)}`),
      );
    },
    [comparison, route, showToast, warn],
  );

  const linkShown = useCallback(() => setLinked((previous) => (previous?.scroll ? { ...previous, scroll: 0 } : previous)), []);

  const toggleViewed = useCallback(
    (file: FileChange, value: boolean) => {
      if (!pr) return;
      const key = viewedKey(file);
      const apply = (on: boolean) =>
        setViewed((previous) => {
          const next = new Set(previous);
          if (on) next.add(key);
          else next.delete(key);
          return next;
        });
      apply(value);
      setForcedPath((path) => (path === file.path ? null : path));
      setSearchShown((path) => (path === file.path ? null : path));
      session.forget('viewed');
      client.setViewed(pr, [key], value).catch((e) => {
        apply(!value);
        warn(`Could not mark ${file.path} as ${value ? 'viewed' : 'not viewed'}: ${errorMessage(e)}`);
      });
    },
    [client, pr, session, warn],
  );

  const goToFile = useCallback(
    (path: string) => {
      ensureMounted(path);
      setFocused(path);
      jumping.current = path;
      requestAnimationFrame(() => {
        scrollToFile(path);
        if (jumping.current === path) jumping.current = null;
      });
    },
    [scrollToFile, ensureMounted],
  );

  const viewedFlow = useRef({ visibleFiles, isViewed });
  viewedFlow.current = { visibleFiles, isViewed };
  const markViewed = useCallback(
    (file: FileChange, value: boolean) => {
      const { visibleFiles: shown, isViewed: seen } = viewedFlow.current;
      toggleViewed(file, value);
      const target = viewedJump(shown, file.path, value, seen);
      if (target) goToFile(target.path);
      return !!target;
    },
    [toggleViewed, goToFile],
  );

  const threadEdits = useRef(0);
  const addThread = useCallback(
    (thread: Thread) => {
      threadEdits.current++;
      session.forget('threads');
      setThreads((previous) => [...previous.filter((item) => item.id !== thread.id), thread]);
    },
    [session],
  );
  const updateThread = useCallback(
    (id: number, update: (thread: Thread) => Thread) => {
      threadEdits.current++;
      session.forget('threads');
      setThreads((previous) => previous.map((item) => (item.id === id ? update(item) : item)).filter((item) => item.comments.length > 0));
    },
    [session],
  );

  const reloadThreadsRef = useRef<() => void>(() => undefined);
  const reloadThreads = useCallback(() => {
    const at = comparisonRef.current;
    if (!at) return;
    const edits = threadEdits.current;
    session.forget('threads');
    session.threads(at).then(
      (list) => {
        const now = comparisonRef.current;
        if (!now || now.base !== at.base || now.target !== at.target) return;
        if (edits !== threadEdits.current) reloadThreadsRef.current();
        else setThreads((previous) => keepUnchanged(previous, list));
      },
      () => undefined,
    );
  }, [session]);
  reloadThreadsRef.current = reloadThreads;

  const threadsLoaded = threadsState === 'ready';
  useEffect(() => {
    if (!threadsLoaded) return;
    let last = Date.now();
    const refresh = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < THREADS_REFRESH_MS) return;
      last = Date.now();
      reloadThreads();
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [threadsLoaded, comparison, reloadThreads]);

  useEffect(() => {
    let alive = true;
    let version = 0;
    const load = () => {
      const current = ++version;
      void loadPending(prKey).then((list) => {
        if (alive && current === version) setPending(list);
      });
    };
    setPending([]);
    load();
    const stop = watchPending(prKey, load);
    return () => {
      alive = false;
      stop();
    };
  }, [prKey]);

  const addPending = useCallback(
    (file: FileChange, at: Comparison, range: CommentRange | null, content: string, mentions: Record<string, string>, reply?: PendingReply) => {
      if (pendingRef.current.length >= MAX_PENDING) throw new Error(`A review holds at most ${MAX_PENDING} pending comments. Submit or discard some first.`);
      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const place = reply ? { range: null, reply } : { range };
      const item: PendingComment = { id, path: file.path, ...place, content, mentions, changeTrackingId: file.changeTrackingId, comparison: at, created: Date.now() };
      setPending((list) => [...list, item]);
      storePending(prKey, item).catch((e) => warn(`Could not keep the pending comment in this browser: ${errorMessage(e)}`));
    },
    [prKey, warn],
  );

  const editPending = useCallback(
    (id: string, content: string, mentions: Record<string, string>) => {
      const item = pendingRef.current.find((entry) => entry.id === id);
      if (!item) return;
      const next = { ...item, content, mentions };
      setPending((list) => list.map((entry) => (entry.id === id ? next : entry)));
      storePending(prKey, next).catch((e) => warn(`Could not keep the edited comment in this browser: ${errorMessage(e)}`));
    },
    [prKey, warn],
  );

  const openThread = useCallback(
    (path: string, thread: number) => {
      if (!settingsNow.current.showComments) void updateSettings({ showComments: true });
      setForcedPath(path);
      ensureMounted(path);
      setFocused(path);
      setExpandRequest((previous) => ({ path, tick: (previous?.tick ?? 0) + 1 }));
      requestAnimationFrame(() => scrollToFile(path, thread));
    },
    [ensureMounted, scrollToFile, updateSettings],
  );

  const openConversation = useCallback((thread: Thread) => openThread(thread.path, thread.id), [openThread]);

  const openPending = useCallback(
    (item: PendingComment) => {
      const thread = item.reply?.thread ?? -1 - pendingRef.current.findIndex((entry) => entry.id === item.id);
      const shown = comparisonRef.current;
      const written = !!shown && shown.base === item.comparison.base && shown.target === item.comparison.target;
      if (written || (item.reply && filesRef.current?.some((file) => file.path === item.path))) {
        openThread(item.path, thread);
        return;
      }
      jump.current = { path: item.path, thread };
      changeComparison(item.comparison);
      setForcedPath(item.path);
      setExpandRequest((previous) => ({ path: item.path, tick: (previous?.tick ?? 0) + 1 }));
    },
    [openThread, changeComparison],
  );

  useEffect(() => {
    if (!files || !pane || !jump.current) return;
    const { path, thread } = jump.current;
    jump.current = null;
    ensureMounted(path);
    setFocused(path);
    requestAnimationFrame(() => scrollToFile(path, thread));
  }, [files, pane, scrollToFile, ensureMounted]);

  const upload = useCallback((file: File) => client.uploadAttachment(file), [client]);
  const searchPeople = useCallback((query: string) => client.searchPeople(query), [client]);

  const restorePending = useCallback(
    (items: PendingComment[]) => {
      const ids = new Set(items.map((item) => item.id));
      setPending((list) => [...list.filter((entry) => !ids.has(entry.id)), ...items].sort((a, b) => a.created - b.created));
      for (const item of items) storePending(prKey, item).catch((e) => warn(`Could not keep the pending comment in this browser: ${errorMessage(e)}`));
    },
    [prKey, warn],
  );

  const dropPending = useCallback(
    (items: PendingComment[]) => {
      if (items.length === 0) return;
      const ids = new Set(items.map((item) => item.id));
      setPending((list) => list.filter((item) => !ids.has(item.id)));
      removePending(prKey, [...ids]).catch(() => undefined);
      setUndo({
        text: items.length > 1 ? `${items.length} pending comments deleted.` : 'Pending comment deleted.',
        run: () => {
          setUndo(null);
          restorePending(items);
        },
      });
    },
    [prKey, restorePending],
  );

  const discardPending = useCallback((id: string) => dropPending(pendingRef.current.filter((item) => item.id === id)), [dropPending]);

  const discardReview = useCallback(() => dropPending(pendingRef.current), [dropPending]);

  const postReviewComments = useCallback(
    async (progress: (done: number, total: number) => void) => {
      const queue = [...pendingRef.current];
      let done = 0;
      let elsewhere = false;
      for (const item of queue) {
        const { reply, range } = item;
        const comment = reply ? await client.reply(reply.thread, reply.parent, item.content) : null;
        const thread = reply
          ? null
          : range
            ? await client.createThread({ path: item.path, range, content: item.content, changeTrackingId: item.changeTrackingId, comparison: item.comparison })
            : await client.createFileThread(item.path, item.content, item.changeTrackingId, item.comparison);
        remember(item.mentions);
        setPending((list) => list.filter((entry) => entry.id !== item.id));
        await removePending(prKey, [item.id]).catch(() => undefined);
        const shown = comparisonRef.current;
        if (reply && comment) updateThread(reply.thread, (current) => ({ ...current, comments: [...current.comments.filter((entry) => entry.id !== comment.id), comment] }));
        else if (!shown || shown.base !== item.comparison.base || shown.target !== item.comparison.target) elsewhere = true;
        else if (thread) addThread(thread);
        progress(++done, queue.length);
      }
      if (elsewhere) reloadThreads();
    },
    [client, addThread, updateThread, remember, prKey, reloadThreads],
  );

  const postSummary = useCallback(
    async (content: string) => {
      await client.createGeneralThread(content);
      session.forget('threads');
    },
    [client, session],
  );

  const castVote = useCallback(
    async (value: Vote) => {
      await client.vote(value);
      setCast(value);
    },
    [client],
  );
  const vote = cast ?? (pr && me ? pr.votes[me] ?? 0 : 0);

  useEffect(() => {
    if (!pr) return;
    let alive = true;
    let last = 0;
    const load = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < BUILD_REFRESH_MS) return;
      last = Date.now();
      client.buildReport(pr.repoId).then(
        (report) => {
          if (alive) setBuildReport(report);
        },
        () => undefined,
      );
    };
    load();
    document.addEventListener('visibilitychange', load);
    window.addEventListener('focus', load);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', load);
      window.removeEventListener('focus', load);
    };
  }, [pr, client]);

  const latestIteration = iterations[iterations.length - 1]?.id;
  latestRef.current = latestIteration ?? 0;
  const checkUpdates = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!pr?.active) return;
    let alive = true;
    let last = Date.now();
    const check = (now = false) => {
      if (!now && (document.visibilityState !== 'visible' || Date.now() - last < UPDATE_GAP_MS)) return;
      last = Date.now();
      client.iterations().then(
        (list) => {
          const newest = list[list.length - 1]?.id ?? 0;
          if (alive && latestRef.current > 0 && newest > latestRef.current && newest > dismissedRef.current) setFresh(list);
        },
        () => undefined,
      );
    };
    checkUpdates.current = () => check(true);
    const poll = () => check();
    const timer = window.setInterval(poll, UPDATE_CHECK_MS);
    const unwatch = watchNativeNewChanges(() => check(true));
    document.addEventListener('visibilitychange', poll);
    window.addEventListener('focus', poll);
    return () => {
      alive = false;
      checkUpdates.current = null;
      unwatch();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
      window.removeEventListener('focus', poll);
    };
  }, [pr, client]);

  const freshCount = fresh ? fresh.filter((item) => item.id > (latestIteration ?? 0)).length : 0;

  const showFresh = (all: boolean) => {
    if (!fresh) return;
    const target = fresh[fresh.length - 1].id;
    const base = all ? 0 : latestIteration ?? 0;
    session.forget('iterations');
    setIterations(fresh);
    setFresh(null);
    changeComparison({ base, target });
  };

  const dismissFresh = () => {
    if (fresh) dismissedRef.current = fresh[fresh.length - 1].id;
    setFresh(null);
  };

  const checkAfterCommit = useCallback(() => {
    session.forget('iterations');
    setTimeout(() => checkUpdates.current?.(), COMMIT_SETTLE_MS);
  }, [session]);

  const latestSource = (iterations[iterations.length - 1]?.sourceCommit ?? '').toLowerCase();

  const issuesByFile = useMemo(() => {
    if (!buildReport || !files || !latestSource || comparison?.target !== latestIteration) return new Map<string, BuildIssue[]>();
    const current = new Set(buildReport.builds.filter((item) => item.source === latestSource).map((item) => item.id));
    return issuesByPath(
      dedupeIssues(buildReport.issues.filter((issue) => current.has(issue.build))),
      files.filter((file) => file.kind !== 'delete').map((file) => file.path),
    );
  }, [buildReport, files, comparison, latestIteration, latestSource]);

  const build = useMemo(() => summarizeBuilds(buildReport, latestSource), [buildReport, latestSource]);

  const position = () => (pane && startsOnScreen(pane, cursor.current) ? cursor.current : null);

  const moveTo = (element: HTMLElement, margin: number) => {
    if (!pane) return;
    scrollToElement(pane, element, margin);
    cursor.current = element;
    const path = sectionOf(element)?.dataset.path;
    if (path) setFocused(path);
  };

  const shortcut = (event: KeyboardEvent, target: EventTarget | null) => {
    if (!pane || !event.isTrusted || event.ctrlKey || event.metaKey || event.altKey || isEditable(target)) return;
    const key = event.key;
    if (key === 'Escape' && showShortcuts) setShowShortcuts(false);
    else if (key === 'Escape' && linked && escapeClearsHighlight(pane, event, target)) setLinked(null);
    else if (key === 'n' || key === 'p') {
      const section = stepFile(pane, key === 'n' ? 1 : -1, position());
      markLine(null);
      if (section) moveTo(section, 0);
    } else if (key === 'j' || key === 'k') {
      const from = position();
      const row = stepChange(pane, key === 'j' ? 1 : -1, from);
      const section = row ? null : key === 'j' ? stepFile(pane, 1, from) : null;
      if (row) moveTo(row, MARGIN);
      else if (section) moveTo(section, 0);
      markLine(row);
      if (row && target instanceof HTMLElement && target !== document.body) target.blur();
    } else if (key === 'Enter') {
      if ((target === document.body || target === document.documentElement) && commentOnLine(pane)) event.preventDefault();
    } else if (key === 'u') {
      markLine(null);
      nextUnresolvedConversation();
    } else if (key === 'v') {
      const landing = jumping.current;
      const section = (landing ? fileSections(pane).find((item) => item.dataset.path === landing) : null) ?? sectionOf(position()) ?? currentSection(pane);
      const file = files?.find((item) => item.path === section?.dataset.path);
      if (!section || !file) return;
      const next = stepFile(pane, 1, section);
      if (!markViewed(file, !isViewed(file))) {
        cursor.current = next ?? section;
        setFocused((next ?? section).dataset.path ?? null);
        if (next) {
          const path = next.dataset.path ?? null;
          jumping.current = path;
          requestAnimationFrame(() => {
            scrollToElement(pane, next, 0);
            if (jumping.current === path) jumping.current = null;
          });
        }
      }
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const nextUnresolvedConversation = () => {
    if (!pane) return;
    const from = position();
    const here = sectionOf(from) ?? currentSection(pane);
    const start = visibleFiles.findIndex((file) => file.path === here?.dataset.path);
    const target = visibleFiles.slice(start + 1).find((file) => (threadsByPath.get(file.path) ?? []).some((item) => !item.pendingId && !isResolved(item.status)))?.path;
    const hidden = !settingsNow.current.showComments;
    if (hidden) void updateSettings({ showComments: true });
    const run = ++seeking.current;
    let reached = false;
    const ready = async (path: string, reach: boolean) => {
      for (let attempt = 0; attempt < 40 && seeking.current === run; attempt++) {
        const section = fileSections(pane).find((item) => item.dataset.path === path);
        if (section && !(reach && section.classList.contains('closed')) && threadsReady(section)) return section;
        if (section && reach && attempt === 0) {
          reached = true;
          setFocused(path);
          scrollToFile(path);
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return null;
    };
    void (async () => {
      if (hidden) await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (here?.dataset.path) {
        if (!(await ready(here.dataset.path, false))) return;
        const thread = nextUnresolved(pane, undefined, from);
        if (thread && here.contains(thread)) {
          revealThread(thread);
          moveTo(thread, MARGIN);
          return;
        }
      }
      if (!target) return;
      ensureMounted(target);
      setExpandRequest((previous) => ({ path: target, tick: (previous?.tick ?? 0) + 1 }));
      const section = await ready(target, true);
      if (!section) return;
      const id = Number(nextUnresolved(pane, section)?.dataset.thread);
      setFocused(target);
      if (id) scrollToFile(target, id);
      else if (!reached) scrollToFile(target);
    })();
  };

  useEffect(() => {
    if (!pane) return;
    const pick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const section = sectionOf(target);
      cursor.current = section ? target?.closest<HTMLElement>('tr') ?? section : null;
      markLine(null);
    };
    pane.addEventListener('mousedown', pick);
    return () => pane.removeEventListener('mousedown', pick);
  }, [pane]);

  const shortcutHandler = useRef(shortcut);
  shortcutHandler.current = shortcut;

  useEffect(() => {
    if (!pane) return;
    const root = pane.getRootNode();
    const host = root instanceof ShadowRoot ? root.host : null;
    const inside = (event: Event) => shortcutHandler.current(event as KeyboardEvent, event.composedPath()[0] ?? null);
    const outside = (event: KeyboardEvent) => {
      const path = event.composedPath();
      if (host && path.includes(host)) return;
      shortcutHandler.current(event, path[0] ?? event.target);
    };
    root.addEventListener('keydown', inside);
    document.addEventListener('keydown', outside, true);
    return () => {
      root.removeEventListener('keydown', inside);
      document.removeEventListener('keydown', outside, true);
    };
  }, [pane]);

  const openFind = useCallback(() => {
    setFindOpen(true);
    requestAnimationFrame(() => {
      findInput.current?.focus();
      findInput.current?.select();
    });
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'f') return;
      const input = findInput.current;
      if (input && (input.getRootNode() as ShadowRoot | Document).activeElement === input) return;
      event.preventDefault();
      openFind();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [openFind]);

  useEffect(() => {
    const timer = setTimeout(() => setNeedle(findOpen ? normalizeQuery(findText) : ''), 200);
    return () => clearTimeout(timer);
  }, [findText, findOpen]);

  const searching = needle !== '';

  useEffect(() => {
    if (!searching || !files) return;
    let alive = true;
    let timer = 0;
    const found = new Map<string, DiffModel | null>();
    const flush = () => {
      timer = 0;
      if (!alive || found.size === 0) return;
      const batch = [...found];
      found.clear();
      setSearchModels((previous) => new Map([...previous, ...batch]));
    };
    const keep = (path: string, model: DiffModel | null) => {
      if (!alive) return;
      found.set(path, model);
      if (!timer) timer = window.setTimeout(flush, 150);
    };
    searchFiles.forEach((file, rank) => {
      Promise.all([file.originalObjectId ? client.blob(file.originalObjectId) : null, file.objectId ? client.blob(file.objectId) : null])
        .then(([before, after]) => modelFor(file, before, after, settings.hideWhitespace, { priority: () => BACKGROUND, rank, cancelled: () => !alive }))
        .then(
          (model) => keep(file.path, model),
          () => keep(file.path, null),
        );
    });
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [searching, files, searchFiles, client, settings.hideWhitespace]);

  useEffect(() => {
    if (!findOpen) setSearchModels(new Map());
  }, [findOpen]);

  const matches = useMemo(
    () =>
      findMatches(
        searchFiles.flatMap((file) => {
          const model = searchModels.get(file.path);
          return model ? [{ path: file.path, lines: model.lines, hidden: !visiblePaths.has(file.path) }] : [];
        }),
        needle,
      ),
    [searchFiles, searchModels, needle, visiblePaths],
  );
  const activeMatch = reveal ? matches.findIndex((match) => match.path === reveal.path && match.index === reveal.index) : -1;
  const current = activeMatch >= 0 ? matches[activeMatch] : null;
  const searchOrder = useMemo(() => new Map(searchFiles.map((file, rank) => [file.path, rank])), [searchFiles]);

  const goToMatch = (delta: 1 | -1) => {
    if (!matches.length || normalizeQuery(findText) !== needle) return;
    const match = matches[stepMatch(matches, reveal, delta, searchOrder)];
    if (!visiblePaths.has(match.path)) setSearchShown(match.path);
    ensureMounted(match.path);
    setReveal((previous) => ({ path: match.path, index: match.index, tick: (previous?.tick ?? 0) + 1 }));
  };

  const closeFind = () => {
    setFindOpen(false);
    setReveal(null);
  };

  const comparisonKey = comparison ? `${comparison.base}:${comparison.target}` : '';

  let content: ComponentChildren;
  if (error) {
    content = (
      <div class="blank failure" role="alert">
        <Icon name="alert" size={24} class="failure-icon" />
        <h2>Couldn't load this pull request</h2>
        <p>{failureHint(error.status)}</p>
        <div class="failure-actions">
          <button class="btn primary" onClick={retry}>
            Retry
          </button>
          <button class="btn" onClick={onExit}>
            Open the ADO view
          </button>
        </div>
        <p class="failure-code" title={error.message}>
          {failureCode(error)}
        </p>
      </div>
    );
  } else if (!files || !pr || !comparison) {
    content = (
      <div class="blank">
        <span class="spinner" aria-hidden="true" />
        Loading changes…
      </div>
    );
  } else {
    content = (
      <div class="layout">
        {settings.treeOpen && (
          <>
            <FileTree
              root={tree}
              query={query}
              onQuery={changeQuery}
              pane={pane}
              isViewed={isViewed}
              commented={commented}
              unresolved={unresolved}
              light={theme === 'light'}
              iconStyle={settings.iconStyle}
              width={treeWidth}
              mounted={mountCount}
              focused={focused}
              onSelect={selectFile}
            />
            <Resizer
              width={treeWidth}
              onResize={setTreeWidth}
              onCommit={(width) => {
                setTreeWidth(width);
                updateSettings({ treeWidth: width });
              }}
            />
          </>
        )}
        <div class="files" ref={setPane}>
          {findOpen && (
            <FindBar
              value={findText}
              count={matches.length}
              position={activeMatch + 1}
              searching={searching && searchModels.size < searchFiles.length}
              inputRef={findInput}
              onValue={(value) => {
                setFindText(value);
                setReveal(null);
              }}
              onNext={() => goToMatch(1)}
              onPrevious={() => goToMatch(-1)}
              onClose={closeFind}
            />
          )}
          <ScrollRoot.Provider value={pane}>
            {filtered && (
              <div class="filter-note" role="status">
                <span>
                  Showing {visibleFiles.length} of {files.length} files
                  {hiddenViewed > 0 && ` · ${hiddenViewed} viewed ${hiddenViewed > 1 ? 'files' : 'file'} hidden`}
                </span>
                <button class="link" onClick={clearFilters}>
                  Clear filters
                </button>
              </div>
            )}
            <div key="edge-start" class="files-edge" data-edge="start" aria-hidden="true" />
            {pane &&
              files.slice(0, mountCount).map((file, rank) => (
                <FileView
                  key={`${comparisonKey}|${file.path}`}
                  file={file}
                  rank={rank}
                  hidden={!visiblePaths.has(file.path)}
                  stat={stats.get(file.path)}
                  threads={threadsByPath.get(file.path) ?? NO_THREADS}
                  viewed={isViewed(file)}
                  split={settings.split}
                  wrap={settings.wrap}
                  hideWhitespace={settings.hideWhitespace}
                  showComments={settings.showComments}
                  client={client}
                  pr={pr}
                  route={route}
                  comparison={comparison}
                  session={session}
                  focused={focused === file.path}
                  expandTick={expandRequest?.path === file.path ? expandRequest.tick : 0}
                  onViewed={markViewed}
                  onThreadAdded={addThread}
                  onThreadUpdated={updateThread}
                  onCommitted={checkAfterCommit}
                  reviewing={pending.length > 0}
                  onReview={addPending}
                  onDiscardPending={discardPending}
                  onRevisePending={editPending}
                  query={needle}
                  reveal={reveal?.path === file.path ? reveal : null}
                  currentIndex={current?.path === file.path ? current.index : null}
                  issues={issuesByFile.get(file.path) ?? NO_ISSUES}
                  generated={settings.collapseGenerated && isGenerated(file.path)}
                  me={me}
                  linked={linked?.path === file.path ? linked : null}
                  onLink={copyLink}
                  onLinkShown={linkShown}
                />
              ))}
            <div key="edge-end" class="files-edge" data-edge="end" aria-hidden="true" />
            {visibleFiles.length === 0 && (
              <div class="blank">
                {files?.length === 0 ? (
                  comparison?.base === 0 && comparison.target === latestIteration ? (
                    'This pull request has no changed files.'
                  ) : (
                    'No files changed between the updates you are comparing.'
                  )
                ) : hiddenViewed > 0 ? (
                  <>
                    <span>
                      {hiddenViewed > 1
                        ? `The ${hiddenViewed} files matching your filters are all viewed, and viewed files are hidden.`
                        : 'The file matching your filters is viewed, and viewed files are hidden.'}
                    </span>
                    <button class="link" onClick={() => updateSettings({ hideViewed: false })}>
                      Show viewed files
                    </button>
                  </>
                ) : settings.commentedOnly && matchingFiles.length > 0 ? (
                  threadsState === 'loading' ? (
                    'Loading comments…'
                  ) : (
                    <>
                      <span>
                        {threadsState === 'failed'
                          ? 'The comments could not be loaded, so the files with unresolved comments cannot be shown.'
                          : 'None of the files matching your filters has unresolved comments.'}
                      </span>
                      <button class="link" onClick={() => updateSettings({ commentedOnly: false })}>
                        Show all files
                      </button>
                    </>
                  )
                ) : (
                  'No changed files match the current filters.'
                )}
              </div>
            )}
          </ScrollRoot.Provider>
        </div>
      </div>
    );
  }

  const view = (
    <div class="root" data-theme={theme}>
      <PeopleContext.Provider value={people}>
        <Toolbar
          iterations={iterations}
          comparison={comparison}
          onComparison={changeComparison}
          reviewed={reviewed}
          settings={settings}
          onSettings={changeSettings}
          prKey={prKey}
          extensions={extensions}
          viewedCount={viewedCount}
          commentedCount={commentedCount}
          fileCount={files && !error ? files.length : null}
          conversations={talk}
          threadsState={threadsState}
          onOpenThread={openConversation}
          added={totals.added}
          partial={totals.partial}
          pending={pending}
          vote={vote}
          onOpenPending={openPending}
          onEditPending={editPending}
          onDiscardPending={discardPending}
          onUpload={upload}
          onSearchPeople={searchPeople}
          onReviewed={markReviewed}
          onFind={openFind}
          onShortcuts={() => setShowShortcuts(true)}
          build={build}
          closed={pr?.closed ?? null}
          onPostReviewComments={postReviewComments}
          onPostSummary={postSummary}
          onVote={castVote}
          onDiscardReview={discardReview}
          undo={undo}
          deleted={totals.deleted}
          onExit={onExit}
        />
        {showShortcuts && (
          <div class="shortcuts" role="dialog" aria-label="Keyboard shortcuts">
            <p class="menu-title">Keyboard shortcuts</p>
            {SHORTCUTS.map(([keys, label]) => (
              <div class="shortcut-row" key={keys}>
                <kbd>{keys}</kbd>
                <span>{label}</span>
              </div>
            ))}
            <button class="btn" onClick={() => setShowShortcuts(false)}>
              Close
            </button>
          </div>
        )}
        {notice && (
          <div class={`flash is-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
            <Icon name={notice.kind === 'error' ? 'alert' : 'info'} />
            <span>{notice.text}</span>
            {notice.action && (
              <button class="link" onClick={notice.action.run}>
                {notice.action.label}
              </button>
            )}
            <button class="link" onClick={() => setNotice(null)}>
              Dismiss
            </button>
          </div>
        )}
        {undo && (
          <div class="flash is-info" role="status">
            <Icon name="info" />
            <span>{undo.text}</span>
            <button
              class="link"
              onClick={(event) => {
                if (event.isTrusted) undo.run();
              }}
            >
              Undo
            </button>
            <button class="link" onClick={() => setUndo(null)}>
              Dismiss
            </button>
          </div>
        )}
        {freshCount > 0 && (
          <div class="update-banner" role="status">
            <span>
              {freshCount > 1 ? `${freshCount} new updates were pushed` : `Update ${fresh?.[fresh.length - 1]?.id} was pushed`} since this page was loaded.
            </span>
            <button class="btn primary" onClick={() => showFresh(false)}>
              View new changes
            </button>
            <button class="btn" onClick={() => showFresh(true)}>
              View all changes
            </button>
            <button class="link" onClick={dismissFresh}>
              Dismiss
            </button>
          </div>
        )}
        {content}
        {toast && (
          <div class="toast" role="status">
            {toast}
          </div>
        )}
      </PeopleContext.Provider>
    </div>
  );

  return <TabSize.Provider value={tabSize}>{view}</TabSize.Provider>;
}
