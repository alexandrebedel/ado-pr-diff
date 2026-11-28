const NAME_CHAR = /[\p{L}\p{N}_-]/u;

export function encodeMentions(text: string, people: Record<string, string>): string {
  let out = text;
  const byLength = Object.entries(people).sort((a, b) => b[1].length - a[1].length);
  for (const [id, name] of byLength) {
    const token = `@${name}`;
    let result = '';
    let from = 0;
    for (let at = out.indexOf(token); at !== -1; at = out.indexOf(token, at + token.length)) {
      const next = out[at + token.length];
      if (next !== undefined && NAME_CHAR.test(next)) continue;
      result += `${out.slice(from, at)}@<${id}>`;
      from = at + token.length;
    }
    out = result + out.slice(from);
  }
  return out;
}

export function decodeMentions(text: string, names: Record<string, string>): { text: string; people: Record<string, string> } {
  const people: Record<string, string> = {};
  const decoded = text.replace(/@<([0-9a-fA-F-]{36})>/g, (token, id: string) => {
    const name = names[id.toLowerCase()];
    if (!name) return token;
    people[id] = name;
    return `@${name}`;
  });
  return { text: decoded, people };
}

export function mentionNames(people: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(people).map(([id, name]) => [id.toLowerCase(), name]));
}

const MENTION_TOKEN = /@<([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})>/g;

export function mentionedIds(texts: Iterable<string>): string[] {
  const ids = new Set<string>();
  for (const text of texts) for (const match of text.matchAll(MENTION_TOKEN)) ids.add(match[1].toLowerCase());
  return [...ids];
}
