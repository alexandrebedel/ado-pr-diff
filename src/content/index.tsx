import { render } from 'preact';
import { nativeCards, nativeFilters } from './ado/feed';
import { parsePrRoute, routeKey } from './ado/route';
import { sessionFor, type Session } from './ado/session';
import { HOST_ATTRIBUTE, installEarlyStyle, NATIVE_SPLITTER, NATIVE_TOOLBAR, setMode, setView, THREAD_HOST } from './early';
import type { PrRoute } from './model/types';
import { loadEnabled, saveEnabled } from './settings';
import { App } from './ui/App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { Overview, type OverviewSlot } from './ui/Overview';
import css from './ui/styles.css';
import { errorMessage } from './util';

const STATUS_ATTRIBUTE = 'data-ado-pr-diff-status';
const SHADOW_MODE: ShadowRootMode = __DEV__ ? 'open' : 'closed';
const WAIT_LIMIT_MS = 8000;

interface Island {
  host: HTMLElement;
  slot: HTMLElement;
  look: string;
}

const waits = new Map<'splitter' | 'toolbar', { key: string; since: number }>();

let host: HTMLElement | null = null;
let mountPoint: HTMLElement | null = null;
let mountedKey = '';
let mounted: { route: PrRoute; session: Session; theme: 'light' | 'dark' } | null = null;
let enabled = true;
let overviewEnabled = true;
let overview: { key: string; root: HTMLElement; slots: OverviewSlot[]; look: string } | null = null;
let pill: Island | null = null;
let overviewSwitch: Island | null = null;
let followedLink = '';
let retired = false;
const stops: Array<() => void> = [];

function setStatus(value: string) {
  if (document.documentElement.getAttribute(STATUS_ATTRIBUTE) !== value) document.documentElement.setAttribute(STATUS_ATTRIBUTE, value);
}

function report(error: unknown) {
  if (!chrome.runtime?.id) {
    schedule();
    return;
  }
  setStatus(`error: ${errorMessage(error)}`);
  console.error('[ado-pr-diff]', error);
}

function detectTheme(): 'light' | 'dark' {
  const channels = getComputedStyle(document.body).backgroundColor.match(/\d+(\.\d+)?/g);
  if (!channels || channels.length < 3) return 'light';
  const [r, g, b] = channels.map(Number);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.45 ? 'dark' : 'light';
}

function attachStyles(shadow: ShadowRoot) {
  const style = document.createElement('style');
  style.textContent = css;
  shadow.appendChild(style);
}

function isolateKeys(root: ShadowRoot) {
  const stop = (event: Event) => {
    const target = event.composedPath()[0];
    if (target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) {
      event.stopPropagation();
    }
  };
  root.addEventListener('keydown', stop);
  root.addEventListener('keyup', stop);
  root.addEventListener('keypress', stop);
}

function unmount() {
  if (!host) return;
  const point = mountPoint;
  setView(false);
  host.remove();
  host = null;
  mountPoint = null;
  mountedKey = '';
  mounted = null;
  if (point) render(null, point);
}

function retire() {
  retired = true;
  for (const stop of stops.splice(0)) stop();
  removePill();
  removeOverview();
  removeOverviewSwitch();
  setMode(false);
  setStatus('retired');
  unmount();
}

function renderApp() {
  if (!mountPoint || !mounted) return;
  const theme = mounted.theme;
  render(
    <ErrorBoundary
      onError={report}
      fallback={() => (
        <div class="root" data-theme={theme}>
          <div class="blank">
            <span class="error-text">Better PR Diffs stopped after an error.</span>
            <button class="btn" onClick={disable}>
              ADO view
            </button>
          </div>
        </div>
      )}
    >
      <App route={mounted.route} session={mounted.session} theme={theme} onExit={disable} />
    </ErrorBoundary>,
    mountPoint,
  );
}

function refreshTheme() {
  if (!mounted) return;
  const theme = detectTheme();
  if (theme === mounted.theme) return;
  mounted = { ...mounted, theme };
  renderApp();
}

function mount(target: HTMLElement, route: PrRoute) {
  host = document.createElement('div');
  host.setAttribute(HOST_ATTRIBUTE, '');
  host.style.cssText = 'flex: 1 1 0px; min-height: 300px; position: relative; display: flex;';
  const shadow = host.attachShadow({ mode: SHADOW_MODE });
  attachStyles(shadow);
  isolateKeys(shadow);
  mountPoint = document.createElement('div');
  shadow.appendChild(mountPoint);
  target.appendChild(host);
  setView(true);
  mountedKey = routeKey(route);
  mounted = { route, session: sessionFor(route), theme: detectTheme() };
  renderApp();
  setStatus('mounted');
}

function createIsland(kind: string, flex = 'none'): Island {
  const element = document.createElement('div');
  element.setAttribute(HOST_ATTRIBUTE, kind);
  element.style.flex = flex;
  const shadow = element.attachShadow({ mode: SHADOW_MODE });
  attachStyles(shadow);
  isolateKeys(shadow);
  const slot = document.createElement('div');
  shadow.appendChild(slot);
  return { host: element, slot, look: '' };
}

function removeIsland(island: Island | null): null {
  if (island) {
    render(null, island.slot);
    island.host.remove();
  }
  return null;
}

function removePill() {
  pill = removeIsland(pill);
}

function removeOverviewSwitch() {
  overviewSwitch = removeIsland(overviewSwitch);
}

function showOverviewSwitch() {
  const filters = nativeFilters();
  if (!filters) {
    removeOverviewSwitch();
    return;
  }
  overviewSwitch ??= createIsland('switch');
  const theme = detectTheme();
  const look = `${theme} ${overviewEnabled}`;
  if (overviewSwitch.look !== look) {
    overviewSwitch.look = look;
    render(
      <div class="root switch overview-switch" data-theme={theme}>
        <button class="btn" title={overviewEnabled ? 'Show the Azure DevOps comments' : 'Show the GitHub-style comments'} onClick={toggleOverview}>
          {overviewEnabled ? 'ADO view' : 'GitHub view'}
        </button>
      </div>,
      overviewSwitch.slot,
    );
  }
  if (filters.firstElementChild !== overviewSwitch.host) filters.prepend(overviewSwitch.host);
}

function removeOverview() {
  if (!overview) return;
  const { root, slots } = overview;
  overview = null;
  render(null, root);
  for (const slot of slots) slot.host.remove();
}

function slotFor(id: number, card: HTMLElement, signature: string, known: OverviewSlot | undefined): OverviewSlot {
  if (known && known.card === card && known.host.parentElement === card) return known.signature === signature ? known : { ...known, signature };
  const { host, slot } = createIsland(THREAD_HOST, '1 1 0');
  card.appendChild(host);
  return { id, card, host, content: slot, signature };
}

function showOverview(route: PrRoute) {
  if (!document.body) return;
  const key = routeKey(route);
  if (overview && overview.key !== key) removeOverview();
  overview ??= { key, root: document.createElement('div'), slots: [], look: '' };
  const known = new Map(overview.slots.map((slot) => [slot.id, slot]));
  const slots: OverviewSlot[] = [];
  const taken = new Set<number>();
  for (const card of nativeCards()) {
    if (taken.has(card.id)) continue;
    taken.add(card.id);
    slots.push(slotFor(card.id, card.element, card.signature, known.get(card.id)));
  }
  const kept = new Set(slots.map((slot) => slot.host));
  const gone = overview.slots.filter((slot) => !kept.has(slot.host));
  const theme = detectTheme();
  const link = `${key}|${route.discussion}`;
  const linked = link === followedLink ? null : route.discussion;
  const look = `${theme} ${linked ?? ''}`;
  const changed = look !== overview.look || slots.length !== overview.slots.length || slots.some((slot, index) => slot !== overview?.slots[index]);
  if (!changed) return;
  overview.slots = slots;
  overview.look = look;
  render(
    <Overview
      key={key}
      route={route}
      session={sessionFor(route)}
      theme={theme}
      slots={slots}
      linked={linked}
      onLinkFollowed={() => (followedLink = link)}
      onError={report}
    />,
    overview.root,
  );
  for (const slot of gone) slot.host.remove();
}

function showPill(route: PrRoute | null) {
  const toolbar = route ? document.querySelector<HTMLElement>(NATIVE_TOOLBAR) : null;
  if (!route || toolbar) waits.delete('toolbar');
  const floating = !!route && !toolbar && !!document.body && waitedTooLong('toolbar', routeKey(route));
  if (!toolbar && !floating) {
    removePill();
    return;
  }
  pill ??= createIsland('pill');
  const theme = detectTheme();
  const look = `${theme} ${floating}`;
  if (pill.look !== look) {
    pill.look = look;
    render(
      <div class={`root switch${floating ? ' floating' : ''}`} data-theme={theme}>
        <button class="btn" title="Show the GitHub-style diff" onClick={enable}>
          GitHub view
        </button>
      </div>,
      pill.slot,
    );
  }
  const misplaced = toolbar ? toolbar.lastElementChild !== pill.host : pill.host.parentElement !== document.body;
  if (misplaced) (toolbar ?? document.body).appendChild(pill.host);
}

function waitedTooLong(what: 'splitter' | 'toolbar', key: string): boolean {
  let wait = waits.get(what);
  if (wait?.key !== key) {
    wait = { key, since: Date.now() };
    waits.set(what, wait);
    setTimeout(schedule, WAIT_LIMIT_MS + 100);
  }
  return Date.now() - wait.since > WAIT_LIMIT_MS;
}

function syncOverview(route: PrRoute | null) {
  if (route?.tab !== 'overview') {
    followedLink = '';
    removeOverview();
    removeOverviewSwitch();
    return;
  }
  showOverviewSwitch();
  if (overviewEnabled) showOverview(route);
  else removeOverview();
}

function sync() {
  const route = parsePrRoute(location.href);
  if (route && enabled) sessionFor(route).preload();
  syncOverview(route);
  const onFiles = route !== null && route.tab === 'files';
  if (!route || !onFiles || !enabled) {
    waits.delete('splitter');
    setMode(route !== null && enabled);
    unmount();
    showPill(onFiles && !enabled ? route : null);
    setStatus(onFiles ? 'disabled' : overview ? 'overview' : 'idle');
    return;
  }
  showPill(null);
  const target = document.querySelector<HTMLElement>(NATIVE_SPLITTER)?.parentElement ?? null;
  if (!target) {
    const expired = waitedTooLong('splitter', routeKey(route));
    setMode(!expired);
    setStatus(expired ? 'unsupported' : 'waiting');
    return;
  }
  waits.delete('splitter');
  setMode(true);
  if (host && host.isConnected && host.parentElement === target && mountedKey === routeKey(route)) {
    refreshTheme();
    return;
  }
  unmount();
  mount(target, route);
}

let scheduled = false;
function schedule() {
  if (scheduled || retired) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    try {
      if (chrome.runtime?.id) sync();
      else retire();
    } catch (error) {
      report(error);
    }
  });
}

function disable() {
  enabled = false;
  saveEnabled('enabled', false);
  schedule();
}

function enable() {
  enabled = true;
  saveEnabled('enabled', true);
  schedule();
}

function toggleOverview() {
  overviewEnabled = !overviewEnabled;
  saveEnabled('overviewEnabled', overviewEnabled);
  schedule();
}

function start() {
  installEarlyStyle();
  setMode(parsePrRoute(location.href) !== null);
  setStatus('loaded');
  void Promise.all([loadEnabled('enabled').catch(() => true), loadEnabled('overviewEnabled').catch(() => true)])
    .then(([files, conversations]) => {
      enabled = files;
      overviewEnabled = conversations;
      const observer = new MutationObserver(schedule);
      observer.observe(document.documentElement, { childList: true, subtree: true });
      const scheme = matchMedia('(prefers-color-scheme: dark)');
      scheme.addEventListener('change', schedule);
      let lastHref = location.href;
      const timer = setInterval(() => {
        if (location.href !== lastHref) {
          lastHref = location.href;
          schedule();
        }
      }, 200);
      stops.push(
        () => observer.disconnect(),
        () => scheme.removeEventListener('change', schedule),
        () => clearInterval(timer),
      );
      schedule();
    });
}

if (!globalThis.__adoPrDiffMain) {
  globalThis.__adoPrDiffMain = true;
  try {
    start();
  } catch (error) {
    report(error);
  }
}
