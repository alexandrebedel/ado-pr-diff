import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdScroll } from '../src/content/ui/shortcuts';

let clock = 0;
let frames: Array<() => void> = [];
let listeners: Map<string, () => void>;

function scene(targetY: number, margin = 8, waiting = false) {
  const pane = {
    scrollTop: 0,
    scrollHeight: 100_000,
    clientHeight: 800,
    scrollTo({ top }: { top: number }) {
      this.scrollTop = Math.max(0, Math.min(top, this.scrollHeight - this.clientHeight));
    },
    getBoundingClientRect: () => ({ top: 0 }),
  };
  const target = {
    y: targetY,
    isConnected: true,
    getBoundingClientRect: () => ({ top: target.y - pane.scrollTop }),
  };
  const release = holdScroll(pane as unknown as HTMLElement, () => ({ element: target as unknown as HTMLElement, margin, waiting }));
  return { pane, target, release, offset: () => target.y - pane.scrollTop - margin };
}

function frame(ms = 16) {
  clock += ms;
  const pending = frames;
  frames = [];
  for (const run of pending) run();
}

beforeEach(() => {
  clock = 0;
  frames = [];
  listeners = new Map();
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  vi.stubGlobal('document', {
    addEventListener: (type: string, run: () => void) => listeners.set(type, run),
    removeEventListener: (type: string) => listeners.delete(type),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('holding the scroll on a target', () => {
  it('lands on the target and follows it while content above grows', () => {
    const { offset, target } = scene(1000);
    expect(offset()).toBe(0);
    target.y += 400;
    frame();
    expect(offset()).toBe(0);
  });

  it('lets go when the user scrolls the pane, even without a pointer event', () => {
    const { pane } = scene(1000);
    frame();
    pane.scrollTop += 500;
    frame();
    expect(pane.scrollTop).toBe(1492);
    expect(frames).toHaveLength(0);
    expect(listeners.size).toBe(0);
  });

  it('keeps holding when the browser shifts the scroll to keep the content in place', () => {
    const { pane, target, offset } = scene(1000);
    frame();
    target.y += 300;
    pane.scrollTop += 300;
    frame();
    expect(offset()).toBe(0);
    expect(frames).toHaveLength(1);
  });

  it('keeps holding when the pane gets shorter and the browser pulls the scroll back', () => {
    const { pane, target } = scene(1000);
    frame();
    pane.scrollHeight = 1500;
    pane.scrollTop = 700;
    target.y = 1000;
    frame();
    expect(frames).toHaveLength(1);
    pane.scrollHeight = 100_000;
    frame();
    expect(pane.scrollTop).toBe(992);
  });

  it('lets go on the wheel', () => {
    scene(1000);
    listeners.get('wheel')?.();
    expect(listeners.size).toBe(0);
  });

  it('stops once the target has not moved for a while', () => {
    scene(1000);
    for (let elapsed = 0; elapsed < 3100; elapsed += 100) frame(100);
    expect(frames).toHaveLength(0);
  });

  it('keeps waiting for a conversation that has not shown up yet', () => {
    scene(1000, 8, true);
    for (let elapsed = 0; elapsed < 5000; elapsed += 100) frame(100);
    expect(frames).toHaveLength(1);
  });
});
