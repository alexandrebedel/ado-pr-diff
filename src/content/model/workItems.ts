import { pullRequestLink, threadLink } from './links';
import type { PrRoute } from './types';

const MAX_QUERY = 2800;
const MAX_TITLE = 255;
const ELLIPSIS = '…';

export interface WorkItemType {
  name: string;
  color: string;
}

export interface WorkItemDraft {
  title: string;
  description: string;
}

export interface RawWorkItemType {
  name: string;
  color?: string;
  isDisabled?: boolean;
}

export interface RawWorkItemTypeCategory {
  referenceName: string;
  workItemTypes?: Array<{ name: string }>;
}

export function creatableTypes(types: readonly RawWorkItemType[], categories: readonly RawWorkItemTypeCategory[]): WorkItemType[] {
  const hidden = new Set(
    categories.filter((category) => category.referenceName === 'Microsoft.HiddenCategory').flatMap((category) => (category.workItemTypes ?? []).map((type) => type.name)),
  );
  return types
    .filter((type) => !type.isDisabled && !hidden.has(type.name))
    .map((type) => ({ name: type.name, color: type.color && /^[0-9a-f]{6}$/i.test(type.color) ? `#${type.color}` : '' }));
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function workItemDraft(
  route: PrRoute,
  title: string,
  path: string,
  threadId: number,
  comments: ReadonlyArray<{ author: string; text: string }>,
): WorkItemDraft {
  const draft = { title: clip(`[Address PR Comments] ${title}`, MAX_TITLE), description: '' };
  const fits = (description: string) => draftQuery({ title: draft.title, description }).length <= MAX_QUERY;
  const links = [
    `<p>Pull request: <a href="${escapeHtml(pullRequestLink(route))}">${escapeHtml(`${route.prId} ${title}`)}</a></p>`,
    `<p>${path ? 'File' : 'Comment'}: <a href="${escapeHtml(threadLink(route, path, threadId))}">${escapeHtml(path || `#${threadId}`)}</a></p>`,
  ];
  for (const link of links) if (fits(draft.description + link)) draft.description += link;
  for (const comment of comments) {
    const whole = draft.description + commentHtml(comment.author, comment.text);
    if (fits(whole)) {
      draft.description = whole;
      continue;
    }
    const chars = Array.from(comment.text);
    let low = 0;
    let high = chars.length;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (fits(draft.description + commentHtml(comment.author, `${chars.slice(0, middle).join('')}${ELLIPSIS}`))) low = middle;
      else high = middle - 1;
    }
    if (low > 0) draft.description += commentHtml(comment.author, `${chars.slice(0, low).join('')}${ELLIPSIS}`);
    break;
  }
  return draft;
}

export function workItemUrl(route: PrRoute, type: string, draft: WorkItemDraft): string {
  return `https://dev.azure.com/${route.org}/${route.project}/_workitems/create/${encodeURIComponent(type)}?${draftQuery(draft)}`;
}

function draftQuery(draft: WorkItemDraft): string {
  return `[System.Title]=${encodeURIComponent(draft.title)}&[System.Description]=${encodeURIComponent(draft.description)}`;
}

function commentHtml(author: string, text: string): string {
  return `<p><b>${escapeHtml(author)}</b></p><p>${escapeHtml(text).replace(/\r?\n/g, '<br>')}</p>`;
}

function clip(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}${ELLIPSIS}` : text;
}
