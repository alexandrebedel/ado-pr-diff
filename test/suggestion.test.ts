import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdoClient, type FileCommit } from '../src/content/ado/api';
import type { Session } from '../src/content/ado/session';
import { commitSuggestion } from '../src/content/ado/suggestions';
import { placeSuggestion, replaceLines } from '../src/content/model/suggestion';
import type { PullRequest, Thread } from '../src/content/model/types';
import { threadActions } from '../src/content/ui/threadActions';

describe('replaceLines', () => {
  it('keeps the line endings and the byte order mark of the file', () => {
    expect(replaceLines('﻿a\r\nb\r\nc\r\n', 0, 1, ['x', 'y'])).toBe('﻿x\r\ny\r\nb\r\nc\r\n');
    expect(replaceLines('a\nb\nc\n', 1, 2, ['x'])).toBe('a\nx\n');
  });

  it('keeps a last line without line ending', () => {
    expect(replaceLines('a\r\nb', 1, 1, ['x', 'y'])).toBe('a\r\nx\r\ny');
    expect(replaceLines('a', 0, 1, ['x', 'y'])).toBe('x\ny');
  });

  it('follows the ending of the replaced lines in a mixed file', () => {
    expect(replaceLines('a\nb\r\nc\n', 1, 1, ['x', 'y'])).toBe('a\nx\r\ny\r\nc\n');
  });
});

describe('placeSuggestion', () => {
  const shown = ['one', 'two', 'three', 'four'];
  const place = (latest: string[], before: string[], after: string[], start = 1, from = shown) => placeSuggestion(from, latest, { start, before, after });

  it('finds the lines where they are now', () => {
    expect(place(shown, ['two'], ['2'])).toEqual({ kind: 'ready', at: 1 });
    expect(place(['zero', ...shown], ['two'], ['2'])).toEqual({ kind: 'ready', at: 2 });
  });

  it('refuses lines that changed, or whose surroundings changed', () => {
    expect(place(['one', 'TWO', 'three', 'four'], ['two'], ['2'])).toEqual({ kind: 'changed' });
    expect(place(['one', '  two', 'three', 'four'], ['two'], ['2'])).toEqual({ kind: 'changed' });
    expect(place(['one', 'two', 'new', 'three', 'four'], ['two'], ['2'])).toEqual({ kind: 'changed' });
    expect(place([], ['two'], ['2'])).toEqual({ kind: 'changed' });
  });

  it('refuses a position that does not hold the commented lines', () => {
    expect(place(shown, ['three'], ['3'])).toEqual({ kind: 'changed' });
    expect(place(shown, ['four', 'five'], ['4'], 3)).toEqual({ kind: 'changed' });
    expect(place(shown, [], ['4'])).toEqual({ kind: 'changed' });
  });

  it('never takes an identical line elsewhere for the commented one', () => {
    expect(place(['y', 'x', 'b'], ['x'], ['y'], 0, ['x', 'x', 'b'])).toEqual({ kind: 'present' });
    const from = ['a() {', '  return null;', '}', '', 'b() {', '  return 1;', '}'];
    expect(place(['b() {', '  return null;', '}'], ['  return null;'], ['  return 2;'], 1, from)).toEqual({ kind: 'changed' });
  });

  it('sees a change that is already there', () => {
    expect(place(['one', '2', 'three', 'four'], ['two'], ['2'])).toEqual({ kind: 'present' });
    expect(place(['one', 'two', 'added', 'three', 'four'], ['two'], ['two', 'added'])).toEqual({ kind: 'present' });
    expect(place(['one', '  two', 'three', 'four'], ['two'], ['  two'])).toEqual({ kind: 'present' });
  });

  it('adds a line equal to the next one, and removes a line next to one that stays', () => {
    const from = ['if (x) {', '  foo();', '}', 'end'];
    expect(place(from, ['  foo();'], ['  foo();', '}'], 1, from)).toEqual({ kind: 'ready', at: 1 });
    expect(place(['// new', ...from], ['  foo();'], ['  foo();', '}'], 1, from)).toEqual({ kind: 'ready', at: 2 });
    expect(place(['zero', ...shown], ['two', 'three'], ['two'])).toEqual({ kind: 'ready', at: 2 });
  });

  it('never moves from one identical block to another', () => {
    const block = ['  image: web', '  port: 80', '  region: west', '  replicas: 1', '  cpu: 1', '  memory: 2', '  probe: on'];
    const from = ['dev:', ...block, 'prod:', ...block];
    expect(place(['prod:', ...block, 'dev:', ...block], ['  replicas: 1'], ['  replicas: 2'], 4, from)).toEqual({ kind: 'changed' });
    expect(place(['live:', ...block], ['  replicas: 1'], ['  replicas: 2'], 4, from)).toEqual({ kind: 'changed' });
    expect(place(['# new', ...from], ['  replicas: 1'], ['  replicas: 2'], 4, from)).toEqual({ kind: 'changed' });
    expect(place(from, ['  replicas: 1'], ['  replicas: 2'], 4, from)).toEqual({ kind: 'ready', at: 4 });
  });

  it('gives up when identical lines leave a doubt', () => {
    const blank = ['', '', '', '', '', '', '', ''];
    expect(place([...blank, 'end'], [''], ['', ''], 3, blank)).toEqual({ kind: 'changed' });
  });
});

const route = { origin: 'https://dev.azure.com', base: '/contoso', org: 'contoso', project: 'Shop', repo: 'shop', prId: 42, tab: 'files', path: null, comparison: null, line: null, discussion: null };

describe('suggestions of a moved thread', () => {
  const OLD = 'b'.repeat(40);
  const TIP = 'a'.repeat(40);
  const origin = ['int a() {', '  log();', '  return null;', '}', '', 'int b() {', '  log();', '  return 1;', '}'];
  const pr = { id: 42, title: 'Retry', active: true, fork: false, sourceBranch: 'feat/x' } as PullRequest;
  const written: Thread = {
    id: 1,
    status: 'active',
    path: '/a.ts',
    side: 'right',
    line: 3,
    startOffset: 1,
    endLine: 3,
    endOffset: 99,
    comments: [],
    mentions: {},
    context: { first: 1, second: 1 },
    origin: OLD,
  };

  function actionsFor(thread: Thread, latest: string[]) {
    const files: Record<string, string[]> = { [OLD]: origin, [TIP]: latest };
    const pushes: FileCommit[] = [];
    const session = {
      iterations: async () => [OLD, TIP].map((sourceCommit, i) => ({ id: i + 1, sourceCommit, commonCommit: 'base', date: '', description: '' })),
      forget: () => undefined,
      client: {
        pullRequest: async () => pr,
        branchTip: async () => TIP,
        fileAt: async (_: string, commit: string) => files[commit],
        sourceText: async (_: string, commit: string) => files[commit].map((line) => `${line}\n`).join(''),
        commitFile: async (push: FileCommit) => {
          pushes.push(push);
          return 'c'.repeat(40);
        },
      },
    } as unknown as Session;
    const { suggestions } = threadActions(thread, { session, route, pr, me: null, onCommitted: () => undefined, onThreadUpdated: () => undefined });
    return { suggestions, pushes };
  }

  it('never applies to another line that looks the same', async () => {
    const shown: Thread = { ...written, origin: undefined, written };
    const { suggestions, pushes } = actionsFor(shown, ['int b() {', '  log();', '  return null;', '}']);
    const versions = await suggestions?.compare();
    const edit = { start: suggestions?.start ?? 0, before: ['  return null;'], after: ['  return 0;'] };
    expect(placeSuggestion(versions?.shown ?? [], versions?.latest ?? [], edit)).toEqual({ kind: 'changed' });
    await expect(suggestions?.commit(edit.before, edit.after, 'Apply')).rejects.toThrow('has changed on feat/x');
    expect(pushes).toEqual([]);
  });

  it('commits where the commented line is now', async () => {
    const shown: Thread = { ...written, line: 5, endLine: 5, origin: undefined, written };
    const latest = ['// new', '', ...origin];
    const { suggestions, pushes } = actionsFor(shown, latest);
    expect([suggestions?.start, suggestions?.count]).toEqual([2, 1]);
    await expect(suggestions?.commit(['  return null;'], ['  return 0;'], 'Apply')).resolves.toMatchObject({ kind: 'committed' });
    expect(pushes.map((push) => push.text)).toEqual([latest.map((line, i) => `${i === 4 ? '  return 0;' : line}\n`).join('')]);
  });
});

describe('commitSuggestion', () => {
  const TIP = 'a'.repeat(40);
  const OLD = 'b'.repeat(40);
  const NEW = 'c'.repeat(40);
  const active = { pullRequestId: 42, title: 'Retry', status: 'active', sourceRefName: 'refs/heads/feat/x', targetRefName: 'refs/heads/main', repository: { id: 'r', project: { id: 'p' } } };
  const edit = { branch: 'feat/x', path: '/a.ts', version: OLD, start: 0, before: ['one'], after: ['1'], message: 'Apply suggestion to a.ts' };

  function serve(files: Record<string, string | Uint8Array<ArrayBuffer>>, refs = [{ name: 'refs/heads/feat/x-2', objectId: OLD }, { name: 'refs/heads/feat/x', objectId: TIP }], pr: object = active) {
    const pushes: unknown[] = [];
    vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
      const url = new URL(input, 'https://dev.azure.com');
      if (url.pathname.endsWith('/pullRequests/42')) return Response.json(pr);
      if (url.pathname.endsWith('/refs')) return Response.json({ value: refs });
      if (url.pathname.endsWith('/items')) return new Response(files[url.searchParams.get('versionDescriptor.version') ?? '']);
      pushes.push(JSON.parse(String(init.body)));
      return Response.json({ refUpdates: [{ newObjectId: NEW }] }, { status: 201 });
    });
    return pushes;
  }

  afterEach(() => vi.unstubAllGlobals());

  it('commits the exact bytes on top of the branch tip', async () => {
    const pushes = serve({ [OLD]: 'one\r\nété\r\n', [TIP]: '﻿new\r\none\r\nété\r\n' });
    await expect(commitSuggestion(new AdoClient(route), edit)).resolves.toEqual({ kind: 'committed', commit: NEW });
    const content = btoa(String.fromCharCode(...new TextEncoder().encode('﻿new\r\n1\r\nété\r\n')));
    expect(pushes).toEqual([
      {
        refUpdates: [{ name: 'refs/heads/feat/x', oldObjectId: TIP }],
        commits: [{ comment: edit.message, changes: [{ changeType: 'edit', item: { path: '/a.ts' }, newContent: { content, contentType: 'base64encoded' } }] }],
      },
    ]);
  });

  it('pushes nothing when the change is already there or no longer fits', async () => {
    const pushes = serve({ [OLD]: 'one\ntwo\n', [TIP]: '1\ntwo\n' });
    await expect(commitSuggestion(new AdoClient(route), edit)).resolves.toEqual({ kind: 'present' });
    serve({ [OLD]: 'one\ntwo\n', [TIP]: 'uno\ntwo\n' });
    await expect(commitSuggestion(new AdoClient(route), edit)).rejects.toThrow('has changed on feat/x');
    expect(pushes).toEqual([]);
  });

  it('pushes nothing once the pull request is closed', async () => {
    const pushes = serve({ [TIP]: 'one\n' }, undefined, { ...active, status: 'completed' });
    await expect(commitSuggestion(new AdoClient(route), { ...edit, version: TIP })).rejects.toThrow('no longer active');
    expect(pushes).toEqual([]);
  });

  it('pushes nothing for a missing branch or a file in another encoding', async () => {
    const pushes = serve({}, []);
    await expect(commitSuggestion(new AdoClient(route), edit)).rejects.toThrow('no longer exists');
    const latin = serve({ [OLD]: 'one\n', [TIP]: new Uint8Array([0x6f, 0x6e, 0x65, 0x0a, 0xe9]) });
    await expect(commitSuggestion(new AdoClient(route), edit)).rejects.toThrow('not UTF-8');
    expect([...pushes, ...latin]).toEqual([]);
  });
});
