import { describe, expect, it } from 'vitest';
import { threadLink } from '../src/content/model/links';
import { creatableTypes, workItemDraft, workItemUrl } from '../src/content/model/workItems';

const route = { org: 'org', project: 'Project%20One', repo: 'repo', prId: 7, tab: 'files', path: null, comparison: null, line: null, discussion: null };

describe('conversation links', () => {
  it('points to the conversation in the Files tab', () => {
    expect(threadLink(route, '/src/My File.cs', 42)).toBe(
      'https://dev.azure.com/org/Project%20One/_git/repo/pullrequest/7?_a=files&path=/src/My%20File.cs&discussionId=42',
    );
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

  it('caps long conversations', () => {
    const long = 'x'.repeat(5000);
    const draft = workItemDraft(route, 'T', '/a.cs', 3, [{ author: 'A', text: long }, { author: 'B', text: 'dropped' }]);
    expect(draft.description).toContain('…');
    expect(draft.description).not.toContain('dropped');
  });

  it('opens the new work item form with the draft', () => {
    const url = new URL(workItemUrl(route, 'Product Backlog Item', { title: 'A & B', description: '<p>x</p>' }));
    expect(url.pathname).toBe('/org/Project%20One/_workitems/create/Product%20Backlog%20Item');
    expect(url.searchParams.get('[System.Title]')).toBe('A & B');
    expect(url.searchParams.get('[System.Description]')).toBe('<p>x</p>');
  });
});
