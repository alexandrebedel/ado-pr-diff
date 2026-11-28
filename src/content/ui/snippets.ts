import { useEffect, useState } from 'preact/hooks';
import { highlightLines, type TokenLine } from '../model/highlight';
import { Lru } from '../model/lru';
import { highlightOffThread } from './prepare';

const cache = new Lru<TokenLine[]>(200, 50_000, (value) => value.length);

export function useTokens(lines: string[], language: string | null): TokenLine[] {
  const key = `${language ?? ''}\n${lines.join('\n')}`;
  const cached = language ? cache.get(key) : undefined;
  const [, setReady] = useState(0);

  useEffect(() => {
    if (!language || cache.get(key)) return;
    let alive = true;
    void highlightOffThread(lines, language).then((value) => {
      cache.set(key, value);
      if (alive) setReady((count) => count + 1);
    });
    return () => {
      alive = false;
    };
  }, [key]);

  return cached ?? highlightLines(lines, null);
}
