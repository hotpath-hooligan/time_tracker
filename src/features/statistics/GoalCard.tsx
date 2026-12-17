import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { formatDuration } from '../../domain/time';
import type { Goal, ISODate, Label } from '../../domain/types';
import { Progress } from '../../ui/Progress';
import { formatDateRange, paceText, useGoalStats } from '../../ui/useGoalStats';
import { labelPath } from './paths';

interface Props {
  goal: Goal;
  label?: Label;
  today: ISODate;
  /** Opens the label's page. Off on that page itself. */
  link?: boolean;
  /** Shows the label's name. Off where the screen's heading already says it. */
  named?: boolean;
}

/** One goal: progress and pace. */
export function GoalCard({ goal, label, today, link = true, named = true }: Props) {
  const s = useGoalStats(goal, today);
  if (!s) return null;
  const pct = Math.round((s.doneMin / goal.targetMin) * 100);
  const pace = paceText(goal, s, today);
  const style = { '--c': label?.color } as CSSProperties;

  const body = (
    <>
      <header className="card-header">
        {named && <strong>{label?.name ?? 'Unknown label'}</strong>}
        <span className="muted">{formatDateRange(goal)}</span>
      </header>
      <p>
        {formatDuration(s.doneMin)} of {formatDuration(goal.targetMin)} ({pct}%) ·{' '}
        <span className={`pace ${pace.tone}`}>{pace.text}</span>
      </p>
      <Progress pct={pct} />
    </>
  );
  // The whole card opens the label's page (FR-9.10), except on that page itself.
  return link ? (
    <Link className="card card-link" to={labelPath(goal.labelId)} style={style}>
      {body}
    </Link>
  ) : (
    <article className="card" style={style}>
      {body}
    </article>
  );
}
