import { format, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { formatDuration } from '../../domain/time';
import { isTracked, type DayTask } from '../../domain/types';
import { useLabels } from '../../ui/common';
import { Modal } from '../../ui/Modal';
import { TaskForm } from '../../ui/TaskForm';
import { TaskRow } from '../../ui/TaskRow';

type Editing = { task?: DayTask } | null;

export function DayEditorScreen() {
  const { date = '' } = useParams();
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(parseISO(date).getTime());

  const tasks = useLiveQuery(() => (valid ? repos.days.listTasks(date) : []), [date, valid]);
  const totals = useLiveQuery(
    async (): Promise<Record<string, number>> => (valid ? repos.focus.totalsForDate(date) : {}),
    [date, valid],
  );
  const labels = useLabels();
  const [editing, setEditing] = useState<Editing>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ task: DayTask; focusMin: number } | null>(null);

  if (!valid) return <p className="error">Invalid date.</p>;
  if (!tasks || !totals || !labels) return null;

  // FR-4.2: deleting a task with focus time needs confirmation.
  async function requestDelete(task: DayTask) {
    const focusMin = (totals![task.id] ?? 0) / 60;
    if (focusMin > 0) {
      setEditing(null);
      setConfirmDelete({ task, focusMin });
    } else {
      await repos.days.deleteTask(task.id);
    }
  }

  return (
    <section>
      <header className="screen-header">
        <h1>Edit {format(parseISO(date), 'EEE d MMM')}</h1>
        <button className="primary" onClick={() => setEditing({})}>
          Add task
        </button>
      </header>
      <p className="muted">
        Changes apply to this day only. <Link to={`/today?date=${date}`}>Back to day</Link>
      </p>

      {tasks.length === 0 ? (
        <p className="placeholder">No tasks on this day.</p>
      ) : (
        <ul className="task-list">
          {tasks.map((t) => (
            <TaskRow
              key={t.id}
              startMin={t.startMin}
              endMin={t.endMin}
              label={labels.byId.get(t.labelId)}
              dimmed={!isTracked(labels.byId.get(t.labelId))}
              onClick={() => setEditing({ task: t })}
            />
          ))}
        </ul>
      )}

      {editing && (
        <TaskForm
          title={editing.task ? 'Edit task' : 'Add task'}
          initial={editing.task}
          allowOvernight
          onSave={(v) => repos.days.saveTask({ ...v, date, id: editing.task?.id })}
          onDelete={editing.task ? () => requestDelete(editing.task!) : undefined}
          onClose={() => setEditing(null)}
        />
      )}

      {confirmDelete && (
        <Modal title="Delete task?" onClose={() => setConfirmDelete(null)}>
          <p className="error">This deletes {formatDuration(confirmDelete.focusMin)} of recorded focus time.</p>
          <div className="actions">
            <span className="spacer" />
            <button onClick={() => setConfirmDelete(null)}>Cancel</button>
            <button
              className="danger"
              onClick={async () => {
                await repos.days.deleteTask(confirmDelete.task.id);
                setConfirmDelete(null);
              }}
            >
              Delete
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
