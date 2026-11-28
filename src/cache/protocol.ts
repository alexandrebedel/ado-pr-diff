import type { BlobContent } from '../content/model/types';

export type CacheRequest =
  | { type: 'cache:get'; id: string; pr: string }
  | { type: 'cache:getMany'; ids: string[]; pr: string }
  | { type: 'cache:put'; id: string; content: BlobContent; pr: string }
  | { type: 'cache:open'; pr: string; user: string | null }
  | { type: 'cache:prs' }
  | { type: 'cache:forget'; prs: string[] }
  | { type: 'cache:stats'; pr: string | null }
  | { type: 'cache:clear' };

const OBJECT_ID = /^[0-9a-f]{40}$/i;
const PR_KEY = /^[^/\s]+\/[^/\s]+\/[^/\s]+\/\d+$/;
const MAX_TEXT = 3 * 1024 * 1024;
const MAX_PRS = 1000;
const MAX_IDS = 500;

const isObjectId = (value: unknown): value is string => typeof value === 'string' && OBJECT_ID.test(value);
const isPrKey = (value: unknown): value is string => typeof value === 'string' && value.length <= 512 && PR_KEY.test(value);

function toContent(value: unknown): BlobContent | null {
  if (!value || typeof value !== 'object') return null;
  const content = value as { kind?: unknown; text?: unknown; size?: unknown };
  if (content.kind === 'text' && typeof content.text === 'string' && content.text.length <= MAX_TEXT) return { kind: 'text', text: content.text };
  if (content.kind === 'binary') return { kind: 'binary' };
  if (content.kind === 'large' && typeof content.size === 'number' && Number.isFinite(content.size)) return { kind: 'large', size: content.size };
  return null;
}

export function isCacheMessage(message: unknown): boolean {
  return !!message && typeof message === 'object' && String((message as { type?: unknown }).type).startsWith('cache:');
}

export function parseCacheRequest(message: unknown): CacheRequest | null {
  if (!message || typeof message !== 'object') return null;
  const m = message as Record<string, unknown>;
  switch (m.type) {
    case 'cache:get':
      return isObjectId(m.id) && isPrKey(m.pr) ? { type: 'cache:get', id: m.id, pr: m.pr } : null;
    case 'cache:getMany':
      return Array.isArray(m.ids) && m.ids.length <= MAX_IDS && m.ids.every(isObjectId) && isPrKey(m.pr) ? { type: 'cache:getMany', ids: m.ids, pr: m.pr } : null;
    case 'cache:put': {
      const content = toContent(m.content);
      return content && isObjectId(m.id) && isPrKey(m.pr) ? { type: 'cache:put', id: m.id, content, pr: m.pr } : null;
    }
    case 'cache:open':
      return isPrKey(m.pr) ? { type: 'cache:open', pr: m.pr, user: typeof m.user === 'string' && m.user.length <= 128 ? m.user : null } : null;
    case 'cache:prs':
      return { type: 'cache:prs' };
    case 'cache:forget':
      return Array.isArray(m.prs) && m.prs.length <= MAX_PRS && m.prs.every(isPrKey) ? { type: 'cache:forget', prs: m.prs } : null;
    case 'cache:stats':
      return m.pr === null || isPrKey(m.pr) ? { type: 'cache:stats', pr: m.pr } : null;
    case 'cache:clear':
      return { type: 'cache:clear' };
    default:
      return null;
  }
}
