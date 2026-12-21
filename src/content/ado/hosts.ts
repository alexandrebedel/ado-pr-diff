const AZURE_HOST = 'dev.azure.com';
const LEGACY_HOST = /^([a-z0-9][a-z0-9-]*)\.visualstudio\.com$/i;
const AZURE_ORIGIN = /^https:\/\/(?:dev\.azure\.com|[a-z0-9][a-z0-9-]*\.visualstudio\.com)$/;

export function legacyOrg(hostname: string): string | null {
  return LEGACY_HOST.exec(hostname)?.[1] ?? null;
}

export function isAzureOrigin(origin: string): boolean {
  return AZURE_ORIGIN.test(origin);
}

export function orgBase(org: string, hostname: string): string | null {
  if (hostname === AZURE_HOST) return `/${org}`;
  return legacyOrg(hostname)?.toLowerCase() === org.toLowerCase() ? '' : null;
}
