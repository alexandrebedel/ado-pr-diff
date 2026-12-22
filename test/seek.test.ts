import { describe, expect, it } from 'vitest';
import { SEEK_EVENT, threadsReady, type Seek } from '../src/content/ui/shortcuts';

interface Parts {
  loading?: boolean;
  diff?: (event: CustomEvent<Seek>) => void;
}

function section({ loading = false, diff }: Parts) {
  const body = diff && {
    dispatchEvent(event: Event) {
      diff(event as CustomEvent<Seek>);
      return true;
    },
  };
  return {
    querySelector: (selector: string) => (selector === ':scope > .fbody' ? body ?? null : loading ? {} : null),
  } as unknown as HTMLElement;
}

describe('threadsReady', () => {
  it('waits while the file is loading', () => {
    const answered = section({
      loading: true,
      diff: (event) => {
        event.detail.ready = true;
      },
    });
    expect(threadsReady(answered)).toBe(false);
  });

  it('is ready for a file that shows no diff', () => {
    expect(threadsReady(section({}))).toBe(true);
  });

  it('waits for a diff that does not answer yet', () => {
    expect(threadsReady(section({ diff: () => undefined }))).toBe(false);
  });

  it('is ready once the diff answers that its threads are shown', () => {
    const seen: string[] = [];
    const answered = section({
      diff: (event) => {
        seen.push(event.type);
        event.detail.ready = true;
      },
    });
    expect(threadsReady(answered)).toBe(true);
    expect(seen).toEqual([SEEK_EVENT]);
  });
});
