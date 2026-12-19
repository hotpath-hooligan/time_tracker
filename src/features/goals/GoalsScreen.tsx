import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { goalLabelIds, goalName } from '../../domain/goals';
import type { Goal, ISODate } from '../../domain/types';
import { useLabels, type Labels } from '../../ui/common';
import { GoalLabels } from '../../ui/GoalLabels';
import { EditIcon } from '../../ui/icons';
import { Progress } from '../../ui/Progress';
import { Streak } from '../../ui/Streak';
import { formatDateRange, goalProgress, goalTiming, paceText, useGoalStats, type GoalTiming } from '../../ui/useGoalStats';
import { useGoalStreak } from '../../ui/useLabelRecords';
import { useToday } from '../../ui/useToday';
import { GoalForm } from './GoalForm';

const SECTIONS: { timing: GoalTiming; title: string }[] = [
  { timing: 'active', title: 'Active' },
  { timing: 'upcoming', title: 'Upcoming' },
  { timing: 'ended', title: 'Ended' },
  { timing: 'completed', title: 'Completed' },
];

/** Those still to do by what ends first; those over with by the most recent. */
function byDate(a: Goal, b: Goal, timing: GoalTiming): number {
  if (timing === 'completed') return (b.completedOn ?? '').localeCompare(a.completedOn ?? '') || b.updatedAt - a.updatedAt;
  return timing === 'ended' ? b.endDate.localeCompare(a.endDate) : a.endDate.localeCompare(b.endDate);
}

export function GoalsScreen() {
  const goals = useLiveQuery(() => repos.goals.list(), []);
  const labels = useLabels();
  const counts = useLiveQuery(() => repos.todos.counts(), []);
  const today = useToday();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Goal | null>(null);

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
        <p className="placeholder">No goals yet. Add one, and list what to get done.</p>
      )}

      {SECTIONS.map(({ timing, title }) => {
        const inSection = goals.filter((g) => goalTiming(g, today) === timing).sort((a, b) => byDate(a, b, timing));
        if (inSection.length === 0) return null;
        return (
          <div key={timing}>
            <h2>{title}</h2>
            <ul className="task-list">
              {inSection.map((g) => (
                <GoalRow
                  key={g.id}
                  goal={g}
                  labels={labels}
                  today={today}
                  items={counts[g.id]}
                  onEdit={() => setEditing(g)}
                />
              ))}
            </ul>
          </div>
        );
      })}

      {creating && (
        // The goal has no hours until it has a checklist, so its page opens next.
        <GoalForm onClose={() => setCreating(false)} onCreated={(goal) => navigate(`/goals/${goal.id}`)} />
      )}
      {editing && <GoalForm initial={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

interface RowProps {
  goal: Goal;
  labels: Labels;
  today: ISODate;
  /** The checklist's counts (FR-8.4). Absent when it's empty. */
  items?: { done: number; total: number };
  onEdit: () => void;
}

function GoalRow({ goal, labels, today, items, onEdit }: RowProps) {
  const label = labels.byId.get(goal.labelId);
  const name = goalName(goal, label);
  const stats = useGoalStats(goal, today);
  const progress = stats && goalProgress(stats);
  const pace = stats ? paceText(goal, stats, today) : null;
  const streakDays = useGoalStreak(goal, today);
  // Not under a goal that goes by its only label's name.
  const showLabels = goalLabelIds(goal).length > 1 || name !== label?.name;

  return (
    <li className="goal-row" style={{ '--c': label?.color ?? '#9ca3af' } as CSSProperties}>
      <Link className="task-button" to={`/goals/${goal.id}`}>
        <span className="swatch" style={{ background: label?.color ?? '#9ca3af' }} aria-hidden />
        <span className="task-main">
          <span className="task-label">
            {name}
            {goalTiming(goal, today) === 'active' && <Streak days={streakDays} />}
          </span>
          {showLabels && <GoalLabels goal={goal} labels={labels} />}
          <span className="task-time">
            {formatDateRange(goal)}
            {goal.checklistCompletedOn !== undefined
              ? ' · checklist done'
              : items && ` · ${items.done} of ${items.total} done`}
          </span>
          {progress && (
            <>
              <span className="progress-text">
                {progress.text}
                {pace && <span className={`pace ${pace.tone}`}> · {pace.text}</span>}
              </span>
              <Progress pct={progress.pct} />
            </>
          )}
        </span>
      </Link>
      <button type="button" className="icon-button ghost" aria-label={`Edit ${name}`} onClick={onEdit}>
        <EditIcon />
      </button>
    </li>
  );
}
