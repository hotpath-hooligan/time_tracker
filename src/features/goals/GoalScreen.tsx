import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { goalName } from '../../domain/goals';
import { BackLink } from '../../ui/BackLink';
import { errorMessage, useLabels } from '../../ui/common';
import { FinishMark } from '../../ui/FinishMark';
import { GoalLabels } from '../../ui/GoalLabels';
import { useToday } from '../../ui/useToday';
import { GoalCard } from '../statistics/GoalCard';
import { TodoItems } from '../todo/TodoItems';
import { GoalForm } from './GoalForm';

/** FR-8.4: one goal: its progress, a checklist of what to get done, and marking it complete (FR-8.6). */
export function GoalScreen() {
  const { goalId = '' } = useParams();
  const navigate = useNavigate();
  const today = useToday();
  const labels = useLabels();
  // null once loaded if the goal doesn't exist (deleted here or on another device).
  const goal = useLiveQuery(async () => (await repos.goals.get(goalId)) ?? null, [goalId]);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);

  if (goal === undefined || !labels) return null;

  if (goal === null) {
    return (
      <section>
        <h1>Goal not found</h1>
        <p className="placeholder">
          It may have been deleted on another device. <Link to="/goals">Back to your goals</Link>
        </p>
      </section>
    );
  }

  const label = labels.byId.get(goal.labelId);
  const completed = goal.completedOn !== undefined;

  async function toggleCompleted() {
    setError(null);
    try {
      await repos.goals.setCompleted(goalId, !completed);
      setFinishing(!completed);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <section>
      <header className="screen-header">
        <BackLink to="/goals">Goals</BackLink>
        <div className="header-actions">
          <button onClick={() => setEditing(true)}>Edit</button>
          <button className={completed ? undefined : 'primary'} onClick={() => void toggleCompleted()}>
            {completed ? 'Reopen' : 'Complete'}
          </button>
        </div>
      </header>
      <h1 className="todo-title">
        <span className="dot" style={{ background: label?.color ?? '#9ca3af' }} aria-hidden />
        {goalName(goal, label)}
      </h1>
      <GoalLabels goal={goal} labels={labels} link />

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className="cards">
        <GoalCard goal={goal} label={label} today={today} />
      </div>

      <h2>Checklist</h2>
      <TodoItems
        listId={goal.id}
        path={`/goals/${goal.id}`}
        timed
        completedOn={goal.checklistCompletedOn}
        color={label?.color}
      />

      {finishing && <FinishMark color={label?.color} onEnd={() => setFinishing(false)} />}

      {editing && (
        <GoalForm
          initial={goal}
          onClose={() => setEditing(false)}
          onDeleted={() => navigate('/goals', { replace: true })}
        />
      )}
    </section>
  );
}
