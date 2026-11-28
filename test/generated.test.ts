import { describe, expect, it } from 'vitest';
import { isGenerated } from '../src/content/model/generated';

describe('isGenerated', () => {
  it('recognizes lock files, generated sources and generated folders', () => {
    for (const path of [
      '/Apps/package-lock.json',
      '/Server/App/Properties/Resources.Designer.cs',
      '/Server/App/Model.g.cs',
      '/Apps/dist/main.min.js',
      '/src/content/ui/generated/icons.ts',
      '/Apps/__snapshots__/view.test.ts.snap',
    ]) {
      expect(isGenerated(path)).toBe(true);
    }
  });

  it('leaves regular sources alone', () => {
    for (const path of ['/Server/App/Designer.cs', '/Apps/src/package.json', '/Server/App/LockService.cs', '/Apps/src/generator.ts']) {
      expect(isGenerated(path)).toBe(false);
    }
  });
});
