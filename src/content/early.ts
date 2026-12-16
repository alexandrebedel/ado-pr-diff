const MODE_ATTRIBUTE = 'data-ado-pr-diff-mode';
const VIEW_ATTRIBUTE = 'data-ado-pr-diff-view';
const EARLY_STYLE_ID = 'ado-pr-diff-early';
const OVERVIEW_HEADER_HEIGHT = 40;
const NATIVE_TIMELINE_ICON_HEIGHT = 23;

export const HOST_ATTRIBUTE = 'data-ado-pr-diff';
export const COVERED_ATTRIBUTE = 'data-ado-pr-diff-covered';
export const THREAD_HOST = 'thread';

export const NATIVE_SPLITTER = '.repos-changes-explorer-splitter';
export const NATIVE_TOOLBAR = '.repos-compare-toolbar';
const NATIVE_NEW_CHANGES_BUTTON = '__bolt-view-latest';
const NATIVE_NEW_CHANGES = `.bolt-messagecard:has(#${NATIVE_NEW_CHANGES_BUTTON})`;

export function installEarlyStyle() {
  if (document.getElementById(EARLY_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = EARLY_STYLE_ID;
  style.textContent = [
    `html[${MODE_ATTRIBUTE}="on"] ${NATIVE_TOOLBAR}, html[${MODE_ATTRIBUTE}="on"] ${NATIVE_SPLITTER} { display: none !important; }`,
    `html[${VIEW_ATTRIBUTE}] ${NATIVE_NEW_CHANGES} { display: none !important; }`,
    `[${HOST_ATTRIBUTE}="${THREAD_HOST}"], [${COVERED_ATTRIBUTE}] > :not([${HOST_ATTRIBUTE}]) { display: none !important; }`,
    `[${COVERED_ATTRIBUTE}] > [${HOST_ATTRIBUTE}="${THREAD_HOST}"] { display: block !important; min-width: 0; }`,
    `.bolt-timeline-row [style*="min-height"]:has([${COVERED_ATTRIBUTE}]) { min-height: 0 !important; }`,
    `.bolt-timeline-row:has([${COVERED_ATTRIBUTE}]) .bolt-timeline-icon-prefix { height: ${(OVERVIEW_HEADER_HEIGHT - NATIVE_TIMELINE_ICON_HEIGHT) / 2}px !important; min-height: 0 !important; }`,
  ].join(' ');
  (document.head ?? document.documentElement).appendChild(style);
}

export function setMode(on: boolean) {
  const value = on ? 'on' : 'off';
  if (document.documentElement.getAttribute(MODE_ATTRIBUTE) !== value) document.documentElement.setAttribute(MODE_ATTRIBUTE, value);
}

export function setView(on: boolean) {
  if (on) document.documentElement.setAttribute(VIEW_ATTRIBUTE, '');
  else document.documentElement.removeAttribute(VIEW_ATTRIBUTE);
}

export function watchNativeNewChanges(onShown: () => void): () => void {
  let reported: Element | null = null;
  const sync = () => {
    const button = document.getElementById(NATIVE_NEW_CHANGES_BUTTON);
    if (!button || button === reported) return;
    reported = button;
    onShown();
  };
  const observer = new MutationObserver(sync);
  observer.observe(document.body, { childList: true, subtree: true });
  sync();
  return () => observer.disconnect();
}
