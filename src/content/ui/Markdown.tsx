import type { ComponentChildren } from 'preact';
import { useMemo } from 'preact/hooks';
import { computeDiff } from '../model/diff';
import { languageForFence } from '../model/highlight';
import { commonIndent, cutTokens, shiftRanges } from '../model/indent';
import { isAttachmentUrl, parseMarkdown, type Block, type Inline } from '../model/markdown';
import { appliedRange, applySuggestion, isPartial, rangesByLine, type Anchor } from '../model/selection';
import { Icon } from './icons';
import { useTokens } from './snippets';
import { renderTokens } from './tokens';
const SIGN = { add: '+', del: '-', ctx: ' ' } as const;

interface RenderContext {
  language: string | null;
  anchor: Anchor | null;
}

function renderInline(nodes: Inline[]) {
  return nodes.map((node, index) => {
    switch (node.type) {
      case 'text':
        return node.value;
      case 'code':
        return <code key={index}>{node.value}</code>;
      case 'strong':
        return <strong key={index}>{node.value}</strong>;
      case 'em':
        return <em key={index}>{node.value}</em>;
      case 'link':
        return (
          <a key={index} href={node.href} target="_blank" rel="noreferrer noopener">
            {node.label}
          </a>
        );
      case 'image':
        return isAttachmentUrl(node.src) ? (
          <img key={index} src={node.src} alt={node.alt} loading="lazy" />
        ) : (
          <a key={index} href={node.src} target="_blank" rel="noreferrer noopener">
            {node.alt || 'image'}
          </a>
        );
      case 'mention':
        return (
          <span key={index} class="mention">
            @{node.name}
          </span>
        );
    }
  });
}

function renderLines(lines: Inline[][]) {
  return lines.flatMap((line, index) => (index ? [<br key={`br${index}`} />, ...renderInline(line)] : renderInline(line)));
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

function renderBlock(block: Block, index: number, context: RenderContext) {
  switch (block.type) {
    case 'p':
      return <p key={index}>{renderLines(block.lines)}</p>;
    case 'pre':
      if (block.lang === 'suggestion') {
        return (
          <div key={index} class="suggestion">
            <p class="suggestion-title">
              <Icon name="fileDiff" />
              Suggested change
              {appliedRange(context.anchor, block.value) && <span class="applied">Applied</span>}
            </p>
            <table class="diff sdiff">
              <tbody>
                <SuggestionRows value={block.value} context={context} />
              </tbody>
            </table>
          </div>
        );
      }
      return <CodeBlock key={index} value={block.value} language={languageForFence(block.lang) ?? null} />;
    case 'quote':
      return <blockquote key={index}>{renderLines(block.lines)}</blockquote>;
    case 'heading':
      return (
        <p key={index} class="md-heading">
          {renderInline(block.content)}
        </p>
      );
    case 'list': {
      const items = block.items.map((item, i) => <li key={i}>{renderInline(item)}</li>);
      return block.ordered ? <ol key={index}>{items}</ol> : <ul key={index}>{items}</ul>;
    }
  }
}

interface MarkdownProps {
  source: string;
  mentions: Record<string, string>;
  language?: string | null;
  anchor?: Anchor | null;
}

export function Markdown({ source, mentions, language = null, anchor = null }: MarkdownProps) {
  const blocks = useMemo(() => parseMarkdown(source, mentions), [source, mentions]);
  const context = { language, anchor };
  return <div class="md">{blocks.map((block, index) => renderBlock(block, index, context))}</div>;
}
