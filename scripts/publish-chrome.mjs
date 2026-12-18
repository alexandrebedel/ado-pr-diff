// Uploads the Chrome package to the Chrome Web Store and submits it for review, with the store's V2 API:
// https://developer.chrome.com/docs/webstore/using-api
//   node scripts/publish-chrome.mjs <zip> [--dry-run]
// Reads CWS_ACCESS_TOKEN (an OAuth token with the chromewebstore scope: the release workflow gets one for a service
// account), CWS_PUBLISHER_ID and CWS_EXTENSION_ID. --dry-run checks the credentials, says what a real run would do,
// and changes nothing.
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { callApi, compareVersions, packageManifest, runCommand, StoreError } from './store.mjs';

const API = 'https://chromewebstore.googleapis.com';

/** The API calls for one item. `fetch` is there for the tests. */
export function storeClient({ token, publisherId, itemId, fetch = globalThis.fetch, timeout = 60_000, uploadTimeout = 300_000 }) {
  const item = `publishers/${publisherId}/items/${itemId}`;
  const call = (method, url, { body, type, limit = timeout } = {}) =>
    callApi(url, {
      name: `Chrome Web Store API, ${method} ${url.slice(url.lastIndexOf(':') + 1)}`,
      limit,
      refusal: apiError,
      fetch,
      method,
      headers: { Authorization: `Bearer ${token}`, ...(type && { 'Content-Type': type }) },
      body,
    });
  return {
    fetchStatus: () => call('GET', `${API}/v2/${item}:fetchStatus`),
    upload: (zip) => call('POST', `${API}/upload/v2/${item}:upload`, { body: zip, type: 'application/zip', limit: uploadTimeout }),
    publish: () => call('POST', `${API}/v2/${item}:publish`, { body: '{}', type: 'application/json' }),
  };
}

const HINTS = {
  401: 'The access token was refused: it needs the chromewebstore scope, and expires after a while.',
  403: "Is the service account's email added in the Developer Dashboard, in the publisher's Settings?",
  404: 'Check CWS_PUBLISHER_ID and CWS_EXTENSION_ID.',
};

function apiError(status, data, text) {
  const { error } = data;
  const what = error ? [error.status, error.message].filter(Boolean).join(': ') : text.slice(0, 500);
  const details = error?.details?.length ? JSON.stringify(error.details, null, 2) : '';
  return [`Chrome Web Store API, ${status}: ${what}`, details, HINTS[status]].filter(Boolean).join('\n');
}

/** The versions of a revision, one per release channel (two during a percentage rollout). */
const versionsOf = (revision) => (revision?.distributionChannels ?? []).map((channel) => channel.crxVersion).filter(Boolean);

const highest = (versions) => [...versions].sort(compareVersions).at(-1);

/** Submitted states that need nothing more from us. */
const SUBMITTED = ['PENDING_REVIEW', 'STAGED', 'PUBLISHED', 'PUBLISHED_TO_TESTERS'];

/**
 * What a run does with this status: { skip, state } when `version` is already there, {} to upload it.
 * Throws a StoreError when it can't go on.
 */
export function plan(status, version) {
  const published = versionsOf(status.publishedItemRevisionStatus);
  const submitted = status.submittedItemRevisionStatus;
  if (published.includes(version)) return { skip: `${version} is already published.`, state: 'PUBLISHED' };
  if (versionsOf(submitted).includes(version) && SUBMITTED.includes(submitted.state)) {
    return { skip: `${version} is already submitted.`, state: submitted.state };
  }
  if (submitted?.state === 'PENDING_REVIEW') {
    const waiting = highest(versionsOf(submitted)) ?? 'Another version';
    throw new StoreError(`${waiting} is still in review. Wait for it, or cancel it in the Developer Dashboard, then run this again.`);
  }
  const top = highest(published);
  if (top && compareVersions(version, top) <= 0) throw new StoreError(`${version} isn't above the published ${top}: bump the version.`);
  return {};
}

/**
 * Uploads `zip` (holding `version`) and submits it. Running it again for a version already submitted does nothing,
 * so a failed run can be run again.
 */
export async function release({ client, zip, version, dryRun = false, log = console.log, wait = sleep, pollEvery = 5000, pollFor = 300_000 }) {
  const status = await client.fetchStatus();
  const submitted = status.submittedItemRevisionStatus;
  log(`Published: ${versionsOf(status.publishedItemRevisionStatus).join(', ') || 'nothing'}`);
  if (submitted) log(`Submitted: ${versionsOf(submitted).join(', ') || '?'} (${submitted.state})`);
  if (status.takenDown) log('Warning: the item is taken down (see the dashboard).');
  if (status.warned) log('Warning: the item has a policy warning (see the dashboard).');

  let next;
  try {
    next = plan(status, version);
  } catch (error) {
    if (!dryRun || !(error instanceof StoreError)) throw error;
    log(`Dry run: the credentials work. A real run would stop: ${error.message}`);
    return { state: 'DRY_RUN' };
  }
  if (dryRun) {
    log(`Dry run: the credentials work. A real run would ${next.skip ? `skip it: ${next.skip}` : `upload ${version} and submit it for review.`}`);
    return { state: 'DRY_RUN' };
  }
  if (next.skip) {
    log(next.skip);
    return { state: next.state };
  }

  log(`Uploading ${version}...`);
  const upload = await client.upload(zip);
  let state = upload.uploadState;
  for (let waited = 0; state === 'IN_PROGRESS'; waited += pollEvery) {
    if (waited >= pollFor) throw new StoreError(`The upload was still in progress after ${pollFor / 1000} s.`);
    await wait(pollEvery);
    state = (await client.fetchStatus()).lastAsyncUploadState;
  }
  if (state !== 'SUCCEEDED') throw new StoreError(`The upload ended ${state ?? 'without a state'}.`);
  if (upload.crxVersion && upload.crxVersion !== version) {
    throw new StoreError(`The store read ${upload.crxVersion} in the package, not ${version}.`);
  }

  const submission = await client.publish();
  for (const warning of submission.warningInfo?.warnings ?? []) log(`Warning (${warning.reason}): ${warning.description}`);
  if (submission.state === 'REJECTED' || submission.state === 'CANCELLED') throw new StoreError(`The submission was ${submission.state}.`);
  log(`Submitted ${version} for review: ${submission.state}.`);
  return { state: submission.state };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const [zipPath] = args.filter((arg) => !arg.startsWith('--'));
  await runCommand({
    usage: 'node scripts/publish-chrome.mjs <zip> [--dry-run]',
    variables: ['CWS_ACCESS_TOKEN', 'CWS_PUBLISHER_ID', 'CWS_EXTENSION_ID'],
    ready: Boolean(zipPath),
    store: 'Chrome Web Store',
    async send() {
      const { version } = packageManifest(zipPath);
      const client = storeClient({
        token: process.env.CWS_ACCESS_TOKEN,
        publisherId: process.env.CWS_PUBLISHER_ID,
        itemId: process.env.CWS_EXTENSION_ID,
      });
      return { version, ...(await release({ client, zip: readFileSync(zipPath), version, dryRun: args.includes('--dry-run') })) };
    },
  });
}
