import { createContext } from 'preact';
import { useContext, useMemo } from 'preact/hooks';
import { DEFAULT_SETTINGS } from '../settings';

export const ScrollRoot = createContext<HTMLElement | null>(null);

export const TabSize = createContext(DEFAULT_SETTINGS.tabSize);

export interface People {
  names: Record<string, string>;
  remember(names: Record<string, string>): void;
}

export const PeopleContext = createContext<People>({ names: {}, remember: () => undefined });

export function useMentionNames(extra: Record<string, string>): Record<string, string> {
  const { names } = useContext(PeopleContext);
  return useMemo(() => (Object.keys(extra).length > 0 ? { ...names, ...extra } : names), [names, extra]);
}
