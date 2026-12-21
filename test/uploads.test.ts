import { describe, expect, it } from 'vitest';
import type { Swap } from '../src/content/uploads';

(globalThis as unknown as { chrome: unknown }).chrome = {
  storage: {
    local: {
      get: async () => ({}),
      set: async () => undefined,
      remove: async () => undefined,
    },
  },
};

const { getDraft, setDraft } = await import('../src/content/drafts');
const { runningUploads, trackUpload } = await import('../src/content/uploads');

const TOKEN = '![Uploading shot.png…]()';
const FILE = '![shot.png](https://ado.example/shot.png)';

function upload(): { done: Promise<Swap>; end(swap: Swap): Promise<Swap> } {
  let settle: (swap: Swap) => void = () => undefined;
  const done = new Promise<Swap>((resolve) => {
    settle = resolve;
  });
  return {
    done,
    end: (swap) => {
      settle(swap);
      return done;
    },
  };
}

describe('trackUpload', () => {
  it('lists an upload under its draft until it ends', async () => {
    const sent = upload();
    trackUpload('pr|listed', sent.done);
    expect(runningUploads('pr|listed')).toEqual([sent.done]);
    expect(runningUploads('pr|other')).toEqual([]);
    await sent.end({ from: TOKEN, to: FILE });
    expect(runningUploads('pr|listed')).toEqual([]);
  });

  it('writes the uploaded file in a draft whose editor is gone', async () => {
    setDraft('pr|closed', `See this:\n${TOKEN}\n`, { id: 'Ada' });
    const sent = upload();
    trackUpload('pr|closed', sent.done);
    await sent.end({ from: TOKEN, to: FILE });
    expect(getDraft('pr|closed')?.text).toBe(`See this:\n${FILE}\n`);
    expect(getDraft('pr|closed')?.picked).toEqual({ id: 'Ada' });
  });

  it('takes the placeholder of a failed upload out of the draft', async () => {
    setDraft('pr|failed', `See this:\n${TOKEN}\n`, {});
    const sent = upload();
    trackUpload('pr|failed', sent.done);
    await sent.end({ from: `${TOKEN}\n`, to: '' });
    expect(getDraft('pr|failed')?.text).toBe('See this:\n');
  });

  it('drops a draft that held nothing but a failed upload', async () => {
    setDraft('pr|empty', `${TOKEN}\n`, {});
    const sent = upload();
    trackUpload('pr|empty', sent.done);
    await sent.end({ from: `${TOKEN}\n`, to: '' });
    expect(getDraft('pr|empty')).toBeUndefined();
  });

  it('leaves alone a draft that no longer holds the placeholder', async () => {
    setDraft('pr|rewritten', 'Written again from scratch', {});
    const sent = upload();
    trackUpload('pr|rewritten', sent.done);
    await sent.end({ from: TOKEN, to: FILE });
    expect(getDraft('pr|rewritten')?.text).toBe('Written again from scratch');
  });

  it('keeps a file name with a dollar sign as it is', async () => {
    setDraft('pr|dollar', TOKEN, {});
    const sent = upload();
    trackUpload('pr|dollar', sent.done);
    await sent.end({ from: TOKEN, to: '![cost$&more.png](https://ado.example/cost.png)' });
    expect(getDraft('pr|dollar')?.text).toBe('![cost$&more.png](https://ado.example/cost.png)');
  });
});
