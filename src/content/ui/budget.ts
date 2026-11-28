const ROW_BUDGET = 8000;

export interface Body {
  keep: boolean;
  rows: number;
  busy: boolean;
  release(): boolean;
}

const bodies = new Set<Body>();
let pending = false;

export function enforceBudget(list: Iterable<Body>, budget: number): void {
  const all = [...list];
  let total = all.reduce((sum, body) => sum + body.rows, 0);
  if (total <= budget) return;
  const candidates = all.filter((body) => !body.keep && !body.busy && body.rows > 0).sort((a, b) => b.rows - a.rows);
  for (const body of candidates) {
    if (total <= budget) return;
    const rows = body.rows;
    if (body.release()) total -= rows;
  }
}

function run() {
  pending = false;
  enforceBudget(bodies, ROW_BUDGET);
}

export function checkBudget(): void {
  if (pending) return;
  pending = true;
  requestIdleCallback(run, { timeout: 1000 });
}

export function trackBody(body: Body): () => void {
  bodies.add(body);
  return () => {
    bodies.delete(body);
  };
}
