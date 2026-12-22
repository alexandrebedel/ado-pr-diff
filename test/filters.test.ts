import { describe, expect, it } from 'vitest';
import { hiddenViewedCount, pathsWith, searchedFiles, shownFiles, withForced, withHeld, type FileRules } from '../src/content/model/filters';

type File = { path: string };

const all: File[] = ['a', 'b', 'c', 'd', 'e'].map((path) => ({ path }));
const paths = (files: readonly File[]) => files.map((file) => file.path);

const rules = (patch: Partial<FileRules<File>> & { viewed?: string[] } = {}): FileRules<File> => {
  const viewed = new Set(patch.viewed ?? []);
  return {
    hideViewed: false,
    commentedOnly: false,
    isViewed: (file) => viewed.has(file.path),
    commented: new Set(['b', 'd']),
    ...patch,
  };
};

describe('file filters', () => {
  it('shows every matching file when no rule is on', () => {
    expect(paths(shownFiles(all, all, rules(), null))).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('keeps only the files with comments', () => {
    expect(paths(shownFiles(all, all, rules({ commentedOnly: true }), null))).toEqual(['b', 'd']);
  });

  it('combines the comments rule with hidden viewed files', () => {
    expect(paths(shownFiles(all, all, rules({ commentedOnly: true, hideViewed: true, viewed: ['b'] }), null))).toEqual(['d']);
  });

  it('stays within the files matching the other filters', () => {
    const matching = all.filter((file) => file.path !== 'd');
    expect(paths(shownFiles(all, matching, rules({ commentedOnly: true }), null))).toEqual(['b']);
  });

  it('keeps the forced file in its place even without comments', () => {
    expect(paths(shownFiles(all, all, rules({ commentedOnly: true }), 'c'))).toEqual(['b', 'c', 'd']);
  });

  it('shows nothing until the comments are known', () => {
    expect(shownFiles(all, all, rules({ commentedOnly: true, commented: new Set() }), null)).toEqual([]);
  });

  it('counts the viewed files the comments rule would show', () => {
    const both = rules({ commentedOnly: true, hideViewed: true, viewed: ['a', 'b', 'd'] });
    expect(hiddenViewedCount(all, both, new Set())).toBe(2);
    expect(hiddenViewedCount(all, both, new Set(['b']))).toBe(1);
    expect(hiddenViewedCount(all, rules({ hideViewed: true, viewed: ['a', 'b'] }), new Set())).toBe(2);
    expect(hiddenViewedCount(all, rules({ viewed: ['a'] }), new Set())).toBe(0);
  });

  it('searches the viewed files even when they are hidden', () => {
    const matching = all.filter((file) => file.path !== 'e');
    expect(searchedFiles(matching, rules({ hideViewed: true, viewed: ['a', 'b'] }))).toBe(matching);
    expect(paths(searchedFiles(matching, rules({ commentedOnly: true, hideViewed: true, viewed: ['b'] })))).toEqual(['b', 'd']);
  });

  it('keeps the paths with at least one unresolved thread', () => {
    const byPath = new Map([
      ['a', [{ resolved: true }, { resolved: true }]],
      ['b', [{ resolved: true }, { resolved: false }]],
      ['c', [{ resolved: false }]],
      ['d', []],
    ]);
    expect([...pathsWith(byPath, (thread) => !thread.resolved)]).toEqual(['b', 'c']);
  });

  it('holds the paths it showed once their last thread is resolved', () => {
    const held = new Set(['a', 'b']);
    expect(withHeld(held, new Set(['a']))).toBe(held);
    expect(withHeld(held, new Set())).toBe(held);
    expect([...withHeld(held, new Set(['b', 'c']))].sort()).toEqual(['a', 'b', 'c']);
    expect([...withHeld(new Set(), new Set(['c']))]).toEqual(['c']);
  });

  it('adds the forced file in its place and keeps the list when it is already there', () => {
    const shown = [all[1], all[3]];
    expect(withForced(all, shown, 'b')).toBe(shown);
    expect(withForced(all, shown, null)).toBe(shown);
    expect(paths(withForced(all, shown, 'c'))).toEqual(['b', 'c', 'd']);
  });
});
