import { useContext, useEffect, useState } from 'preact/hooks';
import { hunkHeader, type DiffLine } from '../model/diff';
import type { TokenLine } from '../model/highlight';
import { snippetRows, snippetWindow, type Snippet } from '../model/snippet';
import type { Thread } from '../model/types';
import { measure, ROW_HEIGHT, SIGN } from './DiffBody';
import { Icon } from './icons';
import type { CodeSource, CodeState } from './codeSource';
import { TabSize } from './context';
import { renderTokens } from './tokens';

const STEP = 20;
const HUNK_HEIGHT = 24;

function tokensOf(line: DiffLine, source: CodeSource): TokenLine {
  const tokens = line.newNo !== null ? source.newTokens?.[line.newNo - 1] : line.oldNo !== null ? source.oldTokens?.[line.oldNo - 1] : null;
  return tokens ?? [{ t: line.text, c: null }];
}

function Lines({ source, snippet }: { source: CodeSource; snippet: Snippet }) {
  const [up, setUp] = useState(0);
  const [down, setDown] = useState(0);
  const { lines } = source.model;
  const { from, to } = snippetWindow(lines.length, snippet, up, down);
  const shown = lines.slice(from, to);
  const tabSize = useContext(TabSize);
  const size = measure(shown, tabSize);
  return (
    <table class="diff unified" style={{ width: `max(100%, calc(${2 * size.digits + size.columns}ch + 72px))`, tabSize: String(tabSize) }}>
      <colgroup>
        <col style={{ width: `calc(${size.digits}ch + 20px)` }} />
        <col style={{ width: `calc(${size.digits}ch + 20px)` }} />
        <col />
      </colgroup>
      <tbody>
        <tr class="hunk">
          <td class="num exp" colSpan={2}>
            <span class="exp-pair">
              <button class="exp-btn" title="Show more lines above" aria-label="Show more lines above" disabled={from === 0} onClick={() => setUp(up + STEP)}>
                <Icon name="foldUp" />
              </button>
              <button class="exp-btn" title="Show more lines below" aria-label="Show more lines below" disabled={to === lines.length} onClick={() => setDown(down + STEP)}>
                <Icon name="foldDown" />
              </button>
            </span>
          </td>
          <td class="code hunk-text">{hunkHeader(lines, from, to)}</td>
        </tr>
        {shown.map((line, i) => {
          const index = from + i;
          const state = `${line.kind}${snippet.whole.has(index) ? ' commented' : ''}`;
          return (
            <tr key={index}>
              <td class={`num ${state}`}>{line.oldNo ?? ''}</td>
              <td class={`num ${state}`}>{line.newNo ?? ''}</td>
              <td class={`code ${state}`} data-sign={SIGN[line.kind]}>
                {renderTokens(tokensOf(line, source), [
                  { ranges: line.marks ?? [], className: 'x' },
                  { ranges: snippet.parts.get(index) ?? [], className: 'cr' },
                ])}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

interface CodeSnippetProps {
  thread: Thread;
  state: CodeState;
  snippet: Snippet | null;
  onShown(): void;
}

export function CodeSnippet({ thread, state, snippet, onShown }: CodeSnippetProps) {
  useEffect(onShown, []);

  if (state.kind === 'failed') {
    return (
      <p class="snippet-note">
        <span class="error-text">Could not load the code: {state.message}</span>
        <button class="link" onClick={state.retry}>
          Retry
        </button>
      </p>
    );
  }
  if (state.kind === 'loading') return <div class="snippet" style={{ height: `${HUNK_HEIGHT + snippetRows(thread) * ROW_HEIGHT}px` }} aria-busy="true" />;
  if (state.kind === 'missing' || !snippet) return null;
  return (
    <div class="snippet">
      <Lines source={state.source} snippet={snippet} />
    </div>
  );
}
