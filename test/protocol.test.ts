import { describe, expect, it } from 'vitest';
import { isCacheMessage, parseCacheRequest } from '../src/cache/protocol';

const ID = '0123456789abcdef0123456789abcdef01234567';
const PR = 'org/project/repo/42';

describe('parseCacheRequest', () => {
  it('accepts well-formed requests', () => {
    expect(parseCacheRequest({ type: 'cache:get', id: ID, pr: PR })).toEqual({ type: 'cache:get', id: ID, pr: PR });
    expect(parseCacheRequest({ type: 'cache:open', pr: PR, user: 'u1' })).toEqual({ type: 'cache:open', pr: PR, user: 'u1' });
    expect(parseCacheRequest({ type: 'cache:open', pr: PR })).toEqual({ type: 'cache:open', pr: PR, user: null });
    expect(parseCacheRequest({ type: 'cache:stats', pr: null })).toEqual({ type: 'cache:stats', pr: null });
    expect(parseCacheRequest({ type: 'cache:forget', prs: [PR] })).toEqual({ type: 'cache:forget', prs: [PR] });
    expect(parseCacheRequest({ type: 'cache:getMany', ids: [ID], pr: PR })).toEqual({ type: 'cache:getMany', ids: [ID], pr: PR });
    expect(parseCacheRequest({ type: 'cache:getMany', ids: [ID, 'bad'], pr: PR })).toBeNull();
  });

  it('normalizes stored contents', () => {
    expect(parseCacheRequest({ type: 'cache:put', id: ID, pr: PR, content: { kind: 'binary', text: 'x'.repeat(10) } })).toEqual({
      type: 'cache:put',
      id: ID,
      pr: PR,
      content: { kind: 'binary' },
    });
    expect(parseCacheRequest({ type: 'cache:put', id: ID, pr: PR, content: { kind: 'text', text: 1 } })).toBeNull();
  });

  it('rejects malformed ids, keys and types', () => {
    expect(parseCacheRequest({ type: 'cache:get', id: 'nope', pr: PR })).toBeNull();
    expect(parseCacheRequest({ type: 'cache:get', id: ID, pr: '../x' })).toBeNull();
    expect(parseCacheRequest({ type: 'cache:forget', prs: [PR, 5] })).toBeNull();
    expect(parseCacheRequest({ type: 'cache:drop' })).toBeNull();
    expect(parseCacheRequest(null)).toBeNull();
  });

  it('recognizes cache messages by their prefix', () => {
    expect(isCacheMessage({ type: 'cache:anything' })).toBe(true);
    expect(isCacheMessage({ type: 'ado-pr-diff:load' })).toBe(false);
  });
});
