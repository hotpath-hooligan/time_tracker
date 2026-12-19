import { addDays, parseISO } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type CSSProperties, type FormEvent } from 'react';
import { repos, ValidationError } from '../../db/repositories';
import { goalLabelIds, goalName } from '../../domain/goals';
import { labelIdFor, MAX_LABEL_LENGTH } from '../../domain/ids';
import { isSystemLabel } from '../../domain/systemLabels';
import { toISODate } from '../../domain/time';
import { MAX_GOAL_NAME, type Goal, type Label } from '../../domain/types';
import { createLabel, errorMessage, useLabels } from '../../ui/common';
import { DateField } from '../../ui/DatePicker';
import { Modal } from '../../ui/Modal';
import { useToday } from '../../ui/useToday';

type NewLabel = Pick<Label, 'id' | 'name'>;

interface Props {
  initial?: Goal;
  onClose: () => void;
  onCreated?: (goal: Goal) => void;
  onDeleted?: () => void;
}

/** A goal's name, labels and dates. Its hours come from its checklist (FR-8.2). */
export function GoalForm({ initial, onClose, onCreated, onDeleted }: Props) {
  const labels = useLabels();
  const today = useToday();
  // null: not typed yet, for a goal from before they had names.
  const [typedName, setTypedName] = useState<string | null>(initial ? (initial.name ?? null) : '');
  const [picked, setPicked] = useState<string[]>(initial ? goalLabelIds(initial) : []);
  /** Labels typed here, created on saving. */
  const [added, setAdded] = useState<NewLabel[]>([]);
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);
  const [startDate, setStartDate] = useState(initial?.startDate ?? today);
  const [endDate, setEndDate] = useState(initial?.endDate ?? toISODate(addDays(parseISO(today), 29)));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const itemCount = useLiveQuery(async () => (initial ? (await repos.todos.listItems(initial.id)).length : 0), [initial?.id]);

  if (!labels || itemCount === undefined) return null;

  const name = typedName ?? (initial ? goalName(initial, labels.byId.get(initial.labelId)) : '');
  // Everyday labels take no goals (FR-2.6), but one from before they were built in can still be edited.
  const existing = [...labels.list, ...labels.system.filter((l) => initial && goalLabelIds(initial).includes(l.id))];
  const choices: (NewLabel & { color?: string })[] = [
    ...existing,
    ...added.filter((a) => !existing.some((l) => l.id === a.id)),
  ];
  // With none to pick from yet, the user starts on a new one.
  const typingLabel = adding || choices.length === 0;

  function toggle(id: string) {
    setError(null);
    setPicked(picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id]);
  }

  /** The labels with the one being typed, if any. One that exists already is just picked. */
  function withDraft(): { ids: string[]; created: NewLabel[] } {
    const text = draft.trim();
    if (!text) return { ids: picked, created: added };
    const id = labelIdFor(text);
    const known = choices.some((l) => l.id === id);
    if (!known && isSystemLabel(id)) throw new ValidationError(`${text} can't have goals`);
    return {
      ids: picked.includes(id) ? picked : [...picked, id],
      created: known ? added : [...added, { id, name: text }],
    };
  }

  function addDraft() {
    setError(null);
    try {
      const { ids, created } = withDraft();
      setPicked(ids);
      setAdded(created);
      setDraft('');
      setAdding(false);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { ids, created } = withDraft();
      const [labelId, ...otherLabelIds] = ids;
      if (labelId === undefined) throw new ValidationError('Choose a label');
      // Read again: if saving the goal failed before, they were already created.
      const stored = (await repos.labels.list()).filter((l) => !isSystemLabel(l.id));
      const missing = created.filter((l) => ids.includes(l.id) && !stored.some((s) => s.id === l.id));
      for (const [i, l] of missing.entries()) await createLabel(l.name, stored.length + i);
      const goal = await repos.goals.save({ id: initial?.id, name, labelId, otherLabelIds, startDate, endDate });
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

  return (
    <Modal title={initial ? 'Edit goal' : 'New goal'} onClose={onClose} quiet={initial !== undefined}>
      <form className="form" onSubmit={submit}>
        <label>
          Name
          <input
            required
            maxLength={MAX_GOAL_NAME}
            placeholder="e.g. Pass French B1"
            value={name}
            onChange={(e) => setTypedName(e.target.value)}
          />
        </label>

        <div className="form-group" role="group" aria-labelledby="goal-labels">
          <span id="goal-labels">Labels</span>
          <div className="label-chips">
            {choices.map((l) => (
              <button
                key={l.id}
                type="button"
                className="chip"
                aria-pressed={picked.includes(l.id)}
                style={{ '--c': l.color } as CSSProperties}
                onClick={() => toggle(l.id)}
              >
                <span className="label-dot" aria-hidden />
                {l.name}
              </button>
            ))}
            {!typingLabel && (
              <button type="button" className="chip" onClick={() => setAdding(true)}>
                + New label
              </button>
            )}
          </div>
          {typingLabel && (
            <div className="new-label">
              <input
                aria-label="New label"
                autoFocus={adding}
                maxLength={MAX_LABEL_LENGTH}
                placeholder="e.g. learn_french"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  // Adds the label rather than saving the goal. Not while an input method is composing a word.
                  if (e.key !== 'Enter' || e.nativeEvent.isComposing || !draft.trim()) return;
                  e.preventDefault();
                  addDraft();
                }}
              />
              <button type="button" disabled={!draft.trim()} onClick={addDraft}>
                Add
              </button>
            </div>
          )}
        </div>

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
