import { describe, expect, it } from 'vitest';
import { excerpt, parseMarkdown, type ElementNode, type Node } from '../src/content/model/markdown';

const ID = '6E7F1C2A-0000-4000-8000-123456789ABC';
const PEOPLE = { [ID.toLowerCase()]: 'Jane Doe' };

const text = (value: string): Node => ({ type: 'text', value });
const element = (tag: ElementNode['tag'], ...children: Node[]): ElementNode => ({ type: 'element', tag, children });
const p = (...children: Node[]) => element('p', ...children);

function line(source: string, mentions: Record<string, string> = {}): Node[] {
  const [first, ...others] = parseMarkdown(source, mentions);
  expect(others).toEqual([]);
  expect(first).toMatchObject({ type: 'element', tag: 'p' });
  return first.type === 'element' ? first.children : [];
}

describe('inline markdown', () => {
  it('parses code, emphasis and links', () => {
    expect(line('Use `x` **now** and *later*, see [doc](https://example.org/a)')).toEqual([
      text('Use '),
      { type: 'code', value: 'x' },
      text(' '),
      element('strong', text('now')),
      text(' and '),
      element('em', text('later')),
      text(', see '),
      { type: 'link', href: 'https://example.org/a', children: [text('doc')] },
    ]);
  });

  it('nests code and links inside emphasis', () => {
    expect(line('**Use `x` or [doc](https://example.org/a)**')).toEqual([
      element('strong', text('Use '), { type: 'code', value: 'x' }, text(' or '), { type: 'link', href: 'https://example.org/a', children: [text('doc')] }),
    ]);
  });

  it('keeps only the label of links with other schemes', () => {
    expect(line('[click](javascript:alert(1)) [file](/docs/a.md)')).toEqual([text('click file')]);
    expect(line('<a href="javascript:alert(1)">click</a>')).toEqual([text('click')]);
  });

  it('keeps snake_case identifiers intact', () => {
    expect(line('see my_var_name here')).toEqual([text('see my_var_name here')]);
  });

  it('resolves mentions from the thread identities', () => {
    expect(line(`Hi @<${ID}> ok`, PEOPLE)).toEqual([text('Hi '), { type: 'mention', name: 'Jane Doe' }, text(' ok')]);
    expect(line(`\`@<${ID}>\``, PEOPLE)).toEqual([{ type: 'code', value: `@<${ID}>` }]);
  });

  it('autolinks bare URLs without the trailing punctuation', () => {
    expect(line('see https://dev.azure.com/x.')).toEqual([
      text('see '),
      { type: 'link', href: 'https://dev.azure.com/x', children: [text('https://dev.azure.com/x')] },
      text('.'),
    ]);
    expect(line('open example.org or me@example.org')).toEqual([text('open example.org or me@example.org')]);
  });

  it('parses images with safe urls only', () => {
    expect(line('![shot](https://dev.azure.com/a.png)')).toEqual([{ type: 'image', src: 'https://dev.azure.com/a.png', alt: 'shot' }]);
    expect(line('![shot](https://dev.azure.com/a.png =300x)')).toEqual([{ type: 'image', src: 'https://dev.azure.com/a.png', alt: 'shot' }]);
    expect(line('`![shot](https://dev.azure.com/a.png =300x)`')).toEqual([{ type: 'code', value: '![shot](https://dev.azure.com/a.png =300x)' }]);
    expect(line('![shot](data:image/png;base64,AAAA)')).toEqual([text('shot')]);
  });

  it('decodes HTML entities outside code', () => {
    expect(line('D&eacute;ploiement &agrave; 13:03 &#233; &lt;b&gt;')).toEqual([text('Déploiement à 13:03 é <b>')]);
    expect(line('`&eacute;`')).toEqual([{ type: 'code', value: '&eacute;' }]);
  });

  it('breaks lines where the comment does', () => {
    expect(line('one\ntwo<br>three')).toEqual([text('one'), { type: 'break' }, text('two'), { type: 'break' }, text('three')]);
  });
});

describe('HTML in comments', () => {
  it('renders simple formatting tags', () => {
    expect(line('a <sub>small <b>note</b></sub> b')).toEqual([text('a '), element('sub', text('small '), element('strong', text('note'))), text(' b')]);
  });

  it('keeps unknown tags as text', () => {
    expect(line('a List<string> and <script>alert(1)</script>')).toEqual([text('a List<string> and <script>alert(1)</script>')]);
    expect(parseMarkdown('<script>alert(1)</script>')).toEqual([text('<script>alert(1)</script>')]);
    expect(line('a <constructor>')).toEqual([text('a <constructor>')]);
  });

  it('drops event handlers and styles', () => {
    expect(line('a <b onclick="alert(1)" style="position:fixed">x</b>')).toEqual([text('a '), element('strong', text('x'))]);
  });

  it('folds Markdown inside details', () => {
    expect(parseMarkdown('<details>\n<summary><b>D&eacute;tails</b> (2)</summary>\n\n- one\n\n  </details>\n\nAfter')).toEqual([
      element('details', element('summary', element('strong', text('Détails')), text(' (2)')), element('ul', element('li', p(text('one'))))),
      p(text('After')),
    ]);
  });

  it('closes the sections a comment leaves open', () => {
    expect(parseMarkdown('<details>\n<summary>Fold</summary>\n\ninside')).toEqual([element('details', element('summary', text('Fold')), p(text('inside')))]);
    expect(parseMarkdown('- <b>x</b>\n\n</details>\n\nend')).toEqual([element('ul', element('li', element('strong', text('x')))), p(text('end'))]);
  });

  it('keeps tag names without a closing tag as text', () => {
    for (const source of ['Use Set<U> and Func<A> then done', 'Missing <summary> on this class, and <code> too', 'Use Foo<S> and Foo<B>', 'a <b>bold']) {
      expect(line(source)).toEqual([text(source)]);
    }
    expect(line('H<sub>2</sub>O')).toEqual([text('H'), element('sub', text('2')), text('O')]);
  });

  it('keeps the spaces between tags on separate lines', () => {
    expect(parseMarkdown('<p>\n<b>Build</b>\n<a href="https://example.org/log">log</a>\n</p>')).toEqual([
      p(element('strong', text('Build')), text(' '), { type: 'link', href: 'https://example.org/log', children: [text('log')] }, text(' ')),
    ]);
  });

  it('resolves mentions and bare URLs in HTML blocks', () => {
    expect(parseMarkdown(`<div>@<${ID}> see https://example.org/a.</div>`, PEOPLE)).toEqual([
      element('div', { type: 'mention', name: 'Jane Doe' }, text(' see '), { type: 'link', href: 'https://example.org/a', children: [text('https://example.org/a')] }, text('.')),
    ]);
    expect(parseMarkdown('<div>@<abcdef12-0000-4000-8000-123456789abc></div>')).toEqual([element('div', { type: 'mention', name: 'someone' })]);
  });

  it('reads HTML lists and tables like a browser', () => {
    expect(parseMarkdown('<ol start="3"><li>a<li>b<ul><li>c</ul></ol>')).toEqual([
      { ...element('ol', element('li', text('a')), element('li', text('b'), element('ul', element('li', text('c'))))), start: 3 },
    ]);
    expect(parseMarkdown('<table><tr><td colspan="2">a<tr><td>b<td>c</table>')).toEqual([
      element('table', element('tr', { ...element('td', text('a')), colSpan: 2 }), element('tr', element('td', text('b')), element('td', text('c')))),
    ]);
    expect(parseMarkdown('<pre>\na\n  b\n</pre>')).toEqual([element('pre', text('a\n  b\n'))]);
  });

  it('drops HTML comments wherever they are', () => {
    expect(parseMarkdown('Finding\n<!-- ai-review:v1 kind=finding -->')).toEqual([p(text('Finding'))]);
    expect(line('<!-- ai-review:v1 --> **Warning**')).toEqual([element('strong', text('Warning'))]);
    expect(line('Reviewed <!-- id: 1\n\nkey: 2 --> ok')).toEqual([text('Reviewed  ok')]);
    expect(parseMarkdown('Use `foo here\n```suggestion\nconst a = `x`; <!-- kept -->\n```')).toEqual([
      p(text('Use `foo here')),
      { type: 'fence', lang: 'suggestion', value: 'const a = `x`; <!-- kept -->' },
    ]);
    expect(line('`<!-- shown -->` <!-- hidden -->')).toEqual([{ type: 'code', value: '<!-- shown -->' }]);
    expect(parseMarkdown('<!--\n```\nhidden\n```\n-->\nshown')).toEqual([p(text('shown'))]);
  });

  it('keeps HTML comments inside code fences and suggestions', () => {
    expect(parseMarkdown('```suggestion\necho ok\n<!-- rm -rf / -->\n```\ntext <!-- hidden --> end')).toEqual([
      { type: 'fence', value: 'echo ok\n<!-- rm -rf / -->', lang: 'suggestion' },
      p(text('text  end')),
    ]);
  });

  it('keeps an unterminated comment as text', () => {
    expect(line('a <!-- b')).toEqual([text('a <!-- b')]);
    expect(parseMarkdown('<!-- oops\n\n**bold**')).toEqual([p(text('<!-- oops')), p(element('strong', text('bold')))]);
  });
});

describe('markdown blocks', () => {
  it('parses tables with their alignment', () => {
    expect(parseMarkdown('| App | Size |\n|---|--:|\n| `web` | 12 |')).toEqual([
      element(
        'table',
        element('thead', element('tr', element('th', text('App')), { ...element('th', text('Size')), align: 'right' })),
        element('tbody', element('tr', element('td', { type: 'code', value: 'web' }), { ...element('td', text('12')), align: 'right' })),
      ),
    ]);
  });

  it('keeps labels that look like link definitions', () => {
    expect(parseMarkdown('[nit]: typo')).toEqual([p(text('[nit]: typo'))]);
  });

  it('splits paragraphs, lists and code fences', () => {
    expect(parseMarkdown('Intro\nsecond line\n\n- a\n- b\n\n```\ncode <b>\n```')).toEqual([
      p(text('Intro'), { type: 'break' }, text('second line')),
      element('ul', element('li', text('a')), element('li', text('b'))),
      { type: 'fence', value: 'code <b>', lang: '' },
    ]);
  });

  it('nests lists and keeps their first number', () => {
    expect(parseMarkdown('3. a\n   - b')).toEqual([{ ...element('ol', element('li', text('a'), element('ul', element('li', text('b'))))), start: 3 }]);
  });

  it('parses tasks, rules and headings', () => {
    expect(parseMarkdown('## Title\n\n---\n\n- [x] done\n- [ ] todo')).toEqual([
      element('h2', text('Title')),
      { type: 'rule' },
      element('ul', element('li', { type: 'task', done: true }, text('done')), element('li', { type: 'task', done: false }, text('todo'))),
    ]);
  });

  it('keeps the language of fenced blocks, suggestions included', () => {
    expect(parseMarkdown('```suggestion\nreturn x;\n```')).toEqual([{ type: 'fence', value: 'return x;', lang: 'suggestion' }]);
    expect(parseMarkdown('``` CSharp title\nreturn x;\n\n```')).toEqual([{ type: 'fence', value: 'return x;\n', lang: 'csharp' }]);
  });

  it('stays fast on pathological input', () => {
    const start = performance.now();
    parseMarkdown('['.repeat(80000));
    parseMarkdown('<!--'.repeat(20000));
    parseMarkdown(`a ${'<!--'.repeat(20000)}`);
    parseMarkdown('http://'.repeat(20000));
    parseMarkdown('<b>'.repeat(40000));
    parseMarkdown('<div>'.repeat(30000));
    parseMarkdown(`${'`a '.repeat(40001)}<!-- b -->`);
    parseMarkdown(`${'~~~\n'.repeat(30001)}<!-- b -->`);
    parseMarkdown('<a <a '.repeat(20000));
    expect(performance.now() - start).toBeLessThan(1500);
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

  it('reads through HTML, tables and entities', () => {
    expect(excerpt('## D&eacute;ploiement\n\n| a | b |\n|---|---|\n| 1 | 2 |')).toBe('Déploiement');
    expect(excerpt('| a | b |\n|---|---|\n| 1 | 2 |')).toBe('a b 1 2');
    expect(excerpt('<b>Note</b> for you\n\nMore')).toBe('Note for you');
    expect(excerpt('[](https://example.org/a)')).toBe('https://example.org/a');
    expect(excerpt('<!-- marker -->\n\n<details>\n<summary>Fold</summary>\n\ninside\n\n</details>')).toBe('Fold inside');
  });
});
