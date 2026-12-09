import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon, type IconName } from './icons';

interface MenuProps {
  label?: string;
  icon?: IconName;
  title?: string;
  active?: boolean;
  align?: 'left' | 'right';
  wide?: boolean;
  buttonClass?: string;
  children: ComponentChildren | ((close: () => void) => ComponentChildren);
}

export function Menu({ label, icon, title, active, align = 'left', wide, buttonClass, children }: MenuProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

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
      <button class={buttonClass ?? `btn${icon && !label ? ' icon' : ''}`} title={title} aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(!open)}>
        {icon && <Icon name={icon} />}
        {label}
        {active && <span class="dot" aria-label="active" />}
        <span class="caret" />
      </button>
      {open && <div class={`popover ${align}${wide ? ' wide' : ''}`}>{typeof children === 'function' ? children(() => setOpen(false)) : children}</div>}
    </div>
  );
}
