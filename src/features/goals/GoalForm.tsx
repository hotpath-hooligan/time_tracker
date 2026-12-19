import { addDays, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { repos, ValidationError } from '../../db/repositories';
import { labelIdFor } from '../../domain/ids';
import { isSystemLabel } from '../../domain/systemLabels';
import { toISODate } from '../../domain/time';
import type { Goal } from '../../domain/types';
import { createLabel, errorMessage, NEW_LABEL, useLabels } from '../../ui/common';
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
  const [newLabelName, setNewLabelName] = useState('');
  const [startDate, setStartDate] = useState(initial?.startDate ?? today);
  const [endDate, setEndDate] = useState(initial?.endDate ?? toISODate(addDays(parseISO(today), 29)));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const itemCount = useLiveQuery(async () => (initial ? (await repos.todos.listItems(initial.id)).length : 0), [initial?.id]);

  // With none of their own yet, the user starts on a new one.
  const creatingLabel = labelId === NEW_LABEL || (labelId === '' && labels?.list.length === 0);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      let id = labelId;
      if (creatingLabel) {
        // It exists, but isn't in this form's list (FR-2.6).
        if (isSystemLabel(labelIdFor(newLabelName))) throw new ValidationError(`${newLabelName.trim()} can't have goals`);
        id = (await createLabel(newLabelName, labels?.list ?? [])).id;
        setLabelId(id); // if the goal save fails, don't try to create the label again
      }
      const goal = await repos.goals.save({ id: initial?.id, labelId: id, startDate, endDate });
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
      <form className="form" onSubmit={submit}>
        <label>
          Label
          <select required value={creatingLabel ? NEW_LABEL : labelId} onChange={(e) => setLabelId(e.target.value)}>
            <option value="" disabled>
              Choose a label
            </option>
            {choices.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
            <option value={NEW_LABEL}>+ New label…</option>
          </select>
        </label>

        {creatingLabel && (
          <label>
            New label name
            <input
              required
              autoFocus
              placeholder="e.g. learn_french"
              value={newLabelName}
              onChange={(e) => setNewLabelName(e.target.value)}
            />
          </label>
        )}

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
    </Modal>
  );
}
