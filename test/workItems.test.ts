import { describe, expect, it } from 'vitest';
import { threadLink } from '../src/content/model/links';
import { creatableTypes, workItemDraft, workItemUrl } from '../src/content/model/workItems';

const route = { origin: 'https://dev.azure.com', base: '/org', org: 'org', project: 'Project%20One', repo: 'repo', prId: 7, tab: 'files', path: null, comparison: null, line: null, discussion: null };

describe('conversation links', () => {
  it('points to the conversation in the Files tab', () => {
    expect(threadLink(route, '/src/My File.cs', 42)).toBe(
      'https://dev.azure.com/org/Project%20One/_git/repo/pullrequest/7?_a=files&path=/src/My%20File.cs&discussionId=42',
    );
  });

  it('points to the Overview tab without a file', () => {
    expect(threadLink(route, '', 42)).toBe('https://dev.azure.com/org/Project%20One/_git/repo/pullrequest/7?discussionId=42');
  });
});

describe('work items from a conversation', () => {
  it('keeps the types people can create', () => {
    const types = creatableTypes(
      [{ name: 'Bug', color: 'CC293D' }, { name: 'Task', color: 'nope' }, { name: 'Shared Steps' }, { name: 'Old', isDisabled: true }],
      [{ referenceName: 'Microsoft.HiddenCategory', workItemTypes: [{ name: 'Shared Steps' }] }],
    );
    expect(types).toEqual([
      { name: 'Bug', color: '#CC293D' },
      { name: 'Task', color: '' },
    ]);
  });

  it('summarizes the conversation with escaped comments', () => {
    const draft = workItemDraft(route, 'Fix <stuff>', '/a.cs', 3, [{ author: 'Ann', text: 'Use <b>this</b>\nplease' }]);
    expect(draft.title).toBe('[Address PR Comments] Fix <stuff>');
    expect(draft.description).toContain('7 Fix &lt;stuff&gt;');
    expect(draft.description).toContain('discussionId=3');
    expect(draft.description).toContain('Use &lt;b&gt;this&lt;/b&gt;<br>please');
    expect(draft.description).not.toContain('<b>this');
  });

  it('links a general comment by its number', () => {
    const { description } = workItemDraft(route, 'T', '', 3, []);
    expect(description).toContain('Comment: <a href="https://dev.azure.com/org/Project%20One/_git/repo/pullrequest/7?discussionId=3">#3</a>');
    expect(description).not.toContain('File:');
  });

  it('keeps the form URL short enough for Azure DevOps', () => {
    const accented = 'é'.repeat(3000);
    const draft = workItemDraft(route, 'T', '/a.cs', 3, [{ author: 'A', text: accented }, { author: 'B', text: 'dropped' }]);
    const url = workItemUrl(route, 'Bug', draft);
    expect(new URL(url).search.length).toBeLessThanOrEqual(2801);
    expect(draft.description).toContain('discussionId=3');
    expect(draft.description).toContain('é…');
    expect(draft.description).not.toContain('dropped');
  });

  it('never cuts a character in half', () => {
    const draft = workItemDraft(route, 'T', '/a.cs', 3, [{ author: 'A', text: '😀'.repeat(2000) }]);
    expect(() => workItemUrl(route, 'Bug', draft)).not.toThrow();
    expect(draft.description).toContain('😀…');
  });

  it('fits the title in a work item title', () => {
    const draft = workItemDraft(route, 'x'.repeat(400), '/a.cs', 3, []);
    expect(Array.from(draft.title)).toHaveLength(255);
    expect(draft.title.endsWith('…')).toBe(true);
  });

  it('opens the new work item form with the draft', () => {
    const url = new URL(workItemUrl(route, 'Product Backlog Item', { title: 'A & B', description: '<p>x</p>' }));
    expect(url.pathname).toBe('/org/Project%20One/_workitems/create/Product%20Backlog%20Item');
    expect(url.searchParams.get('[System.Title]')).toBe('A & B');
    expect(url.searchParams.get('[System.Description]')).toBe('<p>x</p>');
  });
});
