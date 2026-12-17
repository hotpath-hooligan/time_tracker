import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { formatDuration } from '../../domain/time';
import type { Goal, ISODate, Label } from '../../domain/types';
import { useLabels } from '../../ui/common';
import { formatDateRange, goalTiming, paceText, useGoalStats, type GoalTiming } from '../../ui/useGoalStats';
import { useToday } from '../../ui/useToday';
import { GoalForm } from './GoalForm';

const SECTIONS: { timing: GoalTiming; title: string }[] = [
  { timing: 'active', title: 'Active' },
  { timing: 'upcoming', title: 'Upcoming' },
  { timing: 'ended', title: 'Ended' },
];

export function GoalsScreen() {
  const goals = useLiveQuery(() => repos.goals.list(), []);
  const labels = useLabels();
  const counts = useLiveQuery(() => repos.todos.counts(), []);
  const today = useToday();
  const [creating, setCreating] = useState(false);

  if (!goals || !labels || !counts) return null;

  return (
    <section>
      <header className="screen-header">
        <h1>Goals</h1>
        <button className="primary" onClick={() => setCreating(true)}>
          New goal
        </button>
      </header>

      {goals.length === 0 && (
        <p className="placeholder">No goals yet. Set a target, for example 10 hours of learn_french this month.</p>
      )}

      {SECTIONS.map(({ timing, title }) => {
        const inSection = goals
          .filter((g) => goalTiming(g, today) === timing)
          .sort((a, b) => (timing === 'ended' ? b.endDate.localeCompare(a.endDate) : a.endDate.localeCompare(b.endDate)));
        if (inSection.length === 0) return null;
        return (
          <div key={timing}>
            <h2>{title}</h2>
            <ul className="task-list">
              {inSection.map((g) => (
                <GoalRow key={g.id} goal={g} label={labels.byId.get(g.labelId)} today={today} items={counts[g.id]} />
              ))}
            </ul>
          </div>
        );
      })}

      {creating && <GoalForm onClose={() => setCreating(false)} />}
    </section>
  );
}

interface RowProps {
  goal: Goal;
  label?: Label;
  today: ISODate;
  /** The checklist's counts (FR-8.4). Absent when it's empty. */
  items?: { done: number; total: number };
}

function GoalRow({ goal, label, today, items }: RowProps) {
  const stats = useGoalStats(goal, today);
  const pct = stats ? Math.round((stats.doneMin / goal.targetMin) * 100) : 0;
  const pace = stats ? paceText(goal, stats, today) : null;

  return (
    <li className="task-row" style={{ '--c': label?.color ?? '#9ca3af' } as CSSProperties}>
      <Link className="task-button" to={`/goals/${goal.id}`}>
        <span className="swatch" style={{ background: label?.color ?? '#9ca3af' }} aria-hidden />
        <span className="task-main">
          <span className="task-label">{label?.name ?? 'Unknown label'}</span>
          <span className="task-time">
            {formatDateRange(goal)}
            {items && ` · ${items.done} of ${items.total} done`}
          </span>
          {stats && (
            <>
              <span className="progress-text">
                {formatDuration(stats.doneMin)} of {formatDuration(goal.targetMin)} ({pct}%)
                {pace && <span className={`pace ${pace.tone}`}> · {pace.text}</span>}
              </span>
              <span className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(pct, 100)}>
                <span style={{ width: `${Math.min(pct, 100)}%`, background: label?.color }} />
              </span>
            </>
          )}
        </span>
      </Link>
    </li>
  );
}
