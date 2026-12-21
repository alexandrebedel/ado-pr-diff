import { deleteDraft, getDraft, setDraft } from './drafts';

export interface Swap {
  from: string;
  to: string;
  failure?: string;
}

const running = new Map<string, Set<Promise<Swap>>>();

export function runningUploads(key: string): Promise<Swap>[] {
  return [...(running.get(key) ?? [])];
}

export function trackUpload(key: string, done: Promise<Swap>): Promise<Swap> {
  const list = running.get(key) ?? new Set<Promise<Swap>>();
  running.set(key, list.add(done));
  const forget = () => {
    list.delete(done);
    if (list.size === 0 && running.get(key) === list) running.delete(key);
  };
  done.then(({ from, to }) => {
    forget();
    const draft = getDraft(key);
    if (!draft?.text.includes(from)) return;
    const text = draft.text.replace(from, () => to);
    if (text.trim()) setDraft(key, text, draft.picked);
    else deleteDraft(key);
  }, forget);
  return done;
}
