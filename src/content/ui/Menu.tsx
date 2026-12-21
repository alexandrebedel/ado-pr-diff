import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon, type IconName } from './icons';
import { outside, placeMenu } from './placement';

interface MenuProps {
  label?: ComponentChildren;
  icon?: IconName;
  title?: string;
  active?: boolean;
  align?: 'left' | 'right';
  wide?: boolean;
  buttonClass?: string;
  popoverClass?: string;
  ariaLabel?: string;
  disabled?: boolean;
  layer?: boolean;
  children: ComponentChildren | ((close: () => void) => ComponentChildren);
}

export function Menu({ label, icon, title, active, align = 'left', wide, buttonClass, popoverClass, ariaLabel, disabled, layer, children }: MenuProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const menu = ref.current;
    const anchor = button.current;
    const element = popover.current;
    if (!open || !layer || !menu || !anchor || !element) return;
    element.showPopover();
    const clips = clippingAncestors(anchor);
    const place = () => {
      if (!anchor.isConnected) return;
      const box = anchor.getBoundingClientRect();
      if (clips.some((clip) => outside(box, clip.getBoundingClientRect()))) {
        setOpen(false);
        return;
      }
      element.style.maxHeight = '';
      const spot = placeMenu(box, element.offsetWidth, element.offsetHeight, { width: window.innerWidth, height: window.innerHeight }, align);
      element.style.top = `${spot.top}px`;
      element.style.left = `${spot.left}px`;
      element.style.maxHeight = spot.maxHeight === null ? '' : `${spot.maxHeight}px`;
    };
    place();
    const resized = new ResizeObserver(place);
    resized.observe(element);
    const root = menu.getRootNode();
    if (root !== document) root.addEventListener('scroll', place, true);
    document.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      resized.disconnect();
      if (root !== document) root.removeEventListener('scroll', place, true);
      document.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, layer, align]);

  useEffect(() => {
    const menu = ref.current;
    if (!open || !menu) return;
    const root = menu.getRootNode();
    const host = root instanceof ShadowRoot ? root.host : menu;
    const onInside = (event: Event) => {
      if (!event.composedPath().includes(menu)) setOpen(false);
    };
    const onOutside = (event: Event) => {
      if (!event.composedPath().includes(host)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
    };
    if (root !== document) root.addEventListener('pointerdown', onInside, true);
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      if (root !== document) root.removeEventListener('pointerdown', onInside, true);
      document.removeEventListener('pointerdown', onOutside, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  return (
    <div class="menu" ref={ref}>
      <button
        ref={button}
        class={buttonClass ?? `btn${icon && !label ? ' icon' : ''}`}
        title={title}
        aria-label={ariaLabel}
        aria-haspopup="true"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        {icon && <Icon name={icon} />}
        {label}
        {active && <span class="dot" aria-label="active" />}
        <span class="caret" />
      </button>
      {open && (
        <div
          ref={popover}
          class={`popover ${align}${wide ? ' wide' : ''}${layer ? ' layer' : ''}${popoverClass ? ` ${popoverClass}` : ''}`}
          popover={layer ? 'manual' : undefined}
        >
          {typeof children === 'function' ? children(() => setOpen(false)) : children}
        </div>
      )}
    </div>
  );
}

function outerElement(element: HTMLElement): HTMLElement | null {
  if (element.parentElement) return element.parentElement;
  const root = element.getRootNode();
  return root instanceof ShadowRoot && root.host instanceof HTMLElement ? root.host : null;
}

function clippingAncestors(element: HTMLElement): HTMLElement[] {
  const found: HTMLElement[] = [];
  for (let node = outerElement(element); node; node = outerElement(node)) {
    if (getComputedStyle(node).overflowY !== 'visible') found.push(node);
  }
  return found;
}
