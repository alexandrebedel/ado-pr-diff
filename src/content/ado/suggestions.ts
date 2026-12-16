import { splitLines } from '../model/diff';
import { placeSuggestion, replaceLines, type SuggestedEdit } from '../model/suggestion';
import type { AdoClient } from './api';

export interface SuggestionCommit extends SuggestedEdit {
  branch: string;
  path: string;
  version: string;
  message: string;
}

export type AppliedSuggestion = { kind: 'committed'; commit: string | null } | { kind: 'present' };

export async function commitSuggestion(client: AdoClient, { branch, path, version, message, ...edit }: SuggestionCommit): Promise<AppliedSuggestion> {
  const pr = await client.pullRequest();
  if (!pr.active) throw new Error('This pull request is no longer active, so nothing was committed.');
  const tip = await client.branchTip(branch);
  if (!tip) throw new Error(`The branch ${branch} no longer exists.`);
  const text = await client.sourceText(path, tip);
  const latest = splitLines(text);
  const shown = version.toLowerCase() === tip.toLowerCase() ? latest : await client.fileAt(path, version);
  const place = placeSuggestion(shown ?? [], latest, edit);
  if (place.kind === 'present') return { kind: 'present' };
  if (place.kind === 'changed') throw new Error(`The code around these lines has changed on ${branch}, or appears there more than once, so nothing was committed.`);
  const next = replaceLines(text, place.at, edit.before.length, edit.after);
  return { kind: 'committed', commit: await client.commitFile({ branch, tip, path, text: next, message }) };
}
