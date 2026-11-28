export function Blocks({ added, deleted }: { added: number; deleted: number }) {
  const total = Math.max(added + deleted, 5);
  let green = Math.max(added > 0 ? 1 : 0, Math.round((5 * added) / total));
  let red = Math.max(deleted > 0 ? 1 : 0, Math.round((5 * deleted) / total));
  while (green + red > 5) {
    if (green >= red) green--;
    else red--;
  }
  return (
    <span class="blocks" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <i key={i} class={i < green ? 'g' : i < green + red ? 'r' : undefined} />
      ))}
    </span>
  );
}

export function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}
