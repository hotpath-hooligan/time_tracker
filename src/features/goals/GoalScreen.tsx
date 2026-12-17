import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { useLabels } from '../../ui/common';
import { useToday } from '../../ui/useToday';
import { GoalCard } from '../statistics/GoalCard';
import { TodoItems } from '../todo/TodoItems';
import { GoalForm } from './GoalForm';

/** FR-8.4: one goal: its progress, and a checklist of what to get done in that time. */
export function GoalScreen() {
  const { goalId = '' } = useParams();
  const navigate = useNavigate();
  const today = useToday();
  const labels = useLabels();
  // null once loaded if the goal doesn't exist (deleted here or on another device).
  const goal = useLiveQuery(async () => (await repos.goals.get(goalId)) ?? null, [goalId]);
  const [editing, setEditing] = useState(false);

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

  return (
    <section>
      <Link to="/goals" className="back-link">
        ‹ Goals
      </Link>
      <header className="screen-header">
        <h1 className="todo-title">
          <span className="dot" style={{ background: label?.color ?? '#9ca3af' }} aria-hidden />
          {label?.name ?? 'Unknown label'}
        </h1>
        <button onClick={() => setEditing(true)}>Edit</button>
      </header>

      <div className="cards">
        <GoalCard goal={goal} label={label} today={today} />
      </div>

      <h2>Checklist</h2>
      <TodoItems
        listId={goal.id}
        path={`/goals/${goal.id}`}
        empty="Add what you want to get done, such as a topic to finish. Ticking items doesn't change your pace, which is based on time."
      />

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
