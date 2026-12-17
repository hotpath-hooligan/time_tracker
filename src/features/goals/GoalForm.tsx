import { addDays, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { toISODate } from '../../domain/time';
import { isTracked, type Goal } from '../../domain/types';
import { errorMessage, useLabels } from '../../ui/common';
import { Modal } from '../../ui/Modal';
import { useToday } from '../../ui/useToday';

interface Props {
  initial?: Goal;
  onClose: () => void;
  onDeleted?: () => void;
}

export function GoalForm({ initial, onClose, onDeleted }: Props) {
  const labels = useLabels();
  const today = useToday();
  const [labelId, setLabelId] = useState(initial?.labelId ?? '');
  const [hours, setHours] = useState(initial ? String(Math.floor(initial.targetMin / 60)) : '10');
  const [minutes, setMinutes] = useState(initial ? String(initial.targetMin % 60) : '0');
  const [startDate, setStartDate] = useState(initial?.startDate ?? today);
  const [endDate, setEndDate] = useState(initial?.endDate ?? toISODate(addDays(parseISO(today), 29)));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const itemCount = useLiveQuery(async () => (initial ? (await repos.todos.listItems(initial.id)).length : 0), [initial?.id]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const h = Number(hours);
    const m = Number(minutes);
    if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || m < 0 || m > 59) {
      return setError('Enter whole hours, and minutes from 0 to 59');
    }
    setBusy(true);
    try {
      await repos.goals.save({ id: initial?.id, labelId, targetMin: h * 60 + m, startDate, endDate });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!initial) return;
    setBusy(true);
    try {
      await repos.goals.delete(initial.id);
      onClose();
      onDeleted?.();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  if (!labels || itemCount === undefined) return null;

  if (confirmDelete) {
    return (
      <Modal title="Delete goal?" onClose={onClose}>
        <p>
          This deletes the goal and its checklist ({itemCount} {itemCount === 1 ? 'item' : 'items'}). The time you tracked stays.
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <span className="spacer" />
          <button disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className="danger" disabled={busy} onClick={() => void remove()}>
            Delete goal
          </button>
        </div>
      </Modal>
    );
  }

  // FR-2.6: goals count tracked time, so only tracked labels can have one.
  const choices = labels.list.filter((l) => isTracked(l));

  return (
    <Modal title={initial ? 'Edit goal' : 'New goal'} onClose={onClose}>
      {choices.length === 0 ? (
        <>
          <p>
            Goals are set per tracked label. <Link to="/routine">Add a task to your routine</Link> to create a label, or
            turn on time tracking for one in Settings.
          </p>
          <div className="actions">
            <span className="spacer" />
            <button onClick={onClose}>Close</button>
          </div>
        </>
      ) : (
        <form className="form" onSubmit={submit}>
          <label>
            Label
            <select required value={labelId} onChange={(e) => setLabelId(e.target.value)}>
              <option value="" disabled>
                Choose a label
              </option>
              {choices.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>

          <div className="row">
            <label>
              Target hours
              <input type="number" inputMode="numeric" min={0} step={1} required value={hours} onChange={(e) => setHours(e.target.value)} />
            </label>
            <label>
              Minutes
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={59}
                step={1}
                required
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </label>
          </div>

          <div className="row">
            <label>
              From
              <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </label>
            <label>
              To
              <input type="date" required min={startDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </label>
          </div>

          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}

          <div className="actions">
            {initial && (
              <button
                type="button"
                className="danger"
                disabled={busy}
                onClick={() => (itemCount > 0 ? setConfirmDelete(true) : void remove())}
              >
                Delete
              </button>
            )}
            <span className="spacer" />
            <button type="button" disabled={busy} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="primary" disabled={busy}>
              Save
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
