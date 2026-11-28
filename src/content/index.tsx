import { render } from 'preact';
import { parsePrRoute, routeKey } from './ado/route';
import { sessionFor, type Session } from './ado/session';
import { installEarlyStyle, NATIVE_SPLITTER, setMode } from './early';
import type { PrRoute } from './model/types';
import { loadEnabled, saveEnabled } from './settings';
import { App } from './ui/App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import css from './ui/styles.css';
import { errorMessage } from './util';

const HOST_ATTRIBUTE = 'data-ado-pr-diff';
const STATUS_ATTRIBUTE = 'data-ado-pr-diff-status';
const SHADOW_MODE: ShadowRootMode = __DEV__ ? 'open' : 'closed';
const WAIT_LIMIT_MS = 8000;

let waiting: { key: string; since: number } | null = null;

let host: HTMLElement | null = null;
let mountPoint: HTMLElement | null = null;
let mountedKey = '';
let mounted: { route: PrRoute; session: Session; theme: 'light' | 'dark' } | null = null;
let enabled = true;
let pill: HTMLElement | null = null;

function setStatus(value: string) {
  if (document.documentElement.getAttribute(STATUS_ATTRIBUTE) !== value) document.documentElement.setAttribute(STATUS_ATTRIBUTE, value);
}

function report(error: unknown) {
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
  if (mountPoint) render(null, mountPoint);
  host.remove();
  host = null;
  mountPoint = null;
  mountedKey = '';
  mounted = null;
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
            <span class="error-text">ADO PR Diff stopped after an error.</span>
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
  mountedKey = routeKey(route);
  mounted = { route, session: sessionFor(route), theme: detectTheme() };
  renderApp();
  setStatus('mounted');
}

function showPill(visible: boolean) {
  if (visible && !pill && document.body) {
    pill = document.createElement('div');
    pill.setAttribute(HOST_ATTRIBUTE, 'pill');
    const shadow = pill.attachShadow({ mode: SHADOW_MODE });
    attachStyles(shadow);
    const slot = document.createElement('div');
    shadow.appendChild(slot);
    render(
      <button class="pill" title="Show the GitHub-style diff" onClick={enable}>
        GitHub view
      </button>,
      slot,
    );
    document.body.appendChild(pill);
  } else if (!visible && pill) {
    pill.remove();
    pill = null;
  }
}

function waitedTooLong(key: string): boolean {
  if (waiting?.key !== key) {
    waiting = { key, since: Date.now() };
    setTimeout(schedule, WAIT_LIMIT_MS + 100);
  }
  return Date.now() - waiting.since > WAIT_LIMIT_MS;
}

function sync() {
  const route = parsePrRoute(location.href);
  if (route && enabled) sessionFor(route).preload();
  const onFiles = route !== null && route.tab === 'files';
  if (!route || !onFiles || !enabled) {
    waiting = null;
    setMode(route !== null && enabled);
    unmount();
    showPill(onFiles && !enabled);
    setStatus(onFiles ? 'disabled' : 'idle');
    return;
  }
  showPill(false);
  const target = document.querySelector<HTMLElement>(NATIVE_SPLITTER)?.parentElement ?? null;
  if (!target) {
    const expired = waitedTooLong(routeKey(route));
    setMode(!expired);
    setStatus(expired ? 'unsupported' : 'waiting');
    return;
  }
  waiting = null;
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
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    try {
      sync();
    } catch (error) {
      report(error);
    }
  });
}

function disable() {
  enabled = false;
  saveEnabled(false);
  schedule();
}

function enable() {
  enabled = true;
  saveEnabled(true);
  schedule();
}

function start() {
  installEarlyStyle();
  setMode(parsePrRoute(location.href) !== null);
  setStatus('loaded');
  void loadEnabled()
    .catch(() => true)
    .then((value) => {
      enabled = value;
      new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
      matchMedia('(prefers-color-scheme: dark)').addEventListener('change', schedule);
      let lastHref = location.href;
      setInterval(() => {
        if (location.href !== lastHref) {
          lastHref = location.href;
          schedule();
        }
      }, 200);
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
