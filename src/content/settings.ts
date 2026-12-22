export type IconStyle = 'material' | 'minimal';

export interface Settings {
  split: boolean;
  hideWhitespace: boolean;
  wrap: boolean;
  treeOpen: boolean;
  treeWidth: number;
  iconStyle: IconStyle;
  showComments: boolean;
  hideViewed: boolean;
  commentedOnly: boolean;
  hiddenExtensions: string[];
  cache: boolean;
  cacheDays: number;
  collapseGenerated: boolean;
  tabSize: number;
}

export const CACHE_DAYS = [7, 14, 30];

export const TAB_SIZES = [2, 4, 8];

export const TREE_WIDTH = { min: 180, max: 640, default: 300 };

export const DEFAULT_SETTINGS: Settings = {
  split: false,
  hideWhitespace: false,
  wrap: false,
  treeOpen: true,
  treeWidth: TREE_WIDTH.default,
  iconStyle: 'material',
  showComments: true,
  hideViewed: false,
  commentedOnly: false,
  hiddenExtensions: [],
  cache: false,
  cacheDays: 14,
  collapseGenerated: true,
  tabSize: 4,
};

export function tabSizeOf(settings: Pick<Settings, 'tabSize'>): number {
  return TAB_SIZES.includes(settings.tabSize) ? settings.tabSize : DEFAULT_SETTINGS.tabSize;
}

let current: Settings = DEFAULT_SETTINGS;

export async function loadSettings(): Promise<Settings> {
  try {
    const stored = await chrome.storage.local.get('settings');
    current = { ...DEFAULT_SETTINGS, ...(stored.settings as Partial<Settings> | undefined) };
  } catch {
    return current;
  }
  return current;
}

let saving: Promise<void> = Promise.resolve();

export function saveSettings(patch: Partial<Settings>): Promise<void> {
  current = { ...current, ...patch };
  saving = saving.then(async () => {
    try {
      const stored = await chrome.storage.local.get('settings');
      await chrome.storage.local.set({ settings: { ...(stored.settings as Partial<Settings> | undefined), ...patch } });
    } catch {
      return;
    }
  });
  return saving;
}

export function watchSettings(onChange: (settings: Settings) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area !== 'local' || !changes.settings) return;
    const next = { ...DEFAULT_SETTINGS, ...(changes.settings.newValue as Partial<Settings> | undefined) };
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    current = next;
    onChange(current);
  };
  chrome.storage.onChanged.addListener(listener);
  return () => {
    if (chrome.runtime?.id) chrome.storage.onChanged.removeListener(listener);
  };
}

export type ViewSwitch = 'enabled' | 'overviewEnabled';

export async function loadEnabled(view: ViewSwitch): Promise<boolean> {
  try {
    const stored = await chrome.storage.local.get(view);
    return stored[view] !== false;
  } catch {
    return true;
  }
}

export function saveEnabled(view: ViewSwitch, enabled: boolean): void {
  try {
    void chrome.storage.local.set({ [view]: enabled }).catch(() => undefined);
  } catch {
    return;
  }
}
