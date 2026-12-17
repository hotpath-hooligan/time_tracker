import { Link } from 'react-router-dom';
import { formatDuration } from '../../domain/time';
import type { Goal, ISODate, Label } from '../../domain/types';
import { formatDateRange, paceText, useGoalStats } from '../../ui/useGoalStats';
import { labelPath } from './paths';

/** One goal: progress and pace. */
export function GoalCard({ goal, label, today, link = true }: { goal: Goal; label?: Label; today: ISODate; link?: boolean }) {
  const s = useGoalStats(goal, today);
  if (!s) return null;
  const pct = Math.round((s.doneMin / goal.targetMin) * 100);
  const pace = paceText(goal, s, today);

  const body = (
    <>
      <header className="card-header">
        <strong>{label?.name ?? 'Unknown label'}</strong>
        <span className="muted">{formatDateRange(goal)}</span>
      </header>
      <p>
        {formatDuration(s.doneMin)} of {formatDuration(goal.targetMin)} ({pct}%) ·{' '}
        <span className={`pace ${pace.tone}`}>{pace.text}</span>
      </p>
      <Progress pct={pct} color={label?.color} />

    </>
  );
  // The whole card opens the label's page (FR-9.10), except on that page itself.
  return link ? (
    <Link className="card card-link" to={labelPath(goal.labelId)} style={{ borderLeftColor: label?.color }}>
      {body}
    </Link>
  ) : (
    <article className="card" style={{ borderLeftColor: label?.color }}>
      {body}
    </article>
  );
}


export function Progress({ pct, color }: { pct: number; color?: string }) {
  return (
    <span className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(pct, 100)}>
      <span style={{ width: `${Math.min(pct, 100)}%`, background: color }} />
    </span>
  );
}
