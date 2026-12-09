export interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface Placement {
  top: number;
  left: number;
  maxHeight: number | null;
}

const GAP = 4;
const EDGE = 8;

export function placeMenu(anchor: Box, width: number, height: number, viewport: { width: number; height: number }, align: 'left' | 'right'): Placement {
  const below = viewport.height - EDGE - (anchor.bottom + GAP);
  const above = anchor.top - GAP - EDGE;
  const upward = height > below && above > below;
  const room = Math.max(0, upward ? above : below);
  const shown = Math.min(height, room);
  const left = align === 'right' ? anchor.right - width : anchor.left;
  return {
    top: upward ? anchor.top - GAP - shown : anchor.bottom + GAP,
    left: Math.max(EDGE, Math.min(left, viewport.width - width - EDGE)),
    maxHeight: height > room ? room : null,
  };
}

export function outside(anchor: Box, clip: Box): boolean {
  return anchor.bottom <= clip.top || anchor.top >= clip.bottom;
}
