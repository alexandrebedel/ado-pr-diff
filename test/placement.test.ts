import { describe, expect, it } from 'vitest';
import { outside, placeMenu } from '../src/content/ui/placement';

const viewport = { width: 1200, height: 500 };
const button = (top: number) => ({ top, bottom: top + 24, left: 600, right: 630 });

describe('menu placement', () => {
  it('opens below the button when it fits', () => {
    expect(placeMenu(button(100), 200, 300, viewport, 'left')).toEqual({ top: 128, left: 600, maxHeight: null });
  });

  it('opens above when there is no room below', () => {
    expect(placeMenu(button(400), 200, 300, viewport, 'left')).toEqual({ top: 96, left: 600, maxHeight: null });
  });

  it('fits the menu in the larger side when it fits nowhere', () => {
    expect(placeMenu(button(260), 200, 300, viewport, 'left')).toEqual({ top: 8, left: 600, maxHeight: 248 });
    expect(placeMenu(button(230), 200, 300, viewport, 'left')).toEqual({ top: 258, left: 600, maxHeight: 234 });
  });

  it('aligns to the right edge of the button and stays on screen', () => {
    expect(placeMenu(button(100), 200, 100, viewport, 'right').left).toBe(430);
    expect(placeMenu({ top: 100, bottom: 124, left: 1150, right: 1180 }, 200, 100, viewport, 'left').left).toBe(992);
  });

  it('tells when the button has left the visible area', () => {
    const pane = { top: 100, bottom: 400, left: 0, right: 1200 };
    expect(outside(button(50), pane)).toBe(true);
    expect(outside(button(90), pane)).toBe(false);
    expect(outside(button(400), pane)).toBe(true);
  });
});
