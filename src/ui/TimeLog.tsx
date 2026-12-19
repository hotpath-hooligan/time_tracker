import { format, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { repos } from '../db/repositories';
import { taskName } from '../domain/taskNames';
import { formatDuration, formatHHmm } from '../domain/time';
import { MAX_NOTE_LENGTH, type DayTask, type FocusSession, type ISODate, type Label } from '../domain/types';
import { errorMessage } from './common';
import { Modal } from './Modal';
import { SessionNote } from './SessionNote';

interface Props {
  task: DayTask;
  label: Label | undefined;
  today: ISODate;
  onClose: () => void;
}

/**
 * FR-7.3: the focus time recorded on one task, with a way to add time the timer missed and to
 * remove a wrong session. Open it only for today and past days; the repository refuses future days.
 */
export function TimeLog({ task, label, today, onClose }: Props) {
  const sessions = useLiveQuery(
    async () => (await repos.focus.listForTask(task.id)).sort((a, b) => a.startedAt - b.startedAt),
    [task.id],
  );
  const [minutes, setMinutes] = useState('');
  const [note, setNote] = useState('');
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const lengthMin = task.endMin - task.startMin;
  const doneMin = (sessions ?? []).reduce((sum, s) => sum + s.focusSec, 0) / 60;

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    if (await run(() => repos.focus.addManual(task.id, Number(minutes), today, note))) {
      setMinutes('');
      setNote('');
    }
  }

  const title = `${taskName(task, label) ?? 'Task'} · ${format(parseISO(task.date), 'EEE d MMM')}`;

  return (
    <Modal title={title} onClose={onClose}>
      <p className="muted">
        {formatHHmm(task.startMin)}–{formatHHmm(task.endMin)} · {formatDuration(doneMin)} of {formatDuration(lengthMin)}{' '}
        focused
      </p>

      {sessions && sessions.length === 0 && <p className="placeholder">No focus time recorded.</p>}
      {sessions && sessions.length > 0 && (
        <ul className="session-list">
          {sessions.map((s) => (
            <li key={s.id}>
              <div className="session-main">
                <span>
                  <strong>{formatDuration(s.focusSec / 60)}</strong> <span className="muted small">{describe(s)}</span>
                </span>
                <SessionNote session={s} />
              </div>
              {confirmRemove === s.id ? (
                <button className="danger" disabled={busy} onClick={() => void run(() => repos.focus.remove(s.id))}>
                  Confirm remove
                </button>
              ) : (
                <button disabled={busy} onClick={() => setConfirmRemove(s.id)}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <form className="form" onSubmit={add}>
        <label>
          Missed the timer? Add minutes
          <input
            type="number"
            inputMode="numeric"
            required
            min={1}
            max={1440}
            step={1}
            placeholder="e.g. 30"
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
        </label>
        <label>
          Note (optional)
          <input
            maxLength={MAX_NOTE_LENGTH}
            placeholder="e.g. reading on the train"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <span className="spacer" />
          <button type="button" onClick={onClose}>
            Done
          </button>
          <button type="submit" className="primary" disabled={busy}>
            Add time
          </button>
        </div>
      </form>
    </Modal>
  );
}

function describe(s: FocusSession): string {
  if (s.manual) return `added by hand, ${format(s.startedAt, 'd MMM HH:mm')}`;
  return `timer, ${format(s.startedAt, 'HH:mm')}–${format(s.endedAt, 'HH:mm')}`;
}
