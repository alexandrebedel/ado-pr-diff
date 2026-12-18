// What publish-chrome.mjs and publish-firefox.mjs share.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';

/** A refusal from a store, or a state the release can't go on from. */
export class StoreError extends Error {}

/**
 * One API call, answered in JSON. `name` says which call it is in the errors, `limit` is how long to wait in ms,
 * and `refusal(status, data, text)` words an answer that isn't a success.
 */
export async function callApi(url, { name, limit, refusal, fetch, ...init }) {
  let response;
  let text;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(limit) });
    text = await response.text();
  } catch (error) {
    if (error?.name === 'TimeoutError') throw new StoreError(`${name}: no answer after ${limit / 1000} s.`);
    if (error instanceof TypeError) {
      const cause = error.cause?.message ?? error.cause ?? '';
      throw new StoreError(`${name}: ${error.message}${cause ? ` (${cause})` : ''}`);
    }
    throw error;
  }
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {}
  if (!response.ok) throw new StoreError(refusal(response.status, data, text));
  return data;
}

/** Negative, zero or positive, like a sort comparator. 1.2 and 1.2.0 are equal. */
export function compareVersions(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 4; i++) {
    const difference = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}

/** The manifest in the package, checked against package.json's version before anything is sent. */
export function packageManifest(zipPath) {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  let manifest;
  try {
    manifest = JSON.parse(execFileSync('unzip', ['-p', zipPath, 'manifest.json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
  } catch {
    throw new StoreError(`${zipPath}: no readable manifest.json in it.`);
  }
  if (manifest.version !== version) {
    throw new StoreError(`${zipPath} holds version ${manifest.version}, and package.json says ${version}.`);
  }
  return manifest;
}

/**
 * Runs `send` with the variables it needs, and adds its result to the GitHub run's summary.
 * A StoreError ends the command with its message, and no stack.
 */
export async function runCommand({ usage, variables, ready, store, send }) {
  const missing = variables.filter((name) => !process.env[name]);
  if (!ready || missing.length) {
    console.error(`Usage: ${usage}`);
    if (missing.length) console.error(`Missing: ${missing.join(', ')}`);
    process.exitCode = 1;
    return;
  }
  try {
    const { version, state } = await send();
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${store}: ${version}, ${state}\n`);
  } catch (error) {
    if (!(error instanceof StoreError)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  }
}
