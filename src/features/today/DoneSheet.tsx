import { useLiveQuery } from 'dexie-react-hooks';
import type { CSSProperties } from 'react';
import { repos } from '../../db/repositories';
import { taskName } from '../../domain/taskNames';
import { formatDuration, formatHHmm } from '../../domain/time';
import { pctDone } from '../../domain/timeSpent';
import type { DayTask, Label } from '../../domain/types';
import { Modal } from '../../ui/Modal';
import { DoneSlider } from './DoneSlider';

interface Props {
  task: DayTask;
  label: Label | undefined;
  onClose: () => void;
}

/** FR-2.8: how much of a task was done, for one with Track time off. A tap opens it, as it opens the timer for others. */
export function DoneSheet({ task, label, onClose }: Props) {
  const pct = useLiveQuery(
    async () => pctDone((await repos.days.getTask(task.id)) ?? task, await repos.focus.totalsForDate(task.date)),
    [task],
  );
  if (pct === undefined) return null;

  const name = taskName(task, label) ?? 'Unknown label';
  return (
    <Modal title={name} onClose={onClose}>
      <p className="muted">
        {formatHHmm(task.startMin)}–{formatHHmm(task.endMin)} · {formatDuration(task.endMin - task.startMin)}
      </p>
      <div className="done-sheet" style={{ '--c': label?.color ?? 'var(--accent)' } as CSSProperties}>
        <DoneSlider name={`${name} done`} pct={pct} onSave={(next) => repos.days.setDonePct(task.id, next)} />
      </div>
      <div className="actions">
        <span className="spacer" />
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}
