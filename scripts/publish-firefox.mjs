// Uploads the Firefox package and its source code to addons.mozilla.org and submits them for review, with Mozilla's API:
// https://mozilla.github.io/addons-server/topics/api/addons.html
//   node scripts/publish-firefox.mjs <zip> <source zip> [--dry-run]
// Reads AMO_API_KEY and AMO_API_SECRET (the "JWT issuer" and "JWT secret" of
// https://addons.mozilla.org/developers/addon/api/key/). --dry-run checks the credentials, says what a real run would
// do, and changes nothing.
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { callApi, compareVersions, packageManifest, runCommand, StoreError } from './store.mjs';

const API = 'https://addons.mozilla.org/api/v5/addons';

/** A token for one call: Mozilla takes each token ID once, for 5 minutes at most. */
export function signToken({ key, secret, now = Date.now() }) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const iat = Math.floor(now / 1000);
  const token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ iss: key, jti: randomUUID(), iat, exp: iat + 240 })}`;
  return `${token}.${createHmac('sha256', secret).update(token).digest('base64url')}`;
}

function form(fields) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    if (typeof value === 'string') data.set(name, value);
    else data.set(name, new Blob([value], { type: 'application/zip' }), `${name}.zip`);
  }
  return data;
}

/** The API calls for the add-on `id`. `fetch` is there for the tests. */
export function addonClient({ key, secret, id, fetch = globalThis.fetch, timeout = 60_000, uploadTimeout = 180_000 }) {
  const addon = `${API}/addon/${encodeURIComponent(id)}/`;
  const call = (method, url, { body, type, limit = timeout } = {}) =>
    callApi(url, {
      name: `addons.mozilla.org API, ${method} ${url.slice(API.length)}`,
      limit,
      refusal: (status, data, text) => apiError(status, data, text, id),
      fetch,
      method,
      // No type for a form: fetch sets it, with the boundary.
      headers: { Authorization: `JWT ${signToken({ key, secret })}`, Accept: 'application/json', ...(type && { 'Content-Type': type }) },
      body,
    });
  return {
    addon: () => call('GET', addon),
    // The latest listed versions, reviewed or not. Only an author gets them, so this checks the credentials too.
    versions: async () => (await call('GET', `${addon}versions/?filter=all_without_unlisted`)).results ?? [],
    upload: (zip) => call('POST', `${API}/upload/`, { body: form({ channel: 'listed', upload: zip }), limit: uploadTimeout }),
    uploadStatus: (uuid) => call('GET', `${API}/upload/${uuid}/`),
    createVersion: (version) => call('POST', `${addon}versions/`, { body: JSON.stringify(version), type: 'application/json' }),
    addSource: (versionId, source) => call('PATCH', `${addon}versions/${versionId}/`, { body: form({ source }), limit: uploadTimeout }),
  };
}

/** Refusals come as { detail }, or as lists of messages per field. */
function apiError(status, data, text, id) {
  const said = (messages) => [messages].flat().map((message) => (typeof message === 'string' ? message : JSON.stringify(message))).join(' ');
  const fields = Object.entries(data).map(([field, messages]) => (field === 'non_field_errors' ? said(messages) : `${field}: ${said(messages)}`));
  const hints = {
    401: 'Check AMO_API_KEY and AMO_API_SECRET.',
    403: `Does the API key belong to an author of ${id}?`,
    404: `Is ${id} on addons.mozilla.org?`,
  };
  const what = data.detail ?? (fields.join('\n') || text.slice(0, 500));
  return [`addons.mozilla.org API, ${status}: ${what}`, hints[status]].filter(Boolean).join('\n');
}

/**
 * What a run does with the add-on's versions: {} to upload `version`, { sourceFor, state } when it's there without
 * its source code (a run that stopped halfway), { skip, state } when there's nothing left to do.
 * Throws a StoreError when it can't go on.
 */
export function plan(versions, version) {
  const same = versions.find((v) => v.version === version);
  if (same) {
    const state = same.file.status;
    if (state === 'disabled') {
      throw new StoreError(`${version} was rejected or disabled, and Mozilla takes a version number once: bump the version.`);
    }
    if (!same.source && same.is_source_editable) return { sourceFor: same.id, state };
    return { skip: `${version} is already ${state === 'public' ? 'published' : 'submitted'}.`, state };
  }
  const above = versions.find((v) => v.file.status === 'public' && compareVersions(version, v.version) <= 0);
  if (above) throw new StoreError(`${version} isn't above the published ${above.version}: bump the version.`);
  return {};
}

/** Uploads the package, and waits for Mozilla's automatic checks. Returns the upload's ID. */
async function uploadPackage({ client, zip, version, wait, pollEvery, pollFor }) {
  let upload = await client.upload(zip);
  for (let waited = 0; !upload.processed; waited += pollEvery) {
    if (waited >= pollFor) throw new StoreError(`Mozilla was still checking the package after ${pollFor / 1000} s.`);
    await wait(pollEvery);
    upload = await client.uploadStatus(upload.uuid);
  }
  if (!upload.valid) {
    const errors = (upload.validation?.messages ?? [])
      .filter((message) => message.type === 'error')
      .map((message) => `- ${message.file ? `${message.file}: ` : ''}${message.message}`);
    throw new StoreError(["Mozilla's checks refused the package.", ...errors].join('\n'));
  }
  if (upload.version !== version) throw new StoreError(`Mozilla read ${upload.version} in the package, not ${version}.`);
  return upload.uuid;
}

/**
 * Uploads `zip` (holding `version`), submits it, and adds its `source` code. Running it again only does what's
 * missing, so a failed run can be run again.
 */
export async function release({
  client,
  zip,
  source,
  version,
  reviewerNotes,
  releaseNotes,
  dryRun = false,
  log = console.log,
  wait = sleep,
  pollEvery = 5000,
  pollFor = 600_000,
}) {
  const addon = await client.addon();
  const versions = await client.versions();
  for (const v of versions.slice(0, 3)) log(`On addons.mozilla.org: ${v.version} (${v.file.status})`);

  let next;
  try {
    next = plan(versions, version);
  } catch (error) {
    if (!dryRun || !(error instanceof StoreError)) throw error;
    log(`Dry run: the credentials work. A real run would stop: ${error.message}`);
    return { state: 'DRY_RUN' };
  }
  if (dryRun) {
    const action = next.sourceFor ? `add the source code of ${version}.` : `upload ${version} and submit it for review.`;
    log(`Dry run: the credentials work. A real run would ${next.skip ? `skip it: ${next.skip}` : action}`);
    return { state: 'DRY_RUN' };
  }
  if (next.skip) {
    log(next.skip);
    return { state: next.state };
  }

  let { sourceFor: id, state } = next;
  if (!id) {
    log(`Uploading ${version}...`);
    const upload = await uploadPackage({ client, zip, version, wait, pollEvery, pollFor });
    // The license carries over from the previous version. The API takes the source code in a call of its own.
    const created = await client.createVersion({
      upload,
      compatibility: ['firefox'], // desktop only, not Android
      approval_notes: reviewerNotes,
      release_notes: { [addon.default_locale ?? 'en-US']: releaseNotes },
    });
    id = created.id;
    state = created.file.status;
    log(`Submitted ${version} for review: ${state}. ${created.edit_url ?? ''}`);
  }
  await client.addSource(id, source);
  log(`Added the source code of ${version}.`);
  return { state };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const [zipPath, sourcePath] = args.filter((arg) => !arg.startsWith('--'));
  await runCommand({
    usage: 'node scripts/publish-firefox.mjs <zip> <source zip> [--dry-run]',
    variables: ['AMO_API_KEY', 'AMO_API_SECRET'],
    ready: Boolean(zipPath && sourcePath),
    store: 'addons.mozilla.org',
    async send() {
      const manifest = packageManifest(zipPath);
      const { version } = manifest;
      const id = manifest.browser_specific_settings?.gecko?.id;
      if (!id) throw new StoreError(`${zipPath} isn't the Firefox package: no add-on ID in its manifest.`);
      const notes = readFileSync(new URL('../store/firefox-reviewers.txt', import.meta.url), 'utf8');
      const result = await release({
        client: addonClient({ key: process.env.AMO_API_KEY, secret: process.env.AMO_API_SECRET, id }),
        zip: readFileSync(zipPath),
        source: readFileSync(sourcePath),
        version,
        reviewerNotes: notes.trim().replaceAll('<version>', version),
        releaseNotes: `What's new: ${manifest.homepage_url}/releases/tag/v${version}`,
        dryRun: args.includes('--dry-run'),
      });
      return { version, ...result };
    },
  });
}
