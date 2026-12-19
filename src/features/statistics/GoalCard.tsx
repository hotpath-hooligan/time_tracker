import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import type { Goal, ISODate, Label } from '../../domain/types';
import { Progress } from '../../ui/Progress';
import { Streak } from '../../ui/Streak';
import { formatDateRange, goalProgress, goalTiming, paceText, useGoalStats } from '../../ui/useGoalStats';
import { useLabelRecords } from '../../ui/useLabelRecords';
import { labelPath } from './paths';

interface Props {
  goal: Goal;
  label?: Label;
  today: ISODate;
  /** Opens the label's page. Off on that page itself. */
  link?: boolean;
}

/** One goal: progress and pace, and its label's streak while it's active. The screen's heading names its label. */
export function GoalCard({ goal, label, today, link = true }: Props) {
  const s = useGoalStats(goal, today);
  const records = useLabelRecords(today, goal.labelId);
  if (!s || !records) return null;
  const progress = goalProgress(s);
  const pace = paceText(goal, s, today);
  const style = { '--c': label?.color } as CSSProperties;

  const body = (
    <>
      <span className="card-top">
        <span className="muted">{formatDateRange(goal)}</span>
        {goalTiming(goal, today) === 'active' && <Streak days={records.get(goal.labelId)?.streakDays} />}
      </span>
      <p>
        {progress.text}
        {pace && <span className={`pace ${pace.tone}`}> · {pace.text}</span>}
      </p>
      <Progress pct={progress.pct} />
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
