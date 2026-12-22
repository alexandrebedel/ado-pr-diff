import type { ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { nativeFileLink, scrollPane } from '../ado/feed';
import { routeKey } from '../ado/route';
import type { Session } from '../ado/session';
import { draftsReady } from '../drafts';
import { COVERED_ATTRIBUTE } from '../early';
import { languageFor } from '../model/highlight';
import { snippetOf } from '../model/snippet';
import { basename, dirname } from '../model/tree';
import type { PrRoute, PullRequest, Thread } from '../model/types';
import { DEFAULT_SETTINGS, loadSettings, tabSizeOf, watchSettings } from '../settings';
import { CodeSnippet } from './CodeSnippet';
import { PeopleContext, TabSize } from './context';
import { ErrorBoundary } from './ErrorBoundary';
import { useCurrentUser, usePeople } from './people';
import { useCodeSource, useLatestSource, type CodeState } from './codeSource';
import { threadActions } from './threadActions';
import { findThread, revealThread, ThreadView, type CodeToggle, type ThreadSource } from './ThreadView';
import { watchVisibility } from './visibility';

const REFRESH_DELAY_MS = 400;
const RETRY_DELAY_MS = 5000;
const RETRY_LIMIT_MS = 60_000;
const STICKY_TABS = 64;
const NO_THREADS: Thread[] = [];

export interface OverviewSlot {
  id: number;
  card: HTMLElement;
  host: HTMLElement;
  content: HTMLElement;
  signature: string;
}

interface OverviewProps {
  route: PrRoute;
  session: Session;
  theme: 'light' | 'dark';
  slots: OverviewSlot[];
  linked: number | null;
  onLinkFollowed(): void;
  onError(error: unknown): void;
}

interface BlockProps {
  slot: OverviewSlot;
  thread: Thread;
  route: PrRoute;
  session: Session;
  theme: 'light' | 'dark';
  me: string | null;
  pr: PullRequest | null;
  linked: boolean;
  onLinkFollowed(): void;
  onThreadUpdated(id: number, update: (thread: Thread) => Thread): void;
}

function Block({ slot, thread, route, session, theme, me, pr, linked, onLinkFollowed, onThreadUpdated }: BlockProps) {
  const { client } = session;
  const language = useMemo(() => (thread.path ? languageFor(thread.path) : null), [thread.path]);
  const [near, setNear] = useState(false);
  const [shown, setShown] = useState(false);
  const [original, setOriginal] = useState(false);
  const latest = useLatestSource(session, thread, language, near && shown);
  const current = !original && latest.kind === 'ready' ? latest : null;
  const waiting = !original && latest.kind === 'loading' ? latest : null;
  const written = useCodeSource(session, thread, language, near && shown && !current && !waiting);
  const code: CodeState = current ? { kind: 'ready', source: current.source } : waiting ?? written;
  const placed = useMemo(
    (): Thread => (current ? { ...thread, ...current.position, written: thread } : latest.kind === 'gone' ? { ...thread, outdated: true } : thread),
    [thread, current, latest],
  );
  const lines = code.kind === 'ready' ? code.source.model.lines : null;
  const snippet = useMemo(() => (lines ? snippetOf(lines, placed) : null), [lines, placed]);

  useLayoutEffect(() => {
    const owner = String(slot.id);
    slot.card.setAttribute(COVERED_ATTRIBUTE, owner);
    return () => {
      if (slot.card.getAttribute(COVERED_ATTRIBUTE) === owner) slot.card.removeAttribute(COVERED_ATTRIBUTE);
    };
  }, [slot.card]);

  useEffect(
    () =>
      watchVisibility(scrollPane(slot.host), slot.host, (zones) => {
        if (zones.near) setNear(true);
      }),
    [slot.host],
  );

  useEffect(() => {
    const element = linked ? findThread(slot.content, thread.id) : null;
    if (!element) return;
    onLinkFollowed();
    revealThread(element);
    requestAnimationFrame(() => {
      const { host } = slot;
      host.style.scrollMarginTop = `${STICKY_TABS}px`;
      host.scrollIntoView({ block: host.offsetHeight > scrollPane(host).clientHeight - STICKY_TABS ? 'start' : 'center' });
    });
  }, [linked, slot.host]);

  const onOpen = (event: MouseEvent) => {
    const native = nativeFileLink(slot.card);
    if (!native || !event.isTrusted || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    native.click();
  };

  const source: ThreadSource = {
    file: thread.path ? { name: basename(thread.path), folder: dirname(thread.path).replace(/^\/|\/$/g, ''), onOpen } : null,
  };
  const hasCode = !!thread.path && thread.side !== 'file';
  const view = original ? 'original' : 'latest';
  const codeToggle: CodeToggle | undefined = !hasCode
    ? undefined
    : latest.kind === 'ready'
      ? { label: original ? 'View latest diff' : 'View original diff', onToggle: () => setOriginal(!original) }
      : latest.kind === 'failed'
        ? {
            label: 'View latest diff',
            onToggle: () => {
              setOriginal(false);
              latest.retry();
            },
          }
        : undefined;

  return (
    <div class="root overview" data-theme={theme}>
      <ThreadView
        thread={placed}
        anchor={placed.side === 'right' ? snippet?.anchor ?? null : null}
        source={source}
        code={hasCode ? <CodeSnippet key={view} thread={placed} state={code} snippet={snippet} onShown={() => setShown(true)} /> : null}
        codeToggle={codeToggle}
        draftScope={routeKey(route)}
        language={language}
        onUpload={(file) => client.uploadAttachment(file)}
        onSearchPeople={(query) => client.searchPeople(query)}
        me={me}
        {...threadActions(placed, {
          session,
          route,
          pr,
          me,
          onCommitted: () => session.forget('iterations'),
          onThreadUpdated,
        })}
      />
    </div>
  );
}

function SlotContent({ slot, onError, children }: { slot: OverviewSlot; onError(error: unknown): void; children: ComponentChildren }) {
  return createPortal(
    <ErrorBoundary onError={onError} fallback={() => null}>
      {children}
    </ErrorBoundary>,
    slot.content,
  );
}

export function Overview({ route, session, theme, slots, linked, onLinkFollowed, onError }: OverviewProps) {
  const { client } = session;
  const me = useCurrentUser(client);
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [pr, setPr] = useState<PullRequest | null>(null);
  const [tabSize, setTabSize] = useState(DEFAULT_SETTINGS.tabSize);
  const people = usePeople(threads ?? NO_THREADS, client);
  const byId = useMemo(() => new Map((threads ?? NO_THREADS).map((thread) => [thread.id, thread])), [threads]);
  const requests = useRef(0);
  const edits = useRef(0);
  const seen = useRef(new Map<number, string>());
  const asked = useRef(new Set<number>());
  const refresh = useRef<ReturnType<typeof setTimeout> | 0>(0);

  const load = useCallback(async (): Promise<void> => {
    const request = ++requests.current;
    const edited = edits.current;
    try {
      const [list, details] = await Promise.all([client.conversations(), session.pullRequest(), draftsReady]);
      if (request !== requests.current) return;
      if (edited !== edits.current) return load();
      setPr(details);
      setThreads(list);
    } catch (error) {
      if (request === requests.current) throw error;
    }
  }, [session, client]);

  const refreshIn = useCallback(
    (delay: number) => {
      if (refresh.current) clearTimeout(refresh.current);
      refresh.current = setTimeout(() => {
        refresh.current = 0;
        session.forget('threads');
        void load().catch(() => refreshIn(Math.min(RETRY_LIMIT_MS, Math.max(RETRY_DELAY_MS, delay * 2))));
      }, delay);
    },
    [session, load],
  );

  useEffect(() => {
    let live = true;
    void loadSettings().then((settings) => {
      if (live) setTabSize(tabSizeOf(settings));
    });
    const stop = watchSettings((settings) => setTabSize(tabSizeOf(settings)));
    return () => {
      live = false;
      stop();
    };
  }, []);

  useEffect(() => {
    void load().catch((error) => {
      onError(error);
      refreshIn(RETRY_DELAY_MS);
    });
    return () => {
      requests.current++;
      if (refresh.current) clearTimeout(refresh.current);
    };
  }, [load, refreshIn]);

  useEffect(() => {
    let stale = false;
    for (const slot of slots) {
      const before = seen.current.get(slot.id);
      seen.current.set(slot.id, slot.signature);
      if (before !== undefined && before !== slot.signature) stale = true;
      if (!threads || byId.has(slot.id) || asked.current.has(slot.id)) continue;
      asked.current.add(slot.id);
      stale = true;
    }
    if (stale) refreshIn(REFRESH_DELAY_MS);
  }, [slots, threads, byId, refreshIn]);

  const onThreadUpdated = useCallback(
    (id: number, update: (thread: Thread) => Thread) => {
      edits.current++;
      session.forget('threads');
      setThreads((previous) => (previous ?? NO_THREADS).map((item) => (item.id === id ? update(item) : item)).filter((item) => item.comments.length > 0));
    },
    [session],
  );

  return (
    <PeopleContext.Provider value={people}>
      <TabSize.Provider value={tabSize}>
        {slots.map((slot) => {
          const thread = byId.get(slot.id);
          if (!thread) return null;
          return (
            <SlotContent key={slot.id} slot={slot} onError={onError}>
              <Block
                slot={slot}
                thread={thread}
                route={route}
                session={session}
                theme={theme}
                me={me}
                pr={pr}
                linked={linked === slot.id}
                onLinkFollowed={onLinkFollowed}
                onThreadUpdated={onThreadUpdated}
              />
            </SlotContent>
          );
        })}
      </TabSize.Provider>
    </PeopleContext.Provider>
  );
}
