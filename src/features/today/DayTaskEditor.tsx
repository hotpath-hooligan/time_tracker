import { useRef, useState } from 'react';
import { repos } from '../../db/repositories';
import { formatDuration } from '../../domain/time';
import type { DayTask, ISODate } from '../../domain/types';
import { Modal } from '../../ui/Modal';
import { TaskForm, type TaskFormValue } from '../../ui/TaskForm';

interface Props {
  date: ISODate;
  /** The task to edit; without one, a new task is added to `date`. */
  task?: DayTask;
  /** A new task's starting values, e.g. the times of unknown time to fill in (FR-13.2). */
  prefill?: TaskFormValue;
  /** What the form is called for screen readers, when it adds. Nothing names it on screen. */
  title?: string;
  /** A new task's label, when it doesn't exist yet (Sleep, FR-13.5). */
  newLabel?: string;
  onClose: () => void;
}

/** FR-4.1–4.4: add, edit or delete one task on one day. Changes apply to that day only. */
export function DayTaskEditor({ date, task, prefill, title = 'Add', newLabel, onClose }: Props) {
  const [confirmDelete, setConfirmDelete] = useState<{ task: DayTask; focusMin: number } | null>(null);
  // The form closes itself after onDelete; when a confirmation follows, stay open for it.
  const confirming = useRef(false);

  // FR-4.2: deleting a task with focus time needs confirmation.
  async function requestDelete(t: DayTask) {
    const totals = await repos.focus.totalsForDate(t.date);
    const focusMin = (totals[t.id] ?? 0) / 60;
    if (focusMin > 0) {
      confirming.current = true;
      setConfirmDelete({ task: t, focusMin });
    } else {
      await repos.days.deleteTask(t.id);
    }
  }

  if (confirmDelete) {
    return (
      <Modal title="Delete?" onClose={onClose}>
        <p className="error">This deletes {formatDuration(confirmDelete.focusMin)} of recorded focus time.</p>
        <div className="actions">
          <span className="spacer" />
          <button onClick={onClose}>Cancel</button>
          <button
            className="danger"
            onClick={async () => {
              await repos.days.deleteTask(confirmDelete.task.id);
              onClose();
            }}
          >
            Delete
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <TaskForm
      title={task ? 'Edit' : title}
      initial={task ?? prefill}
      newLabel={task ? undefined : newLabel}
      allowOvernight
      onSave={(v) => repos.days.saveTask({ ...v, date, id: task?.id })}
      onDelete={task ? () => requestDelete(task) : undefined}
      onClose={() => confirming.current || onClose()}
    />
  );
}
