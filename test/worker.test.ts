import { describe, expect, it } from 'vitest';
import { computeDiff } from '../src/content/model/diff';
import { highlightLines } from '../src/content/model/highlight';
import { handle } from '../src/worker/handle';

describe('worker handle', () => {
  it('returns the same results as the main thread', () => {
    const before = ['int a = 1;', 'return a;'];
    const after = ['int a = 2;', 'return a;'];
    expect(handle({ type: 'highlight', lines: after, language: 'csharp' })).toEqual(highlightLines(after, 'csharp'));
    expect(handle({ type: 'diff', oldLines: before, newLines: after, ignoreWhitespace: false })).toEqual(computeDiff(before, after));
    expect(handle({ type: 'stats', oldLines: before, newLines: after })).toEqual({ added: 1, deleted: 1 });
  });

  it('survives a structured clone like a worker message', () => {
    const model = handle({ type: 'diff', oldLines: ['a'], newLines: ['b'], ignoreWhitespace: false });
    expect(structuredClone(model)).toEqual(model);
  });
});
