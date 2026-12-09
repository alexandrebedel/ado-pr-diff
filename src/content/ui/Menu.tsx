import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon, type IconName } from './icons';

const GAP = 4;
const EDGE = 8;

interface MenuProps {
  label?: string;
  icon?: IconName;
  title?: string;
  active?: boolean;
  align?: 'left' | 'right';
  wide?: boolean;
  buttonClass?: string;
  layer?: boolean;
  children: ComponentChildren | ((close: () => void) => ComponentChildren);
}

export function Menu({ label, icon, title, active, align = 'left', wide, buttonClass, layer, children }: MenuProps) {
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
    const place = () => {
      if (!anchor.isConnected) return;
      const box = anchor.getBoundingClientRect();
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      const below = box.bottom + GAP;
      const above = box.top - GAP - height;
      const top = below + height > window.innerHeight - EDGE && above >= EDGE ? above : below;
      const left = align === 'right' ? box.right - width : box.left;
      element.style.top = `${top}px`;
      element.style.left = `${Math.max(EDGE, Math.min(left, window.innerWidth - width - EDGE))}px`;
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
      if (event.key === 'Escape') setOpen(false);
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
      <button ref={button} class={buttonClass ?? `btn${icon && !label ? ' icon' : ''}`} title={title} aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(!open)}>
        {icon && <Icon name={icon} />}
        {label}
        {active && <span class="dot" aria-label="active" />}
        <span class="caret" />
      </button>
      {open && (
        <div ref={popover} class={`popover ${align}${wide ? ' wide' : ''}${layer ? ' layer' : ''}`} popover={layer ? 'manual' : undefined}>
          {typeof children === 'function' ? children(() => setOpen(false)) : children}
        </div>
      )}
    </div>
  );
}
