export function hasFocusOrNone(box: HTMLElement): boolean {
  const root = box.getRootNode();
  const active = root instanceof ShadowRoot && document.activeElement === root.host ? root.activeElement : document.activeElement;
  return !active || active === document.body || box.contains(active);
}
