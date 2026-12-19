import { addDays, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { toISODate } from '../../domain/time';
import type { Goal } from '../../domain/types';
import { errorMessage, useLabels } from '../../ui/common';
import { DateField } from '../../ui/DatePicker';
import { Modal } from '../../ui/Modal';
import { useToday } from '../../ui/useToday';

interface Props {
  initial?: Goal;
  onClose: () => void;
  onCreated?: (goal: Goal) => void;
  onDeleted?: () => void;
}

/** A goal's label and dates. Its hours come from its checklist (FR-8.2). */
export function GoalForm({ initial, onClose, onCreated, onDeleted }: Props) {
  const labels = useLabels();
  const today = useToday();
  const [labelId, setLabelId] = useState(initial?.labelId ?? '');
  const [startDate, setStartDate] = useState(initial?.startDate ?? today);
  const [endDate, setEndDate] = useState(initial?.endDate ?? toISODate(addDays(parseISO(today), 29)));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const itemCount = useLiveQuery(async () => (initial ? (await repos.todos.listItems(initial.id)).length : 0), [initial?.id]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const goal = await repos.goals.save({ id: initial?.id, labelId, startDate, endDate });
      onClose();
      if (!initial) onCreated?.(goal);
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
          Deletes the goal and its {itemCount} checklist {itemCount === 1 ? 'item' : 'items'}.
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

  // Everyday labels take no goals (FR-2.6), but one from before they were built in can still be edited.
  const choices = [...labels.list, ...labels.system.filter((l) => l.id === initial?.labelId)];

  return (
    <Modal title={initial ? 'Edit goal' : 'New goal'} onClose={onClose}>
      {choices.length === 0 ? (
        <>
          <p>
            Goals are set per label. <Link to="/today">Add a task</Link> to create one.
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
            <DateField
              label="From"
              value={startDate}
              onChange={(date) => {
                setStartDate(date);
                if (date > endDate) setEndDate(date);
              }}
            />
            <DateField label="To" value={endDate} min={startDate} onChange={setEndDate} />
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
