import { useState, type FormEvent } from 'react';
import { repos } from '../db/repositories';
import { formatHHmm, parseHHmm } from '../domain/time';
import { isTracked } from '../domain/types';
import { errorMessage, LABEL_COLORS, useLabels } from './common';
import { Modal } from './Modal';

export interface TaskFormValue {
  labelId: string;
  startMin: number;
  endMin: number;
  /** FR-2.6: absent means tracked. */
  tracked?: boolean;
}

interface Props {
  title: string;
  initial?: TaskFormValue;
  /** Throws ValidationError for overlaps etc.; the message is shown in the form. */
  onSave: (value: TaskFormValue) => Promise<unknown>;
  onDelete?: () => Promise<unknown>;
  onClose: () => void;
  /** FR-4.4: day tasks may end after midnight; onSave then gets an end before the start. */
  allowOvernight?: boolean;
}

const NEW_LABEL = '__new__';

export function TaskForm({ title, initial, onSave, onDelete, onClose, allowOvernight = false }: Props) {
  const labels = useLabels();
  const [start, setStart] = useState(initial ? formatHHmm(initial.startMin) : '09:00');
  // "24:00" isn't a valid <input type="time"> value; show 23:59 and save it as end of day.
  const [end, setEnd] = useState(initial ? formatHHmm(Math.min(initial.endMin, 1439)) : '10:00');
  const [labelId, setLabelId] = useState(initial?.labelId ?? '');
  const [newLabelName, setNewLabelName] = useState('');
  const [tracked, setTracked] = useState(initial ? isTracked(initial) : true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // "HH:mm" strings compare in time order. An end of 00:00 or 23:59 means midnight.
  const endsAtMidnight = end === '00:00' || end === '23:59';
  const overnight = allowOvernight && !endsAtMidnight && end < start;

  const creatingLabel = labelId === NEW_LABEL || (labels !== undefined && labels.list.length === 0);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      let id = labelId;
      if (creatingLabel) {
        const color = LABEL_COLORS[(labels?.list.length ?? 0) % LABEL_COLORS.length];
        id = (await repos.labels.create(newLabelName, color)).id;
        setLabelId(id); // if the task save fails, don't try to create the label again
      }
      if (!id) throw new Error('No label selected');
      const endMin = endsAtMidnight ? 1440 : parseHHmm(end);
      await onSave({ labelId: id, startMin: parseHHmm(start), endMin, tracked });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!onDelete) return;
    setBusy(true);
    try {
      await onDelete();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} className="form">
        <div className="row">
          <label>
            Start
            <input type="time" required value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label>
            End
            <input type="time" required value={end} onChange={(e) => setEnd(e.target.value)} />
          </label>
        </div>
        {overnight && (
          <p className="muted small">
            Runs past midnight: saved as {start}–24:00 on this day and 00:00–{end} on the next day.
          </p>
        )}

        {labels && labels.list.length > 0 && (
          <label>
            Label
            <select required value={labelId} onChange={(e) => setLabelId(e.target.value)}>
              <option value="" disabled>
                Choose a label
              </option>
              {labels.list.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
              <option value={NEW_LABEL}>+ New label…</option>
            </select>
          </label>
        )}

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
        <label className="checkbox">
          <input type="checkbox" checked={tracked} onChange={(e) => setTracked(e.target.checked)} />
          Track time
          <span className="muted small">Turn off for daily activities like lunch or commute.</span>
        </label>

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        <div className="actions">
          {onDelete && (
            <button type="button" className="danger" disabled={busy} onClick={remove}>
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
