export type Priority = () => number;

export const VISIBLE = 0;
export const NEAR = 1;
export const BACKGROUND = 2;

export interface Ranked {
  priority: Priority;
  rank: number;
  order: number;
  cancelled(): boolean;
}

interface Job extends Ranked {
  run(): void;
}

export function takeBest<T extends Ranked>(list: T[]): T | undefined {
  let kept = 0;
  for (const item of list) if (!item.cancelled()) list[kept++] = item;
  list.length = kept;
  if (kept === 0) return undefined;
  let best = 0;
  let bestPriority = list[0].priority();
  for (let i = 1; i < list.length; i++) {
    const item = list[i];
    const priority = item.priority();
    const current = list[best];
    if (priority < bestPriority || (priority === bestPriority && (item.rank < current.rank || (item.rank === current.rank && item.order < current.order)))) {
      best = i;
      bestPriority = priority;
    }
  }
  return list.splice(best, 1)[0];
}

const SLICE_MS = 8;
const jobs: Job[] = [];
let order = 0;
let posted = false;
let channel: MessageChannel | null = null;

function run() {
  if (typeof MessageChannel !== 'function') {
    setTimeout(pump, 0);
    return;
  }
  if (!channel) {
    channel = new MessageChannel();
    channel.port1.onmessage = () => pump();
  }
  channel.port2.postMessage(0);
}

function post(urgent: boolean) {
  if (posted) return;
  posted = true;
  if (urgent || typeof requestAnimationFrame !== 'function') run();
  else requestAnimationFrame(run);
}

function urgent(): boolean {
  return jobs.some((job) => !job.cancelled() && job.priority() === VISIBLE);
}

function pump() {
  posted = false;
  const deadline = performance.now() + SLICE_MS;
  for (;;) {
    const job = takeBest(jobs);
    if (!job) break;
    job.run();
    if (performance.now() >= deadline) break;
  }
  if (jobs.length) post(urgent());
}

export function schedule<T>(task: () => T, priority: Priority, rank: number, cancelled: () => boolean = () => false): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    jobs.push({
      run: () => {
        try {
          resolve(task());
        } catch (error) {
          reject(error);
        }
      },
      priority,
      rank,
      order: order++,
      cancelled,
    });
    post(priority() === VISIBLE);
  });
}
