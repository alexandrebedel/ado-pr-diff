import { describe, expect, it } from 'vitest';
import { highlightLines, htmlToLines, languageFor, languageForFence, type TokenLine } from '../src/content/model/highlight';

describe('languageFor', () => {
  it('maps the repository file types', () => {
    expect(languageFor('/Server/A/Handler.cs')).toBe('csharp');
    expect(languageFor('/Apps/x/component.ts')).toBe('typescript');
    expect(languageFor('/Apps/x/component.html')).toBe('xml');
    expect(languageFor('/Apps/x/style.scss')).toBe('scss');
    expect(languageFor('/Server/Scripts/Data/001.sql')).toBe('sql');
    expect(languageFor('/Server/A/A.csproj')).toBe('xml');
    expect(languageFor('/README')).toBeNull();
  });
});

describe('htmlToLines', () => {
  it('reopens spans that cross line breaks', () => {
    const lines = htmlToLines('<span class="hljs-comment">/* a\nb */</span> x');
    expect(lines).toEqual([
      [{ t: '/* a', c: 'hljs-comment' }],
      [
        { t: 'b */', c: 'hljs-comment' },
        { t: ' x', c: null },
      ],
    ]);
  });

  it('decodes entities and nests classes', () => {
    const lines = htmlToLines('<span class="hljs-string">&quot;a <span class="hljs-subst">{x}</span>&quot;</span> &lt;&amp;&gt;');
    expect(lines[0]).toEqual([
      { t: '"a ', c: 'hljs-string' },
      { t: '{x}', c: 'hljs-string hljs-subst' },
      { t: '"', c: 'hljs-string' },
      { t: ' <&>', c: null },
    ]);
  });
});

describe('highlightLines', () => {
  it('returns one token line per source line', () => {
    const source = ['/// <summary>', 'public class A', '{', '    /* multi', '       line */', '}'];
    const lines = highlightLines(source, 'csharp');
    expect(lines).toHaveLength(source.length);
    lines.forEach((tokens, i) => expect(tokens.map((t) => t.t).join('')).toBe(source[i]));
    expect(lines[1].some((t) => t.c?.includes('hljs-keyword'))).toBe(true);
  });

  it('colors C# like GitHub, with built-in types as keywords', () => {
    const [call, declaration, constructor, type] = highlightLines(
      [
        'var ids = await context.Session.Query<OrderTemplateEntity>();',
        'public async Task<bool> Handle(Request request, CancellationToken token)',
        'public Handler(ILogger<Handler> logger)',
        'public class Handler : IRequestHandler<Request, bool>',
      ],
      'csharp',
    );
    const classAt = (line: TokenLine, needle: string) => {
      let index = line.map((t) => t.t).join('').indexOf(needle);
      for (const token of line) {
        if (index < token.t.length) return token.c;
        index -= token.t.length;
      }
      return undefined;
    };
    expect(classAt(call, 'var')).toBe('hljs-keyword');
    expect(classAt(call, '=')).toBe('hljs-operator');
    expect(classAt(call, 'Query')).toBe('hljs-title function_');
    expect(classAt(call, '<')).toBe('hljs-operator');
    expect(classAt(call, 'Session')).toBeNull();
    expect(classAt(call, 'OrderTemplateEntity')).toBeNull();
    expect(classAt(declaration, 'Handle')).toBe('hljs-title function_');
    expect(classAt(declaration, 'Task')).toBeNull();
    expect(classAt(declaration, 'bool')).toBe('hljs-keyword');
    expect(classAt(type, 'bool')).toBe('hljs-keyword');
    expect(classAt(constructor, 'Handler')).toBe('hljs-ctor');
    expect(classAt(type, 'Handler')).toBeNull();
    expect(classAt(type, ':')).toBe('hljs-operator');
    expect(classAt(type, 'IRequestHandler')).toBeNull();
  });

  it('colors C# contextual keywords only in their context', () => {
    const lines = highlightLines(
      [
        'var ascending = request.SortDirection is OrderByType.Asc;',
        '"CouponBalance" => ascending ? a : b,',
        'foreach (var file in files) { var group = value; var from = args; set.Add(x); return set; }',
        'var adults = from c in customers',
        '    join o in orders on c.Id equals o.CustomerId',
        '    orderby c.Name ascending, c.Age descending',
        '    group c by c.City into g',
        '    let count = g.Count()',
        '    select (from x in g select x).ToList();',
        'var into = 1;',
        'public int X { get; private set; }',
        'event EventHandler E { add { } remove { } }',
        'file sealed class Hidden { }',
        'var name = global::System.String.Empty;',
      ],
      'csharp',
    );
    const keywords = lines.map((line) => line.filter((t) => t.c === 'hljs-keyword').map((t) => t.t));
    expect(keywords[0]).toEqual(['var', 'is']);
    expect(keywords[1]).toEqual([]);
    expect(keywords[2]).toEqual(['foreach', 'var', 'in', 'var', 'var', 'return']);
    expect(keywords[3]).toEqual(['var', 'from', 'in']);
    expect(keywords[4]).toEqual(['join', 'in', 'on', 'equals']);
    expect(keywords[5]).toEqual(['orderby', 'ascending', 'descending']);
    expect(keywords[6]).toEqual(['group', 'by', 'into']);
    expect(keywords[7]).toEqual(['let']);
    expect(keywords[8]).toEqual(['select', 'from', 'in', 'select']);
    expect(keywords[9]).toEqual(['var']);
    expect(keywords[10]).toEqual(['public', 'int', 'get', 'private', 'set']);
    expect(keywords[11]).toEqual(['event', 'add', 'remove']);
    expect(keywords[12]).toEqual(['file', 'sealed', 'class']);
    expect(keywords[13]).toEqual(['var', 'global']);
  });

  it('ignores inherited keys in the language tables', () => {
    expect(languageFor('/a/x.constructor')).toBeNull();
    expect(languageFor('/a/x.__proto__')).toBeNull();
    expect(languageForFence('constructor')).toBeNull();
    expect(() => highlightLines(['a'], languageForFence('toString'))).not.toThrow();
    expect(highlightLines(['a'], 'constructor')).toEqual([[{ t: 'a', c: null }]]);
  });

  it('highlights long runs of plain words in linear time', () => {
    const line = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho';
    const lines = Array.from({ length: Math.ceil(48000 / line.length) }, () => line);
    const start = performance.now();
    highlightLines(lines, 'csharp');
    expect(performance.now() - start).toBeLessThan(1500);
  });

  it('falls back to plain text for unknown languages', () => {
    expect(highlightLines(['a', ''], null)).toEqual([[{ t: 'a', c: null }], []]);
  });
});

describe('highlightLines with very long lines', () => {
  it('keeps highlighting the rest of the file and leaves only the long line plain', () => {
    const long = `    { 1, "${'x'.repeat(3500)}" },`;
    const tokens = highlightLines(['public class A', '{', long, '    public int B = 1;', '}'], 'csharp');
    expect(tokens).toHaveLength(5);
    expect(tokens[0].some((token) => token.c)).toBe(true);
    expect(tokens[2]).toEqual([{ t: long, c: null }]);
    expect(tokens[3].some((token) => token.c)).toBe(true);
  });
});
