const LOCK_FILES =
  /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|packages\.lock\.json|composer\.lock|gemfile\.lock|cargo\.lock|poetry\.lock|go\.sum)$/i;
const GENERATED_FILES = /\.(?:designer\.cs|g\.cs|g\.i\.cs|generated\.[a-z]+|min\.js|min\.css|js\.map|css\.map|snap)$/i;
const GENERATED_FOLDERS = /(?:^|\/)(?:generated|__generated__)\//i;

export function isGenerated(path: string): boolean {
  return LOCK_FILES.test(path) || GENERATED_FILES.test(path) || GENERATED_FOLDERS.test(path);
}
