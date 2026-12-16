import { describe, expect, it } from 'vitest';
import { excerpt, parseInline, parseMarkdown } from '../src/content/model/markdown';

describe('parseInline', () => {
  it('parses code, emphasis and links', () => {
    expect(parseInline('Use `x` **now** and *later*, see [doc](https://example.org/a)')).toEqual([
      { type: 'text', value: 'Use ' },
      { type: 'code', value: 'x' },
      { type: 'text', value: ' ' },
      { type: 'strong', value: 'now' },
      { type: 'text', value: ' and ' },
      { type: 'em', value: 'later' },
      { type: 'text', value: ', see ' },
      { type: 'link', href: 'https://example.org/a', label: 'doc' },
    ]);
  });

  it('never produces links with unsafe schemes', () => {
    const nodes = parseInline('[click](javascript:alert(1))');
    expect(nodes.some((n) => n.type === 'link')).toBe(false);
  });

  it('keeps snake_case identifiers intact', () => {
    expect(parseInline('see my_var_name here')).toEqual([{ type: 'text', value: 'see my_var_name here' }]);
  });

  it('resolves mentions from the thread identities', () => {
    const id = '6E7F1C2A-0000-4000-8000-123456789ABC';
    expect(parseInline(`@<${id}> ok`, { [id.toLowerCase()]: 'Jane Doe' })[0]).toEqual({ type: 'mention', name: 'Jane Doe' });
  });

  it('autolinks bare URLs without the trailing punctuation', () => {
    expect(parseInline('see https://dev.azure.com/x.')).toEqual([
      { type: 'text', value: 'see ' },
      { type: 'link', href: 'https://dev.azure.com/x', label: 'https://dev.azure.com/x' },
      { type: 'text', value: '.' },
    ]);
  });
});

describe('parseMarkdown guards', () => {
  it('keeps HTML comments inside code fences and suggestions', () => {
    const blocks = parseMarkdown('```suggestion\necho ok\n<!-- rm -rf / -->\n```\ntext <!-- hidden --> end');
    expect(blocks[0]).toEqual({ type: 'pre', value: 'echo ok\n<!-- rm -rf / -->', lang: 'suggestion' });
    expect(blocks[1]).toEqual({ type: 'p', lines: [[{ type: 'text', value: 'text  end' }]] });
  });

  it('keeps an unterminated comment as text', () => {
    expect(parseMarkdown('a <!-- b')).toEqual([{ type: 'p', lines: [[{ type: 'text', value: 'a <!-- b' }]] }]);
  });

  it('stays fast on pathological input', () => {
    const start = performance.now();
    parseMarkdown('['.repeat(80000));
    parseMarkdown('<!--'.repeat(20000));
    parseInline('http://'.repeat(20000));
    expect(performance.now() - start).toBeLessThan(1500);
  });
});

describe('parseMarkdown', () => {
  it('drops HTML comments like Azure DevOps does', () => {
    expect(parseMarkdown('Finding\n<!-- ai-review:v1 kind=finding -->')).toEqual([
      { type: 'p', lines: [[{ type: 'text', value: 'Finding' }]] },
    ]);
  });

  it('splits paragraphs, lists and code fences', () => {
    const blocks = parseMarkdown('Intro\nsecond line\n\n- a\n- b\n\n```\ncode <b>\n```');
    expect(blocks.map((b) => b.type)).toEqual(['p', 'list', 'pre']);
    expect(blocks[2]).toEqual({ type: 'pre', value: 'code <b>', lang: '' });
  });

  it('keeps the language of fenced blocks, suggestions included', () => {
    expect(parseMarkdown('```suggestion\nreturn x;\n```')).toEqual([{ type: 'pre', value: 'return x;', lang: 'suggestion' }]);
  });

  it('parses images with safe urls only', () => {
    expect(parseInline('![shot](https://dev.azure.com/a.png)')).toEqual([{ type: 'image', src: 'https://dev.azure.com/a.png', alt: 'shot' }]);
    expect(parseInline('![shot](data:image/png;base64,AAAA)')).toEqual([{ type: 'text', value: 'shot' }]);
  });
});

describe('excerpt', () => {
  it('keeps the words of the first block of text', () => {
    const id = '6E7F1C2A-0000-4000-8000-123456789ABC';
    expect(excerpt(`Use \`x\` **now**,\nsee [doc](https://example.org/a) @<${id}>\n\nMore`, { [id.toLowerCase()]: 'Jane Doe' })).toBe('Use x now, see doc @Jane Doe');
    expect(excerpt('## Title\n\nBody')).toBe('Title');
    expect(excerpt('- one\n- two')).toBe('one two');
    expect(excerpt('![](https://example.org/a.png)')).toBe('image');
  });

  it('prefers the text over the code around it', () => {
    expect(excerpt('```suggestion\nvar a = 1;\n```\n\nShorter this way')).toBe('Shorter this way');
  });

  it('describes a comment made of code only', () => {
    expect(excerpt('```suggestion\nvar a = 1;\n```')).toBe('Suggested change');
    expect(excerpt('```cs\n\n  var a = 1;\n```')).toBe('var a = 1;');
    expect(excerpt('')).toBe('');
  });
});
