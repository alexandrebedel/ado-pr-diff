import { parsePrRoute, routeKey } from './content/ado/route';
import { installEarlyStyle, setMode } from './content/early';
import { loadEnabled } from './content/settings';

const POLL_MS = 250;
const FALLBACK_MS = 4000;

let requestedFor: string | null = null;
let poll = 0;

function reveal() {
  if (!globalThis.__adoPrDiffMain) setMode(false);
}

function check() {
  if (globalThis.__adoPrDiffMain || !chrome.runtime?.id) {
    clearInterval(poll);
    return;
  }
  const route = parsePrRoute(location.href);
  if (!route || routeKey(route) === requestedFor) return;
  requestedFor = routeKey(route);
  installEarlyStyle();
  setMode(true);
  setTimeout(reveal, FALLBACK_MS);
  void loadEnabled('enabled').then((enabled) => {
    if (!enabled) reveal();
  });
  try {
    chrome.runtime.sendMessage({ type: 'ado-pr-diff:load' }).then((injected: unknown) => {
      if (injected !== true) reveal();
    }, reveal);
  } catch {
    reveal();
  }
}

setTimeout(check, 0);
poll = setInterval(check, POLL_MS);

if (__DEV__) {
  window.addEventListener('message', (event) => {
    if (event.source === window && (event.data as { type?: string } | null)?.type === 'ado-pr-diff:reload') {
      void chrome.runtime.sendMessage({ type: 'ado-pr-diff:reload' });
    }
  });
}
