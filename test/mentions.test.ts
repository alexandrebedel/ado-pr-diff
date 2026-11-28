import { describe, expect, it } from 'vitest';
import { decodeMentions, encodeMentions, mentionedIds, mentionNames } from '../src/content/model/mentions';

const ALEX = '1FBA5E8A-4B95-6CDB-A2E9-2AD60FB38A1D';
const MARTIN = '2fba5e8a-4b95-6cdb-a2e9-2ad60fb38a1d';

describe('mentions', () => {
  it('turns picked names into Azure DevOps mention tokens', () => {
    expect(encodeMentions('Hi @Jane Doe, see @Jane Doe.', { [ALEX]: 'Jane Doe' })).toBe(`Hi @<${ALEX}>, see @<${ALEX}>.`);
  });

  it('does not touch longer words or edited names', () => {
    expect(encodeMentions('@Jane Doerr and @Jane Do', { [ALEX]: 'Jane Doe' })).toBe('@Jane Doerr and @Jane Do');
  });

  it('prefers the longest name when one name starts another', () => {
    expect(encodeMentions('@Alex Martin and @Alex', { [ALEX]: 'Alex', [MARTIN]: 'Alex Martin' })).toBe(`@<${MARTIN}> and @<${ALEX}>`);
  });

  it('shows known mentions by name when editing and keeps unknown tokens', () => {
    const decoded = decodeMentions(`Hi @<${ALEX}> and @<${MARTIN}>`, { [ALEX.toLowerCase()]: 'Jane Doe' });
    expect(decoded).toEqual({ text: `Hi @Jane Doe and @<${MARTIN}>`, people: { [ALEX]: 'Jane Doe' } });
    expect(encodeMentions(decoded.text, decoded.people)).toBe(`Hi @<${ALEX}> and @<${MARTIN}>`);
  });

  it('keeps tokens already written by hand and lowercases ids for rendering', () => {
    expect(encodeMentions(`@<${ALEX}>`, { [ALEX]: 'Alex' })).toBe(`@<${ALEX}>`);
    expect(mentionNames({ [ALEX]: 'Alex' })).toEqual({ [ALEX.toLowerCase()]: 'Alex' });
  });

  it('lists each mentioned id once, in lowercase, ignoring malformed tokens', () => {
    expect(mentionedIds([`@<${ALEX}> and @<${MARTIN}>`, `again @<${ALEX.toLowerCase()}>`, '@<not-a-guid> @<1234>'])).toEqual([ALEX.toLowerCase(), MARTIN]);
    expect(mentionedIds([])).toEqual([]);
  });
});
