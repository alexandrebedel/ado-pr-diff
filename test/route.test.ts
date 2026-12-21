import { describe, expect, it } from 'vitest';
import { isAzureOrigin, orgBase } from '../src/content/ado/hosts';
import { parsePrRoute, routeKey } from '../src/content/ado/route';
import { pullRequestLink } from '../src/content/model/links';

describe('parsePrRoute', () => {
  it('reads a pull request URL', () => {
    const route = parsePrRoute('https://dev.azure.com/org/Project%20One/_git/repo/pullrequest/123?_a=files&path=/src/a.cs');
    expect(route).toEqual({ origin: 'https://dev.azure.com', base: '/org', org: 'org', project: 'Project%20One', repo: 'repo', prId: 123, tab: 'files', path: '/src/a.cs', comparison: null, line: null, discussion: null });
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

  it('reads a pull request URL on the visualstudio.com address of an organization', () => {
    const route = parsePrRoute('https://contoso.visualstudio.com/Shop/_git/shop/pullrequest/42?_a=files');
    expect(route).toMatchObject({ origin: 'https://contoso.visualstudio.com', base: '', org: 'contoso', project: 'Shop', repo: 'shop', prId: 42, tab: 'files' });
    expect(route && routeKey(route)).toBe('contoso/Shop/shop/42');
    expect(route && pullRequestLink(route)).toBe('https://contoso.visualstudio.com/Shop/_git/shop/pullrequest/42');
    expect(parsePrRoute('https://contoso.visualstudio.com/DefaultCollection/Shop/_git/shop/pullrequest/42')).toMatchObject({ base: '', project: 'Shop', repo: 'shop' });
  });

  it('rejects other hosts, other pages and invalid URLs', () => {
    expect(parsePrRoute('https://example.com/org/p/_git/r/pullrequest/1')).toBeNull();
    expect(parsePrRoute('https://contoso.visualstudio.com.example.com/p/_git/r/pullrequest/1')).toBeNull();
    expect(parsePrRoute('https://app.vssps.visualstudio.com/p/_git/r/pullrequest/1')).toBeNull();
    expect(parsePrRoute('https://contoso.visualstudio.com/org/p/_git/r/pullrequest/1')).toBeNull();
    expect(parsePrRoute('https://dev.azure.com/org/p/_git/r/pullrequests')).toBeNull();
    expect(parsePrRoute('not a url')).toBeNull();
  });
});

describe('Azure DevOps hosts', () => {
  it('knows dev.azure.com and the visualstudio.com addresses', () => {
    expect(isAzureOrigin('https://dev.azure.com')).toBe(true);
    expect(isAzureOrigin('https://contoso.visualstudio.com')).toBe(true);
    expect(isAzureOrigin('http://contoso.visualstudio.com')).toBe(false);
    expect(isAzureOrigin('https://contoso.visualstudio.com.example.com')).toBe(false);
    expect(isAzureOrigin('https://example.com')).toBe(false);
  });

  it('reaches an organization only from its own address', () => {
    expect(orgBase('contoso', 'dev.azure.com')).toBe('/contoso');
    expect(orgBase('Contoso', 'contoso.visualstudio.com')).toBe('');
    expect(orgBase('fabrikam', 'contoso.visualstudio.com')).toBeNull();
    expect(orgBase('contoso', 'example.com')).toBeNull();
  });
});
