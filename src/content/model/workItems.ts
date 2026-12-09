import { pullRequestLink, threadLink } from './links';
import type { PrRoute } from './types';

const MAX_COMMENT_TEXT = 4000;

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
  let budget = MAX_COMMENT_TEXT;
  const parts = [
    `<p>Pull request: <a href="${escapeHtml(pullRequestLink(route))}">${escapeHtml(`${route.prId} ${title}`)}</a></p>`,
    `<p>File: <a href="${escapeHtml(threadLink(route, path, threadId))}">${escapeHtml(path)}</a></p>`,
  ];
  for (const comment of comments) {
    if (budget <= 0) break;
    const text = comment.text.length > budget ? `${comment.text.slice(0, budget)}…` : comment.text;
    budget -= text.length;
    parts.push(`<p><b>${escapeHtml(comment.author)}</b></p>`, `<p>${escapeHtml(text).replace(/\r?\n/g, '<br>')}</p>`);
  }
  return { title: `[Address PR Comments] ${title}`, description: parts.join('') };
}

export function workItemUrl(route: PrRoute, type: string, draft: WorkItemDraft): string {
  const query = [`[System.Title]=${encodeURIComponent(draft.title)}`, `[System.Description]=${encodeURIComponent(draft.description)}`].join('&');
  return `https://dev.azure.com/${route.org}/${route.project}/_workitems/create/${encodeURIComponent(type)}?${query}`;
}
