import { describe, expect, it } from 'vitest';
import { parsePrRoute, routeKey } from '../src/content/ado/route';

describe('parsePrRoute', () => {
  it('reads a pull request URL', () => {
    const route = parsePrRoute('https://dev.azure.com/org/Project%20One/_git/repo/pullrequest/123?_a=files&path=/src/a.cs');
    expect(route).toEqual({ org: 'org', project: 'Project%20One', repo: 'repo', prId: 123, tab: 'files', path: '/src/a.cs', comparison: null, line: null, discussion: null });
    expect(route && routeKey(route)).toBe('org/Project%20One/repo/123');
  });

  it('reads the updates and lines of a link', () => {
    const route = parsePrRoute('https://dev.azure.com/org/p/_git/r/pullrequest/3?_a=files&path=/a.cs&iteration=4&base=2&line=L5-9');
    expect(route).toMatchObject({ path: '/a.cs', comparison: { base: 2, target: 4 }, line: { side: 'left', start: 5, end: 9 } });
  });

  it('reads the conversation of a link', () => {
    expect(parsePrRoute('https://dev.azure.com/org/p/_git/r/pullRequest/3?_a=files&path=/a.cs&discussionId=314246')?.discussion).toBe(314246);
    expect(parsePrRoute('https://dev.azure.com/org/p/_git/r/pullrequest/3?discussionId=abc')?.discussion).toBeNull();
  });

  it('defaults to the overview tab', () => {
    expect(parsePrRoute('https://dev.azure.com/org/p/_git/r/pullrequest/1/')?.tab).toBe('overview');
  });

  it('rejects other hosts, other pages and invalid URLs', () => {
    expect(parsePrRoute('https://example.com/org/p/_git/r/pullrequest/1')).toBeNull();
    expect(parsePrRoute('https://dev.azure.com/org/p/_git/r/pullrequests')).toBeNull();
    expect(parsePrRoute('not a url')).toBeNull();
  });
});
