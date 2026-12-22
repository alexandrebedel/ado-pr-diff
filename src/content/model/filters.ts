export interface FileRules<T> {
  hideViewed: boolean;
  commentedOnly: boolean;
  isViewed(file: T): boolean;
  commented: ReadonlySet<string>;
}

type CommentRule = Pick<FileRules<unknown>, 'commentedOnly' | 'commented'>;

function passesComments(file: { path: string }, rules: CommentRule): boolean {
  return !rules.commentedOnly || rules.commented.has(file.path);
}

export function pathsWith<T>(byPath: ReadonlyMap<string, readonly T[]>, keep: (item: T) => boolean): Set<string> {
  const paths = new Set<string>();
  for (const [path, items] of byPath) if (items.some(keep)) paths.add(path);
  return paths;
}

export function withHeld(held: ReadonlySet<string>, current: ReadonlySet<string>): ReadonlySet<string> {
  for (const path of current) if (!held.has(path)) return new Set([...held, ...current]);
  return held;
}

export function withForced<T extends { path: string }>(all: readonly T[], shown: readonly T[], forcedPath: string | null): readonly T[] {
  if (!forcedPath || shown.some((file) => file.path === forcedPath)) return shown;
  const kept = new Set(shown);
  return all.filter((file) => file.path === forcedPath || kept.has(file));
}

export function shownFiles<T extends { path: string }>(all: readonly T[], matching: readonly T[], rules: FileRules<T>, forcedPath: string | null): readonly T[] {
  return withForced(
    all,
    matching.filter((file) => (!rules.hideViewed || !rules.isViewed(file)) && passesComments(file, rules)),
    forcedPath,
  );
}

export function searchedFiles<T extends { path: string }>(matching: readonly T[], rules: CommentRule): readonly T[] {
  return rules.commentedOnly ? matching.filter((file) => passesComments(file, rules)) : matching;
}

export function hiddenViewedCount<T extends { path: string }>(matching: readonly T[], rules: FileRules<T>, shown: ReadonlySet<string>): number {
  if (!rules.hideViewed) return 0;
  return matching.filter((file) => rules.isViewed(file) && passesComments(file, rules) && !shown.has(file.path)).length;
}
