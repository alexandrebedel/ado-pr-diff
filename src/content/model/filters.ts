export interface FileRules<T> {
  hideViewed: boolean;
  commentedOnly: boolean;
  isViewed(file: T): boolean;
  commented: ReadonlySet<string>;
}

function passesComments<T extends { path: string }>(file: T, rules: FileRules<T>): boolean {
  return !rules.commentedOnly || rules.commented.has(file.path);
}

export function shownFiles<T extends { path: string }>(all: readonly T[], matching: readonly T[], rules: FileRules<T>, forcedPath: string | null): T[] {
  const shown = matching.filter((file) => (!rules.hideViewed || !rules.isViewed(file)) && passesComments(file, rules));
  if (!forcedPath || shown.some((file) => file.path === forcedPath)) return shown;
  const kept = new Set(shown);
  return all.filter((file) => file.path === forcedPath || kept.has(file));
}

export function hiddenViewedCount<T extends { path: string }>(matching: readonly T[], rules: FileRules<T>, forcedPath: string | null): number {
  if (!rules.hideViewed) return 0;
  return matching.filter((file) => rules.isViewed(file) && passesComments(file, rules) && file.path !== forcedPath).length;
}
