import type { ComponentChildren } from 'preact';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { computeDiff } from '../model/diff';
import { languageForFence } from '../model/highlight';
import { commonIndent, cutTokens, shiftRanges } from '../model/indent';
import { isAttachmentUrl, parseMarkdown, type ElementNode, type Node } from '../model/markdown';
import { appliedRange, applySuggestion, isPartial, rangesByLine, type Anchor } from '../model/selection';
import { placeSuggestion, type SuggestedEdit, type SuggestionPlace } from '../model/suggestion';
import { TabSize } from './context';
import { hasFocusOrNone } from './focus';
import { Icon } from './icons';
import { useTokens } from './snippets';
import { CommitForm, useAttempt, type SuggestionActions } from './SuggestionCommit';
import { renderTokens } from './tokens';
const SIGN = { add: '+', del: '-', ctx: ' ' } as const;

const SHORT_COMMIT = 8;
const MIN_HANG = 4;

interface RenderContext {
  language: string | null;
  anchor: Anchor | null;
  suggestions: SuggestionActions | null;
  suggestionKey: string;
  linked: boolean;
}

function AnchorRows({ lines, language, kind, range, className }: { lines: string[]; language: string | null; kind: 'add' | 'ctx'; range: [number, number] | null; className: string }) {
  const tokens = useTokens(lines, language);
  const ranges = range ? rangesByLine(lines, range[0], range[1]) : [];
  const indent = commonIndent(lines);
  return (
    <>
      {tokens.map((line, index) => (
        <tr key={index}>
          <td class={`code ${kind}`} data-sign={SIGN[kind]}>
            {renderTokens(cutTokens(line, indent), [{ ranges: shiftRanges(ranges[index] ?? [], indent), className }])}
          </td>
        </tr>
      ))}
    </>
  );
}

function SuggestionRows({ value, context }: { value: string; context: RenderContext }) {
  const { anchor, language } = context;
  const applied = appliedRange(anchor, value);
  if (anchor && applied) return <AnchorRows lines={anchor.text.split('\n')} language={language} kind="add" range={applied} className="x" />;
  if (!anchor) return <AnchorRows lines={value.split('\n')} language={language} kind="add" range={null} className="x" />;
  const lines = anchor.text.split('\n');
  const after = applySuggestion(anchor, value);
  if (after.join('\n') === anchor.text) {
    return <AnchorRows lines={lines} language={language} kind="ctx" range={isPartial(anchor) ? [anchor.start, anchor.end] : null} className="cr" />;
  }
  return <SuggestionDiff lines={lines} after={after} language={language} />;
}

function SuggestionDiff({ lines, after, language }: { lines: string[]; after: string[]; language: string | null }) {
  const model = useMemo(() => computeDiff(lines, after), [lines.join('\n'), after.join('\n')]);
  const before = useTokens(lines, language);
  const next = useTokens(after, language);
  const indent = commonIndent([...lines, ...after]);
  return (
    <>
      {model.lines.map((line, index) => {
        const tokens = line.kind === 'del' || line.newNo === null ? before[(line.oldNo ?? 1) - 1] : next[line.newNo - 1];
        return (
          <tr key={index}>
            <td class={`code ${line.kind}`} data-sign={SIGN[line.kind]}>
              {renderTokens(cutTokens(tokens ?? [], indent), [{ ranges: shiftRanges(line.marks ?? [], indent), className: 'x' }])}
            </td>
          </tr>
        );
      })}
    </>
  );
}

function CodeBlock({ value, language }: { value: string; language: string | null }) {
  const tokens = useTokens(value.split('\n'), language);
  return (
    <pre>
      <code>{tokens.flatMap((line, index) => (index ? ['\n', ...renderTokens(line)] : renderTokens(line))) as ComponentChildren}</code>
    </pre>
  );
}

function Suggestion({ value, context }: { value: string; context: RenderContext }) {
  const { anchor, suggestions } = context;
  const [attempt, onAttempt] = useAttempt(`${context.suggestionKey}|${value}`);
  const box = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);
  const refocus = useRef(false);
  const tabSize = useContext(TabSize);
  const [compared, setCompared] = useState<{ edit: SuggestedEdit; kind: SuggestionPlace['kind'] } | null>(null);

  const edit = useMemo(() => {
    if (!suggestions || !anchor) return null;
    const before = anchor.text.split('\n');
    const after = applySuggestion(anchor, value);
    return before.length === suggestions.count && after.join('\n') !== anchor.text ? { start: suggestions.start, before, after } : null;
  }, [anchor?.text, anchor?.start, anchor?.end, value, suggestions?.start, suggestions?.count]);

  useEffect(() => {
    if (!edit || !suggestions) return;
    let alive = true;
    const settle = (kind: SuggestionPlace['kind']) => {
      if (alive) setCompared({ edit, kind });
    };
    suggestions.compare().then(
      (versions) => versions && settle(placeSuggestion(versions.shown, versions.latest, edit).kind),
      () => settle('ready'),
    );
    return () => {
      alive = false;
    };
  }, [edit]);

  const place = compared && compared.edit === edit ? compared.kind : null;

  const form = attempt && 'message' in attempt ? attempt : null;
  const applied = attempt && !form ? attempt : null;
  const done = !!applied || place === 'present' || !!appliedRange(anchor, value);
  const ready = !done && (place === 'ready' || !!form) ? edit : null;

  useLayoutEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    (mark.current ?? button.current)?.focus();
  }, [attempt]);

  return (
    <div ref={box} class="suggestion">
      <p class="suggestion-title">
        <Icon name="fileDiff" />
        Suggested change
        {done && (
          <span ref={mark} class="applied" tabIndex={-1}>
            {applied?.kind === 'committed' ? `Committed${applied.commit ? ` in ${applied.commit.slice(0, SHORT_COMMIT)}` : ''}` : 'Applied'}
          </span>
        )}
        {!done && !ready && place === 'changed' && (
          <span class="outdated" title="The code around these lines has changed since, or appears more than once, so this has to be applied by hand.">
            Outdated
          </span>
        )}
        {ready && !form && suggestions && (
          <button
            ref={button}
            class="btn"
            onClick={() => {
              opened.current = true;
              onAttempt({ kind: 'editing', message: suggestions.message, error: null });
            }}
          >
            Apply change
          </button>
        )}
      </p>
      <table class="diff sdiff" style={{ tabSize: String(tabSize), '--hang': `${Math.max(MIN_HANG, tabSize)}ch` }}>
        <tbody>
          <SuggestionRows value={value} context={context} />
        </tbody>
      </table>
      {ready && form && suggestions && (
        <CommitForm
          actions={suggestions}
          attempt={form}
          before={ready.before}
          after={ready.after}
          autoFocus={opened.current}
          onAttempt={(next) => {
            refocus.current = (!next || !('message' in next)) && !!box.current && hasFocusOrNone(box.current);
            onAttempt(next);
          }}
        />
      )}
    </div>
  );
}

function renderElement(node: ElementNode, key: number, context: RenderContext) {
  const Tag = node.tag;
  const children = renderNodes(node.children, context);
  switch (node.tag) {
    case 'table':
      return (
        <div key={key} class="md-table">
          <table>{children}</table>
        </div>
      );
    case 'ol':
      return (
        <ol key={key} start={node.start}>
          {children}
        </ol>
      );
    case 'details':
      return (
        <details key={key} open={node.open}>
          {children}
        </details>
      );
    case 'th':
    case 'td': {
      const Cell = node.tag;
      return (
        <Cell key={key} colSpan={node.colSpan} rowSpan={node.rowSpan} style={node.align && { textAlign: node.align }}>
          {children}
        </Cell>
      );
    }
    default:
      return (
        <Tag key={key} style={node.align && { textAlign: node.align }}>
          {children}
        </Tag>
      );
  }
}

function renderNode(node: Node, key: number, context: RenderContext): ComponentChildren {
  switch (node.type) {
    case 'text':
      return node.value;
    case 'code':
      return <code key={key}>{node.value}</code>;
    case 'break':
      return <br key={key} />;
    case 'rule':
      return <hr key={key} />;
    case 'task':
      return <input key={key} class="md-task" type="checkbox" checked={node.done} disabled />;
    case 'fence':
      if (node.lang === 'suggestion') return <Suggestion key={key} value={node.value} context={context} />;
      return <CodeBlock key={key} value={node.value} language={languageForFence(node.lang) ?? null} />;
    case 'mention':
      return (
        <span key={key} class="mention">
          @{node.name}
        </span>
      );
    case 'image':
      if (isAttachmentUrl(node.src)) return <img key={key} src={node.src} alt={node.alt} loading="lazy" />;
      if (context.linked) return node.alt || 'image';
      return (
        <a key={key} href={node.src} target="_blank" rel="noreferrer noopener">
          {node.alt || 'image'}
        </a>
      );
    case 'link':
      if (context.linked) return renderNodes(node.children, context);
      return (
        <a key={key} href={node.href} target="_blank" rel="noreferrer noopener">
          {renderNodes(node.children, { ...context, linked: true })}
        </a>
      );
    case 'element':
      return renderElement(node, key, context);
  }
}

function renderNodes(nodes: Node[], context: RenderContext): ComponentChildren[] {
  return nodes.map((node, index) => renderNode(node, index, context));
}

interface MarkdownProps {
  source: string;
  mentions: Record<string, string>;
  language?: string | null;
  anchor?: Anchor | null;
  suggestions?: SuggestionActions | null;
  suggestionKey?: string;
}

export function Markdown({ source, mentions, language = null, anchor = null, suggestions = null, suggestionKey = '' }: MarkdownProps) {
  const nodes = useMemo(() => parseMarkdown(source, mentions), [source, mentions]);
  return <div class="md">{renderNodes(nodes, { language, anchor, suggestions, suggestionKey, linked: false })}</div>;
}
