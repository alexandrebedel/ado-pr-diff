import source from 'virtual:worker-source';
import type { WorkRequest } from '../worker/handle';
import { takeBest, type Priority, type Ranked } from './scheduler';

interface Work extends Ranked {
  request: WorkRequest;
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

interface Slot {
  worker: Worker;
  busy: Work | null;
  id: number;
  timer: ReturnType<typeof setTimeout> | 0;
}

export class WorkerUnavailable extends Error {}

export class WorkerTimeout extends Error {
  constructor() {
    super('This file took too long to process.');
  }
}

const WATCHDOG_MS = 4000;
const TASK_TIMEOUT_MS = 10000;
const queue: Work[] = [];
let slots: Slot[] | null | undefined;
let url = '';
let order = 0;
let nextId = 0;
let verified = false;
let watchdog: ReturnType<typeof setTimeout> | 0 = 0;

function fail() {
  const pending = [...queue, ...(slots ?? []).flatMap((slot) => (slot.busy ? [slot.busy] : []))];
  queue.length = 0;
  clearTimeout(watchdog);
  for (const slot of slots ?? []) {
    clearTimeout(slot.timer);
    slot.worker.terminate();
  }
  slots = null;
  for (const work of pending) work.reject(new WorkerUnavailable());
}

function wire(slot: Slot) {
  slot.worker.onmessage = (event: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
    const work = slot.busy;
    if (!work || event.data.id !== slot.id) return;
    if (!verified) {
      verified = true;
      clearTimeout(watchdog);
      watchdog = 0;
    }
    clearTimeout(slot.timer);
    slot.busy = null;
    if (event.data.error !== undefined) work.reject(new Error(event.data.error));
    else work.resolve(event.data.result);
    dispatch();
  };
  slot.worker.onerror = () => fail();
}

function expire(slot: Slot) {
  const work = slot.busy;
  slot.busy = null;
  slot.worker.terminate();
  try {
    slot.worker = new Worker(url);
    wire(slot);
  } catch {
    work?.reject(new WorkerTimeout());
    fail();
    return;
  }
  work?.reject(new WorkerTimeout());
  dispatch();
}

function dispatch() {
  for (const slot of slots ?? []) {
    if (slot.busy) continue;
    const work = takeBest(queue);
    if (!work) return;
    slot.busy = work;
    slot.id = ++nextId;
    slot.worker.postMessage({ id: slot.id, request: work.request });
    slot.timer = setTimeout(() => expire(slot), TASK_TIMEOUT_MS);
    if (!verified && !watchdog) watchdog = setTimeout(fail, WATCHDOG_MS);
  }
}

function start(): Slot[] | null {
  if (slots !== undefined) return slots;
  try {
    url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const size = Math.min(2, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
    slots = Array.from({ length: size }, () => {
      const slot: Slot = { worker: new Worker(url), busy: null, id: 0, timer: 0 };
      wire(slot);
      return slot;
    });
  } catch {
    slots = null;
  }
  return slots;
}

export function offload<T>(request: WorkRequest, priority: Priority, rank: number, cancelled: () => boolean): Promise<T> | null {
  if (!start()) return null;
  return new Promise<T>((resolve, reject) => {
    queue.push({ request, priority, rank, order: order++, cancelled, resolve: (value) => resolve(value as T), reject });
    dispatch();
  });
}
