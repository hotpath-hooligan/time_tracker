import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { formatDuration } from '../../domain/time';
import { isTaskTracked, type RoutineTask } from '../../domain/types';
import { useLabels } from '../../ui/common';
import { TaskForm } from '../../ui/TaskForm';
import { TaskRow } from '../../ui/TaskRow';

type Editing = { task?: RoutineTask } | null;

export function RoutineScreen() {
  const tasks = useLiveQuery(() => repos.routine.listTasks(), []);
  const labels = useLabels();
  const [editing, setEditing] = useState<Editing>(null);

  if (!tasks || !labels) return null;
  // FR-2.6: untracked blocks (lunch, commute) are listed but not counted as planned work.
  const minutes = (tracked: boolean) =>
    tasks
      .filter((t) => isTaskTracked(t, labels.byId.get(t.labelId)) === tracked)
      .reduce((sum, t) => sum + t.endMin - t.startMin, 0);
  const trackedMin = minutes(true);
  const untrackedMin = minutes(false);

  return (
    <section>
      <header className="screen-header">
        <h1>Routine</h1>
        <button className="primary" onClick={() => setEditing({})}>
          Add task
        </button>
      </header>

      {tasks.length === 0 ? (
        <p className="placeholder">No tasks yet. Add your first time block, for example 09:00–10:00 learn_french.</p>
      ) : (
        <>
          <p className="muted">
            {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}, {formatDuration(trackedMin)} tracked
            {untrackedMin > 0 && ` (plus ${formatDuration(untrackedMin)} untracked)`}. Changes apply to days you apply
            the routine to from now on.
          </p>
          <ul className="task-list">
            {tasks.map((t) => (
              <TaskRow
                key={t.id}
                startMin={t.startMin}
                endMin={t.endMin}
                label={labels.byId.get(t.labelId)}
                dimmed={!isTaskTracked(t, labels.byId.get(t.labelId))}
                onClick={() => setEditing({ task: t })}
              />
            ))}
          </ul>
          <Link className="button primary block" to="/apply">
            Apply to days…
          </Link>
        </>
      )}

      {editing && (
        <TaskForm
          title={editing.task ? 'Edit task' : 'Add task'}
          initial={editing.task}
          onSave={(v) => repos.routine.saveTask({ ...v, id: editing.task?.id })}
          onDelete={editing.task ? () => repos.routine.deleteTask(editing.task!.id) : undefined}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}
