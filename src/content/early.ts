const MODE_ATTRIBUTE = 'data-ado-pr-diff-mode';
const EARLY_STYLE_ID = 'ado-pr-diff-early';

export const NATIVE_SPLITTER = '.repos-changes-explorer-splitter';

export function installEarlyStyle() {
  if (document.getElementById(EARLY_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = EARLY_STYLE_ID;
  style.textContent = `html[${MODE_ATTRIBUTE}="on"] .repos-compare-toolbar, html[${MODE_ATTRIBUTE}="on"] ${NATIVE_SPLITTER} { display: none !important; }`;
  (document.head ?? document.documentElement).appendChild(style);
}

export function setMode(on: boolean) {
  const value = on ? 'on' : 'off';
  if (document.documentElement.getAttribute(MODE_ATTRIBUTE) !== value) document.documentElement.setAttribute(MODE_ATTRIBUTE, value);
}
