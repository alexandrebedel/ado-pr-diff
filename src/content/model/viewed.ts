export function nextUnviewed<T extends { path: string }>(files: readonly T[], path: string, isViewed: (file: T) => boolean): T | null {
  const index = files.findIndex((file) => file.path === path);
  const ordered = index < 0 ? files : [...files.slice(index + 1), ...files.slice(0, index)];
  return ordered.find((file) => file.path !== path && !isViewed(file)) ?? null;
}

export function viewedJump<T extends { path: string }>(files: readonly T[], path: string, marking: boolean, isViewed: (file: T) => boolean): T | null {
  return marking ? nextUnviewed(files, path, isViewed) : null;
}
