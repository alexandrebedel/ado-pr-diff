import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addonClient, plan, release, signToken } from '../scripts/publish-firefox.mjs';
import { StoreError } from '../scripts/store.mjs';

const api = 'https://addons.mozilla.org/api/v5/addons';
const addonUrl = `${api}/addon/add-on%40test/`;
const zip = Buffer.from('PK fake zip');
const source = Buffer.from('PK fake source');
const version = '1.2.0';

const CALLS = {
  [`GET ${addonUrl}`]: 'addon',
  [`GET ${addonUrl}versions/?filter=all_without_unlisted`]: 'versions',
  [`POST ${api}/upload/`]: 'upload',
  [`GET ${api}/upload/upload-id/`]: 'uploadStatus',
  [`POST ${addonUrl}versions/`]: 'createVersion',
  [`PATCH ${addonUrl}versions/42/`]: 'addSource',
};

/** An addons.mozilla.org that answers each call from its own list, in order, and records every request. */
function fakeMozilla(answers) {
  const requests = [];
  const lines = [];
  const waits = [];
  const fetch = async (url, init) => {
    const name = CALLS[`${init.method} ${url}`];
    requests.push({ name, ...init });
    const { httpStatus = 200, ...body } = answers[name].shift();
    return new Response(JSON.stringify(body), { status: httpStatus });
  };
  const client = addonClient({ key: 'user:1:2', secret: 'test-secret', id: 'add-on@test', fetch });
  const run = (options) =>
    release({
      client,
      zip,
      source,
      version,
      reviewerNotes: 'How to review',
      releaseNotes: "What's new",
      log: (line) => lines.push(line),
      wait: async (ms) => waits.push(ms),
      ...options,
    });
  return { requests, lines, waits, run, called: () => requests.map((request) => request.name) };
}

const listed = (number, status = 'public', more = {}) => ({ version: number, file: { status }, source: 'url', is_source_editable: false, ...more });
const addon = { default_locale: 'fr' };
const live = { results: [listed('1.1.0')] };
const processing = { uuid: 'upload-id', processed: false, valid: false };
const valid = { uuid: 'upload-id', processed: true, valid: true, version };
const created = { id: 42, file: { status: 'unreviewed' } };
const halfway = listed(version, 'unreviewed', { id: 42, source: null, is_source_editable: true });
const bytes = async (blob) => Buffer.from(await blob.arrayBuffer());

describe('publishing to addons.mozilla.org', () => {
  it("uploads the zip, waits for Mozilla's checks, submits it, then adds the source code", async () => {
    const mozilla = fakeMozilla({
      addon: [addon],
      versions: [live],
      upload: [processing],
      uploadStatus: [processing, valid],
      createVersion: [created],
      addSource: [{}],
    });
    expect(await mozilla.run()).toEqual({ state: 'unreviewed' });
    expect(mozilla.waits).toEqual([5000, 5000]);
    expect(mozilla.called()).toEqual(['addon', 'versions', 'upload', 'uploadStatus', 'uploadStatus', 'createVersion', 'addSource']);

    const [, , upload, , , create, addSource] = mozilla.requests;
    expect(upload.body.get('channel')).toBe('listed');
    expect(await bytes(upload.body.get('upload'))).toEqual(zip);
    expect(upload.headers['Content-Type']).toBeUndefined();
    expect(JSON.parse(create.body)).toEqual({
      upload: 'upload-id',
      compatibility: ['firefox'],
      approval_notes: 'How to review',
      release_notes: { fr: "What's new" },
    });
    expect(await bytes(addSource.body.get('source'))).toEqual(source);
    expect(addSource.body.get('source').name).toBe('source.zip');
  });

  it('only adds the source code after a run that stopped halfway', async () => {
    const mozilla = fakeMozilla({ addon: [addon], versions: [{ results: [halfway] }], addSource: [{}] });
    expect(await mozilla.run()).toEqual({ state: 'unreviewed' });
    expect(mozilla.called()).toEqual(['addon', 'versions', 'addSource']);
  });

  it('only uploads a version that can go out', () => {
    expect(plan([listed('1.1.0')], version)).toEqual({});
    expect(plan([listed('1.3.0', 'disabled')], version)).toEqual({});
    expect(plan([listed(version)], version).skip).toMatch(/already published/);
    expect(plan([listed(version, 'unreviewed')], version).skip).toMatch(/already submitted/);
    expect(() => plan([listed(version, 'disabled')], version)).toThrow(/rejected or disabled/);
    expect(() => plan([listed('1.3.0')], version)).toThrow(/isn't above the published 1\.3\.0/);
  });

  it("doesn't submit a package Mozilla refuses, reads another version in, or never finishes checking", async () => {
    const messages = [
      { type: 'error', message: 'Bad key', file: 'manifest.json' },
      { type: 'warning', message: 'Unsafe call' },
    ];
    for (const [answers, message] of [
      [{ upload: [{ ...valid, valid: false, validation: { messages } }] }, /refused the package\.\n- manifest\.json: Bad key$/],
      [{ upload: [{ ...valid, version: '1.1.5' }] }, /read 1\.1\.5 in the package, not 1\.2\.0/],
      [{ upload: [processing], uploadStatus: Array(3).fill(processing) }, /still checking the package after 15 s/],
    ]) {
      const mozilla = fakeMozilla({ addon: [addon], versions: [live], ...answers });
      await expect(mozilla.run({ pollFor: 15_000 })).rejects.toThrow(message);
      expect(mozilla.called()).not.toContain('createVersion');
    }
  });

  it('only reads on a dry run', async () => {
    for (const [latest, line] of [
      [listed('1.1.0'), /would upload 1\.2\.0/],
      [listed(version), /would skip it/],
      [halfway, /would add the source code of 1\.2\.0/],
      [listed('1.3.0'), /would stop: 1\.2\.0 isn't above/],
    ]) {
      const mozilla = fakeMozilla({ addon: [addon], versions: [{ results: [latest] }] });
      expect(await mozilla.run({ dryRun: true })).toEqual({ state: 'DRY_RUN' });
      expect(mozilla.lines.at(-1)).toMatch(line);
      expect(mozilla.called()).toEqual(['addon', 'versions']);
    }
  });

  it('says what Mozilla refused and what to check, without the secret', async () => {
    for (const [answers, message] of [
      [{ addon: [{ httpStatus: 401, detail: 'Unknown issuer.' }] }, /401: Unknown issuer\.\nCheck AMO_API_KEY/],
      [{ addon: [addon], versions: [{ httpStatus: 403, detail: 'No.' }] }, /403: No\.\nDoes the API key belong to an author of add-on@test/],
      [
        { addon: [addon], versions: [live], upload: [valid], createVersion: [{ httpStatus: 400, license: ['Required.'], non_field_errors: ['Other.'] }] },
        /400: license: Required\.\nOther\.$/,
      ],
    ]) {
      const error = await fakeMozilla(answers).run().catch((e) => e);
      expect(error).toBeInstanceOf(StoreError);
      expect(error.message).toMatch(message);
      expect(error.message).not.toContain('test-secret');
    }
  });

  it("signs a new HS256 token for each call, for less than Mozilla's 5 minutes", () => {
    const now = 1_700_000_000_500;
    const [header, claims, signature] = signToken({ key: 'user:1:2', secret: 's', now }).split('.');
    const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString());
    expect(decode(header)).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(decode(claims)).toMatchObject({ iss: 'user:1:2', iat: 1_700_000_000, exp: 1_700_000_240 });
    expect(signature).toBe(createHmac('sha256', 's').update(`${header}.${claims}`).digest('base64url'));
    expect(decode(signToken({ key: 'k', secret: 's', now }).split('.')[1]).jti).not.toBe(decode(claims).jti);
  });

  it('has notes for the reviewers, with the build steps', () => {
    expect(readFileSync('store/firefox-reviewers.txt', 'utf8')).toMatch(/npm run package[\s\S]*<version>-firefox\.zip/);
  });
});
