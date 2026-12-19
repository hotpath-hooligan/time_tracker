import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import type { Goal, ISODate, Label } from '../../domain/types';
import { Progress } from '../../ui/Progress';
import { Streak } from '../../ui/Streak';
import { formatDateRange, goalProgress, goalTiming, paceText, useGoalStats } from '../../ui/useGoalStats';
import { useGoalStreak } from '../../ui/useLabelRecords';

interface Props {
  goal: Goal;
  /** Gives the card its color. */
  label?: Label;
  today: ISODate;
  /** Names the goal and opens its page. Off on that page itself. */
  link?: boolean;
}

/** One goal: progress and pace, and its streak while it's active. */
export function GoalCard({ goal, label, today, link = false }: Props) {
  const s = useGoalStats(goal, today);
  const streakDays = useGoalStreak(goal, today);
  if (!s || streakDays === undefined) return null;
  const progress = goalProgress(s);
  const pace = paceText(goal, s, today);
  const style = { '--c': label?.color } as CSSProperties;

  const body = (
    <>
      {link && goal.name !== undefined && <strong className="card-name">{goal.name}</strong>}
      <span className="card-top">
        <span className="muted">{formatDateRange(goal)}</span>
        {goalTiming(goal, today) === 'active' && <Streak days={streakDays} />}
      </span>
      <p>
        {progress.text}
        {pace && <span className={`pace ${pace.tone}`}> · {pace.text}</span>}
      </p>
      <Progress pct={progress.pct} />
    </>
  );
  return link ? (
    <Link className="card card-link" to={`/goals/${goal.id}`} style={style}>
      {body}
    </Link>
  ) : (
    <article className="card" style={style}>
      {body}
    </article>
  );
}
