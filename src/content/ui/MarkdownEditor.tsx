import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { applyFormat, continueList, insertBlock, insertText, replaceFirst, suggestionBlock, type Format, type TextState } from '../model/editing';
import { deleteDraft, getDraft, setDraft } from '../drafts';
import { encodeMentions, mentionNames } from '../model/mentions';
import type { Anchor } from '../model/selection';
import type { Person } from '../model/types';
import { errorMessage } from '../util';
import { runningUploads, trackUpload, type Swap } from '../uploads';
import { PeopleContext } from './context';
import { Icon, type IconName } from './icons';
import { Markdown } from './Markdown';

interface Tool {
  format: Format;
  icon: IconName;
  label: string;
  shortcut?: string;
}

const TOOL_GROUPS: Tool[][] = [
  [
    { format: 'heading', icon: 'heading', label: 'Heading' },
    { format: 'bold', icon: 'bold', label: 'Bold', shortcut: 'Ctrl+B' },
    { format: 'italic', icon: 'italic', label: 'Italic', shortcut: 'Ctrl+I' },
    { format: 'quote', icon: 'quote', label: 'Quote' },
    { format: 'code', icon: 'code', label: 'Code', shortcut: 'Ctrl+E' },
    { format: 'link', icon: 'link', label: 'Link', shortcut: 'Ctrl+K' },
  ],
  [
    { format: 'numbers', icon: 'listOrdered', label: 'Numbered list' },
    { format: 'bullets', icon: 'listUnordered', label: 'Bulleted list' },
    { format: 'tasks', icon: 'tasklist', label: 'Task list' },
  ],
];

const SHORTCUTS: Record<string, Format> = { b: 'bold', i: 'italic', k: 'link', e: 'code' };

interface MarkdownEditorProps {
  placeholder: string;
  submitLabel?: string;
  onSubmit?(content: string, mentions: Record<string, string>): Promise<void>;
  onChange?(content: string, mentions: Record<string, string>, uploading: boolean): void;
  disabled?: boolean;
  hint?: string;
  secondaryLabel?: string;
  onSecondary?(content: string, mentions: Record<string, string>): Promise<void>;
  onCancel?(): void;
  autoFocus?: boolean;
  anchor?: Anchor | null;
  language?: string | null;
  onUpload?(file: File): Promise<string>;
  mentions?: Record<string, string>;
  draftKey?: string;
  onSearchPeople?(query: string): Promise<Person[]>;
  initialText?: string;
  initialPeople?: Record<string, string>;
}

const submitKeys = () => (/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘+Enter' : 'Ctrl+Enter');

const MENTION = /(?:^|[\s(])@([^\s@<>()]{2,40})$/;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function replaceValue(element: HTMLTextAreaElement, previous: string, next: string) {
  let prefix = 0;
  while (prefix < previous.length && prefix < next.length && previous[prefix] === next[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < previous.length - prefix &&
    suffix < next.length - prefix &&
    previous[previous.length - 1 - suffix] === next[next.length - 1 - suffix]
  ) {
    suffix++;
  }
  element.focus();
  element.setSelectionRange(prefix, previous.length - suffix);
  const replacement = next.slice(prefix, next.length - suffix);
  const done = replacement ? document.execCommand('insertText', false, replacement) : document.execCommand('delete');
  if (!done || element.value !== next) {
    element.value = next;
    element.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

export function MarkdownEditor(p: MarkdownEditorProps) {
  const [text, setText] = useState(() => (p.draftKey ? getDraft(p.draftKey)?.text : undefined) ?? p.initialText ?? '');
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [busy, setBusy] = useState(false);
  const [uploads, setUploads] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [active, setActive] = useState(0);
  const [picked, setPicked] = useState<Record<string, string>>(() => (p.draftKey ? getDraft(p.draftKey)?.picked : undefined) ?? p.initialPeople ?? {});
  const known = useContext(PeopleContext);
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const search = p.onSearchPeople;
    if (query === null || !search) {
      setPeople([]);
      return;
    }
    let alive = true;
    const timer = setTimeout(() => {
      search(query).then(
        (found) => {
          if (!alive) return;
          setPeople(found);
          setActive(0);
        },
        () => {
          if (alive) setPeople([]);
        },
      );
    }, 200);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query]);

  const detectMention = () => {
    const element = area.current;
    if (!element || !p.onSearchPeople || element.selectionStart !== element.selectionEnd) {
      setQuery(null);
      return;
    }
    setQuery(MENTION.exec(element.value.slice(0, element.selectionStart))?.[1] ?? null);
  };

  const closeMentions = () => {
    setQuery(null);
    setPeople([]);
  };

  const pickPerson = (person: Person) => {
    if (!GUID.test(person.id)) return;
    apply((state) => {
      const match = MENTION.exec(state.value.slice(0, state.start));
      if (!match) return state;
      const start = state.start - match[1].length - 1;
      const token = `@${person.name} `;
      const caret = start + token.length;
      return { value: state.value.slice(0, start) + token + state.value.slice(state.end), start: caret, end: caret };
    });
    setPicked((map) => ({ ...map, [person.id]: person.name }));
    closeMentions();
  };

  useEffect(() => {
    if (p.autoFocus) area.current?.focus();
  }, [p.autoFocus]);

  useEffect(() => {
    if (!p.draftKey) return;
    if (text && text !== (p.initialText ?? '')) setDraft(p.draftKey, text, picked);
    else deleteDraft(p.draftKey);
  }, [text, picked, p.draftKey]);

  const onChange = useRef(p.onChange);
  onChange.current = p.onChange;

  useEffect(() => {
    onChange.current?.(encodeMentions(text.trim(), picked), mentionNames(picked), uploads > 0);
  }, [text, picked, uploads]);

  const forgetDraft = () => {
    if (p.draftKey) deleteDraft(p.draftKey);
  };

  const apply = (transform: (state: TextState) => TextState) => {
    const element = area.current;
    if (!element) return;
    const state = { value: element.value, start: element.selectionStart, end: element.selectionEnd };
    const result = transform(state);
    replaceValue(element, state.value, result.value);
    element.setSelectionRange(result.start, result.end);
  };

  const replaceToken = (token: string, replacement: string) => {
    if (area.current?.value.includes(token)) apply((state) => replaceFirst(state, token, replacement));
    else setText((value) => value.replace(token, () => replacement));
  };

  const follow = (done: Promise<Swap>) => {
    setUploads((count) => count + 1);
    void done.then(({ from, to, failure }) => {
      replaceToken(from, to);
      if (failure) setError(failure);
      setUploads((count) => count - 1);
    });
  };

  useEffect(() => {
    if (p.draftKey) runningUploads(p.draftKey).forEach(follow);
  }, []);

  const cancel = () => {
    if (!p.onCancel) return;
    if (text.trim() && text !== (p.initialText ?? '') && !window.confirm('Discard this unsaved comment?')) return;
    forgetDraft();
    p.onCancel();
  };

  const insertToken = (token: string) => {
    if (area.current) apply((state) => insertText(state, `${token}\n`));
    else setText((value) => insertText({ value, start: value.length, end: value.length }, `${token}\n`).value);
  };

  const uploadAll = async (files: File[]) => {
    const upload = p.onUpload;
    if (!upload) return;
    setError(null);
    setTab('write');
    for (const file of files) {
      const token = `![Uploading ${file.name}…]()`;
      insertToken(token);
      const done = Promise.resolve()
        .then(() => upload(file))
        .then(
          (url) => ({ from: token, to: file.type.startsWith('image/') ? `![${file.name}](${url})` : `[${file.name}](${url})` }),
          (e) => ({ from: `${token}\n`, to: '', failure: errorMessage(e) }),
        );
      follow(p.draftKey ? trackUpload(p.draftKey, done) : done);
      await done;
    }
  };

  const submit = async (handler: ((content: string, mentions: Record<string, string>) => Promise<void>) | undefined = p.onSubmit) => {
    const value = text.trim();
    if (!handler || !value || busy || uploads > 0) return;
    setBusy(true);
    setError(null);
    try {
      await handler(encodeMentions(value, picked), mentionNames(picked));
      known.remember(mentionNames(picked));
      forgetDraft();
      setText('');
      setTab('write');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.isComposing) return;
    if (query !== null && people.length > 0) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setActive((index) => (index + (event.key === 'ArrowDown' ? 1 : people.length - 1)) % people.length);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        const person = people[active];
        if (person) pickPerson(person);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeMentions();
        return;
      }
    }
    const modifier = event.ctrlKey || event.metaKey;
    if (modifier && event.key === 'Enter') {
      event.preventDefault();
      if (event.isTrusted) void submit();
      return;
    }
    if (modifier && !event.shiftKey && !event.altKey) {
      const format = SHORTCUTS[event.key.toLowerCase()];
      if (format) {
        event.preventDefault();
        apply((state) => applyFormat(state, format));
        return;
      }
    }
    if (event.key === 'Enter' && !modifier && !event.shiftKey && !event.altKey) {
      const element = area.current;
      if (!element) return;
      const continued = continueList({ value: element.value, start: element.selectionStart, end: element.selectionEnd });
      if (continued) {
        event.preventDefault();
        apply(() => continued);
      }
      return;
    }
    if (event.key === 'Escape' && p.onCancel) {
      event.preventDefault();
      cancel();
    }
  };

  return (
    <div class="editor">
      <div class="editor-head">
        <div class="tabs" role="tablist">
          <button role="tab" class="tab" aria-selected={tab === 'write'} onClick={() => setTab('write')}>
            Write
          </button>
          <button role="tab" class="tab" aria-selected={tab === 'preview'} onClick={() => setTab('preview')}>
            Preview
          </button>
        </div>
        {tab === 'write' && (
          <div class="tools" role="toolbar" aria-label="Formatting">
            {TOOL_GROUPS.map((group, index) => (
              <span class="tool-group" key={index}>
                {group.map((tool) => (
                  <button
                    key={tool.format}
                    class="tool"
                    title={tool.shortcut ? `${tool.label} (${tool.shortcut})` : tool.label}
                    aria-label={tool.label}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => apply((state) => applyFormat(state, tool.format))}
                  >
                    <Icon name={tool.icon} />
                  </button>
                ))}
              </span>
            ))}
            {p.anchor && (
              <span class="tool-group">
                <button
                  class="tool"
                  title="Suggest a change to the commented code"
                  aria-label="Suggest a change"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    const anchor = p.anchor;
                    if (anchor) apply((state) => insertBlock(state, suggestionBlock(anchor.text.slice(anchor.start, anchor.end))));
                  }}
                >
                  <Icon name="fileDiff" />
                </button>
              </span>
            )}
          </div>
        )}
      </div>
      {tab === 'write' ? (
        <textarea
          ref={area}
          value={text}
          placeholder={p.placeholder}
          rows={4}
          disabled={p.disabled}
          onInput={(e) => {
            setText(e.currentTarget.value);
            detectMention();
          }}
          onClick={detectMention}
          onBlur={closeMentions}
          onKeyDown={onKeyDown}
          onPaste={(e) => {
            if (!e.isTrusted) return;
            const files = [...(e.clipboardData?.files ?? [])];
            if (files.length && p.onUpload && !e.clipboardData?.types.includes('text/plain')) {
              e.preventDefault();
              void uploadAll(files);
            }
          }}
          onDragOver={(e) => {
            if (p.onUpload && e.dataTransfer?.types.includes('Files')) e.preventDefault();
          }}
          onDrop={(e) => {
            if (!e.isTrusted) return;
            const files = [...(e.dataTransfer?.files ?? [])];
            if (files.length && p.onUpload) {
              e.preventDefault();
              void uploadAll(files);
            }
          }}
        />
      ) : (
        <div class="preview">
          {text.trim() ? (
            <Markdown
              source={encodeMentions(text, picked)}
              mentions={{ ...known.names, ...(p.mentions ?? {}), ...mentionNames(picked) }}
              language={p.language ?? null}
              anchor={p.anchor ?? null}
            />
          ) : (
            <p class="muted">Nothing to preview</p>
          )}
        </div>
      )}
      {tab === 'write' && query !== null && people.length > 0 && (
        <ul class="mentions" role="listbox" aria-label="People">
          {people.map((person, index) => (
            <li
              key={person.id}
              role="option"
              aria-selected={index === active}
              class={index === active ? 'on' : undefined}
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                if (event.isTrusted) pickPerson(person);
              }}
            >
              <b>{person.name}</b>
              {person.detail && <span class="muted">{person.detail}</span>}
            </li>
          ))}
        </ul>
      )}
      <div class="editor-foot">
        <span class="hint">
          <Icon name="markdown" />
          Markdown is supported
        </span>
        {p.hint && (
          <span class="hint">
            <Icon name="check" />
            {p.hint}
          </span>
        )}
        {p.onUpload && (
          <button class="hint" onClick={() => picker.current?.click()}>
            <Icon name="image" />
            {uploads > 0 ? 'Uploading…' : 'Paste, drop, or click to add files'}
          </button>
        )}
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.currentTarget.files ?? [])];
            e.currentTarget.value = '';
            if (e.isTrusted && files.length) void uploadAll(files);
          }}
        />
        <span class="editor-actions">
          {p.onCancel && (
            <button class="btn" onClick={cancel}>
              Cancel
            </button>
          )}
          {p.onSecondary && p.secondaryLabel && (
            <button
              class="btn"
              disabled={busy || uploads > 0 || !text.trim()}
              onClick={(event) => {
                if (event.isTrusted && p.onSecondary) void submit(p.onSecondary);
              }}
            >
              {p.secondaryLabel}
            </button>
          )}
          {p.onSubmit && (
            <button
              class="btn primary"
              title={`${p.submitLabel ?? 'Submit'} (${submitKeys()})`}
              aria-keyshortcuts="Control+Enter Meta+Enter"
              disabled={busy || uploads > 0 || !text.trim()}
              onClick={(event) => {
                if (event.isTrusted) void submit();
              }}
            >
              {busy ? 'Saving…' : p.submitLabel}
            </button>
          )}
        </span>
      </div>
      {error && <p class="error pad">{error}</p>}
    </div>
  );
}
