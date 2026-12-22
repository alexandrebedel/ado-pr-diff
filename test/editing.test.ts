import { describe, expect, it } from 'vitest';
import { applyFormat, continueList, insertBlock, replaceFirst, suggestionBlock, type TextState } from '../src/content/model/editing';

const at = (value: string, start: number, end = start): TextState => ({ value, start, end });

describe('applyFormat', () => {
  it('wraps the selection in bold and unwraps it on a second press', () => {
    const bold = applyFormat(at('make it bold', 8, 12), 'bold');
    expect(bold).toEqual({ value: 'make it **bold**', start: 10, end: 14 });
    expect(applyFormat(bold, 'bold')).toEqual({ value: 'make it bold', start: 8, end: 12 });
  });

  it('places the cursor between markers when nothing is selected', () => {
    expect(applyFormat(at('', 0), 'italic')).toEqual({ value: '__', start: 1, end: 1 });
  });

  it('uses a fenced block for multi-line code', () => {
    expect(applyFormat(at('a\nb', 0, 3), 'code').value).toBe('```\na\nb\n```');
    expect(applyFormat(at('call x()', 5, 8), 'code').value).toBe('call `x()`');
  });

  it('builds a link and selects the url placeholder', () => {
    const result = applyFormat(at('see docs', 4, 8), 'link');
    expect(result.value).toBe('see [docs](url)');
    expect(result.value.slice(result.start, result.end)).toBe('url');
  });

  it('turns a selected url into a link with the cursor on the label', () => {
    const result = applyFormat(at('https://dev.azure.com/x', 0, 23), 'link');
    expect(result).toEqual({ value: '[](https://dev.azure.com/x)', start: 1, end: 1 });
  });

  it('prefixes every selected line and toggles the prefix off', () => {
    const numbered = applyFormat(at('one\ntwo', 0, 7), 'numbers');
    expect(numbered.value).toBe('1. one\n2. two');
    expect(applyFormat(numbered, 'numbers').value).toBe('one\ntwo');
    expect(applyFormat(at('task', 2), 'tasks').value).toBe('- [ ] task');
    expect(applyFormat(at('title', 0), 'heading').value).toBe('### title');
    expect(applyFormat(at('quoted', 0), 'quote').value).toBe('> quoted');
  });
});

describe('continueList', () => {
  it('continues bullets, numbers and tasks', () => {
    expect(continueList(at('- a', 3))?.value).toBe('- a\n- ');
    expect(continueList(at('1. a', 4))?.value).toBe('1. a\n2. ');
    expect(continueList(at('- [x] done', 10))?.value).toBe('- [x] done\n- [ ] ');
  });

  it('ends the list on an empty item', () => {
    expect(continueList(at('- a\n- ', 6))).toEqual({ value: '- a\n', start: 4, end: 4 });
  });

  it('ignores plain lines and cursors in the middle of a line', () => {
    expect(continueList(at('plain', 5))).toBeNull();
    expect(continueList(at('- abc', 3))).toBeNull();
  });
});

describe('insertBlock', () => {
  it('puts a suggestion on its own lines', () => {
    const result = insertBlock(at('Try this:', 9), suggestionBlock('    return value;'));
    expect(result.value).toBe('Try this:\n```suggestion\n    return value;\n```');
  });

  it('never overwrites the selection and inserts after the current line', () => {
    const result = insertBlock(at('keep this\nnext', 0, 4), suggestionBlock('x'));
    expect(result.value).toBe('keep this\n```suggestion\nx\n```\nnext');
  });

  it('inserts at the start of an empty editor without a blank line', () => {
    expect(insertBlock(at('', 0), suggestionBlock('x')).value).toBe('```suggestion\nx\n```');
  });
});

describe('replaceFirst', () => {
  const token = '![Uploading a.png…]()';
  const link = '![a.png](https://ado.example/a.png)';

  it('keeps a cursor placed after the replaced text right after it', () => {
    const text = `${token}\n`;
    expect(replaceFirst(at(text, text.length), token, link)).toEqual({ value: `${link}\n`, start: link.length + 1, end: link.length + 1 });
  });

  it('leaves a cursor placed before the replaced text where it is', () => {
    expect(replaceFirst(at(`Look: ${token}`, 4), token, link)).toEqual({ value: `Look: ${link}`, start: 4, end: 4 });
  });

  it('moves a cursor placed inside the replaced text to its end', () => {
    expect(replaceFirst(at(`Look: ${token}`, 10), token, link)).toEqual({ value: `Look: ${link}`, start: 6 + link.length, end: 6 + link.length });
  });

  it('keeps a selection that spans the replaced text around it', () => {
    const text = `Look: ${token} done`;
    expect(replaceFirst(at(text, 0, text.length), token, link)).toEqual({ value: `Look: ${link} done`, start: 0, end: `Look: ${link} done`.length });
  });

  it('follows the text typed after a placeholder that is taken out', () => {
    const text = `${token}\nnext`;
    expect(replaceFirst(at(text, text.length), `${token}\n`, '')).toEqual({ value: 'next', start: 4, end: 4 });
  });

  it('changes nothing when the text is not there', () => {
    const state = at('nothing here', 3);
    expect(replaceFirst(state, token, link)).toBe(state);
  });
});
