/** A thin progress bar, full at 100%. Takes the label color (`--c`) unless given one. */
export function Progress({ pct, color }: { pct: number; color?: string }) {
  return (
    <span className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(pct, 100)}>
      <span style={{ width: `${Math.min(pct, 100)}%`, background: color }} />
    </span>
  );
}
