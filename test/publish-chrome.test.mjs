import { describe, expect, it } from 'vitest';
import { plan, release, storeClient } from '../scripts/publish-chrome.mjs';
import { compareVersions, StoreError } from '../scripts/store.mjs';

const base = 'https://chromewebstore.googleapis.com';
const item = 'publishers/pub-id/items/item-id';
const zip = Buffer.from('PK fake zip');
const version = '1.2.0';

const revision = (state, ...versions) => ({ state, distributionChannels: versions.map((crxVersion) => ({ crxVersion })) });
const live = { publishedItemRevisionStatus: revision('PUBLISHED', '1.1.0') };

/** A store that answers each method from its own list, in order, and records every request. */
function fakeStore(answers) {
  const requests = [];
  const lines = [];
  const waits = [];
  const fetch = async (url, init) => {
    const name = url.slice(url.lastIndexOf(':') + 1);
    requests.push({ name, url, ...init });
    const { httpStatus = 200, ...body } = answers[name].shift();
    return new Response(JSON.stringify(body), { status: httpStatus });
  };
  const client = storeClient({ token: 'test-token', publisherId: 'pub-id', itemId: 'item-id', fetch });
  const run = (options) =>
    release({ client, zip, version, log: (line) => lines.push(line), wait: async (ms) => waits.push(ms), ...options });
  return { requests, lines, waits, run, called: () => requests.map((request) => request.name) };
}

describe('publishing to the Chrome Web Store', () => {
  it('uploads the zip, then submits it for review', async () => {
    const store = fakeStore({
      fetchStatus: [live],
      upload: [{ uploadState: 'SUCCEEDED', crxVersion: version }],
      publish: [{ state: 'PENDING_REVIEW' }],
    });
    expect(await store.run()).toEqual({ state: 'PENDING_REVIEW' });
    expect(store.requests.map(({ method, url }) => `${method} ${url}`)).toEqual([
      `GET ${base}/v2/${item}:fetchStatus`,
      `POST ${base}/upload/v2/${item}:upload`,
      `POST ${base}/v2/${item}:publish`,
    ]);
    expect(store.requests[1].body).toBe(zip);
    for (const request of store.requests) expect(request.headers.Authorization).toBe('Bearer test-token');
  });

  it('waits for an upload in progress, up to a limit', async () => {
    const pending = { lastAsyncUploadState: 'IN_PROGRESS' };
    const store = fakeStore({
      fetchStatus: [live, pending, { lastAsyncUploadState: 'SUCCEEDED' }],
      upload: [{ uploadState: 'IN_PROGRESS' }],
      publish: [{ state: 'PENDING_REVIEW' }],
    });
    await store.run();
    expect(store.waits).toEqual([5000, 5000]);

    const stuck = fakeStore({ fetchStatus: [live, pending, pending, pending], upload: [{ uploadState: 'IN_PROGRESS' }] });
    await expect(stuck.run({ pollFor: 15_000 })).rejects.toThrow(/still in progress after 15 s/);
    expect(stuck.called()).not.toContain('publish');
  });

  it("doesn't submit a failed upload, or another version", async () => {
    for (const [upload, message] of [
      [{ uploadState: 'FAILED' }, /The upload ended FAILED/],
      [{ uploadState: 'SUCCEEDED', crxVersion: '1.1.5' }, /read 1\.1\.5 in the package, not 1\.2\.0/],
    ]) {
      const store = fakeStore({ fetchStatus: [live], upload: [upload] });
      await expect(store.run()).rejects.toThrow(message);
      expect(store.called()).not.toContain('publish');
    }
  });

  it('only uploads a version that can go out', () => {
    expect(plan(live, version)).toEqual({});
    expect(plan({ ...live, submittedItemRevisionStatus: revision('REJECTED', version) }, version)).toEqual({});
    expect(plan({ publishedItemRevisionStatus: revision('PUBLISHED', '1.1.0', version) }, version).skip).toMatch(/already published/);
    expect(plan({ ...live, submittedItemRevisionStatus: revision('PENDING_REVIEW', version) }, version).skip).toMatch(/already submitted/);
    expect(() => plan({ ...live, submittedItemRevisionStatus: revision('PENDING_REVIEW', '1.1.1') }, version)).toThrow(/1\.1\.1 is still in review/);
    expect(() => plan({ publishedItemRevisionStatus: revision('PUBLISHED', '1.10.0', '1.9.0') }, version)).toThrow(/isn't above the published 1\.10\.0/);
  });

  it('only reads the status on a dry run', async () => {
    for (const [status, line] of [
      [live, /would upload 1\.2\.0/],
      [{ publishedItemRevisionStatus: revision('PUBLISHED', version) }, /would skip it/],
      [{ publishedItemRevisionStatus: revision('PUBLISHED', '1.3.0') }, /would stop: 1\.2\.0 isn't above/],
    ]) {
      const store = fakeStore({ fetchStatus: [status] });
      expect(await store.run({ dryRun: true })).toEqual({ state: 'DRY_RUN' });
      expect(store.lines.at(-1)).toMatch(line);
      expect(store.called()).toEqual(['fetchStatus']);
    }
  });

  it('says what the store refused, without the token', async () => {
    const store = fakeStore({ fetchStatus: [{ httpStatus: 403, error: { status: 'PERMISSION_DENIED', message: 'No permission' } }] });
    const error = await store.run().catch((e) => e);
    expect(error).toBeInstanceOf(StoreError);
    expect(error.message).toMatch(/403: PERMISSION_DENIED: No permission\n.*Developer Dashboard/);
    expect(error.message).not.toContain('test-token');
  });

  it('words a network failure and a missing answer', async () => {
    const client = (fetch) => storeClient({ token: 't', publisherId: 'p', itemId: 'i', fetch, timeout: 20 });
    const offline = async () => {
      throw new TypeError('fetch failed', { cause: new Error('ENOTFOUND') });
    };
    const hang = (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    await expect(client(offline).publish()).rejects.toThrow('Chrome Web Store API, POST publish: fetch failed (ENOTFOUND)');
    await expect(client(hang).fetchStatus()).rejects.toThrow('Chrome Web Store API, GET fetchStatus: no answer after 0.02 s.');
  });

  it('compares versions by number', () => {
    expect(['0.10.0', '0.9.1', '0.9'].sort(compareVersions)).toEqual(['0.9', '0.9.1', '0.10.0']);
    expect(compareVersions('1.2', '1.2.0')).toBe(0);
  });
});
