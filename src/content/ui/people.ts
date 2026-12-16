import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AdoClient } from '../ado/api';
import { mentionedIds } from '../model/mentions';
import type { Thread } from '../model/types';
import type { People } from './context';

export function useCurrentUser(client: AdoClient): string | null {
  const [me, setMe] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    client
      .currentUser()
      .then((id) => {
        if (alive) setMe(id ? id.toLowerCase() : null);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [client]);

  return me;
}

export function usePeople(threads: Thread[], client: AdoClient): People {
  const [names, setNames] = useState<Record<string, string>>({});
  const namesRef = useRef(names);

  const remember = useCallback((found: Record<string, string>) => {
    const fresh = Object.entries(found)
      .map(([id, name]) => [id.toLowerCase(), name] as const)
      .filter(([id, name]) => !!name && namesRef.current[id] !== name);
    if (fresh.length === 0) return;
    namesRef.current = { ...namesRef.current, ...Object.fromEntries(fresh) };
    setNames(namesRef.current);
  }, []);

  useEffect(() => {
    const authors: Record<string, string> = {};
    for (const thread of threads) for (const comment of thread.comments) if (comment.authorId) authors[comment.authorId] = comment.author;
    remember(authors);
    const unknown = mentionedIds(threads.flatMap((thread) => thread.comments.map((comment) => comment.content))).filter((id) => !namesRef.current[id]);
    if (unknown.length === 0) return;
    let alive = true;
    client.resolvePeople(unknown).then(
      (found) => {
        if (alive) remember(found);
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [threads, client, remember]);

  return useMemo(() => ({ names, remember }), [names, remember]);
}
