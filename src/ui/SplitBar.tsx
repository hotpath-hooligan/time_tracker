import { formatDuration } from '../domain/time';
import type { SplitRow } from '../domain/timeSpent';

/**
 * FR-9.1: a thin bar of a day's split (FR-9.11), with the rest of today, still to come, left empty.
 * `label` reads out every part, since the bar has no list beside it.
 */
export function SplitBar({ rows, futureMin = 0, label }: { rows: SplitRow[]; futureMin?: number; label: string }) {
  return (
    <div className="spent-bar" role="img" aria-label={label}>
      {rows.map((r) => (
        <span key={r.key} style={{ flexGrow: r.minutes, background: r.color }} title={`${r.name} ${formatDuration(r.minutes)}`} />
      ))}
      {futureMin > 0 && <span className="spent-future" style={{ flexGrow: futureMin }} />}
    </div>
  );
}
