import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import type { Session } from '../ado/session';
import { snippetOf } from '../model/snippet';
import type { Thread } from '../model/types';
import { CodeSnippet } from './CodeSnippet';
import { useCodeSource } from './codeSource';
import type { CodeToggle } from './ThreadView';

interface WrittenCodeProps {
  thread: Thread;
  session: Session;
  language: string | null;
  children(code: ComponentChildren, toggle: CodeToggle | undefined): ComponentChildren;
}

const noop = () => undefined;

export function WrittenCode({ thread, session, language, children }: WrittenCodeProps) {
  const written = thread.written?.side === 'right' || thread.written?.side === 'left' ? thread.written : null;
  const [open, setOpen] = useState(false);
  const state = useCodeSource(session, written ?? thread, language, open && !!written);
  const lines = state.kind === 'ready' ? state.source.model.lines : null;
  const snippet = useMemo(() => (lines && written ? snippetOf(lines, written) : null), [lines, written]);
  if (!written) return <>{children(null, undefined)}</>;
  const code = open ? <CodeSnippet thread={written} state={state} snippet={snippet} onShown={noop} /> : null;
  return <>{children(code, { label: open ? 'Hide original diff' : 'View original diff', onToggle: () => setOpen(!open) })}</>;
}
