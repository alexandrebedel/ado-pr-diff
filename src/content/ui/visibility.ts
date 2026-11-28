export type Zone = 'near' | 'visible' | 'far' | 'distant';
export type Zones = Record<Zone, boolean>;
type Listener = (zones: Zones) => void;

interface Watch {
  zones: Zones;
  listener: Listener;
}

interface Observers {
  observers: Record<Zone, IntersectionObserver>;
  watches: Map<Element, Watch>;
}

const MARGINS: Record<Zone, string> = { near: '1200px 0px', visible: '0px', far: '4000px 0px', distant: '8000px 0px' };
const ZONES = Object.keys(MARGINS) as Zone[];
const roots = new WeakMap<Element, Observers>();

function observersFor(root: Element): Observers {
  const existing = roots.get(root);
  if (existing) return existing;
  const watches = new Map<Element, Watch>();
  const update = (zone: Zone) => (entries: IntersectionObserverEntry[]) => {
    for (const entry of entries) {
      const watch = watches.get(entry.target);
      if (!watch || watch.zones[zone] === entry.isIntersecting) continue;
      watch.zones = { ...watch.zones, [zone]: entry.isIntersecting };
      watch.listener(watch.zones);
    }
  };
  const observers = Object.fromEntries(ZONES.map((zone) => [zone, new IntersectionObserver(update(zone), { root, rootMargin: MARGINS[zone] })])) as Record<
    Zone,
    IntersectionObserver
  >;
  const created = { observers, watches };
  roots.set(root, created);
  return created;
}

export function watchVisibility(root: Element, element: Element, listener: Listener): () => void {
  const { observers, watches } = observersFor(root);
  watches.set(element, { zones: { near: false, visible: false, far: false, distant: false }, listener });
  for (const zone of ZONES) observers[zone].observe(element);
  return () => {
    watches.delete(element);
    for (const zone of ZONES) observers[zone].unobserve(element);
  };
}
