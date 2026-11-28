import { describe, expect, it } from 'vitest';
import { cleanMessage, dedupeIssues, issuesByPath } from '../src/content/model/build';
import type { BuildIssue } from '../src/content/model/types';

const issue = (source: string, line = 1, code = 'CS0104'): BuildIssue => ({ source, line, column: 1, code, severity: 'error', message: 'Ambiguous reference', build: 1 });

describe('build issues', () => {
  it('strips the location, kind and project from MSBuild messages', () => {
    expect(cleanMessage('Server\\App.Domain\\Foo.cs(12,5): error CS0104: Ambiguous reference [D:\\a\\1\\s\\Server\\App.Domain\\App.Domain.csproj]')).toBe(
      'Ambiguous reference',
    );
    expect(cleanMessage('Plain message')).toBe('Plain message');
  });

  it('matches relative and agent paths to pull request files', () => {
    const map = issuesByPath(
      [issue('Server\\App.Domain\\Foo.cs'), issue('D:\\a\\1\\s\\Server\\App.Api\\Bar.cs'), issue('Server\\Other\\Baz.cs')],
      ['/Server/App.Domain/Foo.cs', '/Server/App.Api/Bar.cs'],
    );
    expect(map.get('/Server/App.Domain/Foo.cs')).toHaveLength(1);
    expect(map.get('/Server/App.Api/Bar.cs')).toHaveLength(1);
    expect(map.size).toBe(2);
  });

  it('keeps one copy of issues reported by several projects', () => {
    expect(dedupeIssues([issue('Server/A.cs', 3), issue('Server\\A.cs', 3), issue('Server/A.cs', 4)])).toHaveLength(2);
  });
});
