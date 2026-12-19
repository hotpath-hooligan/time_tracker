import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type FormEvent } from 'react';
import { repos } from '../db/repositories';
import { goalName, takesTasksOn } from '../domain/goals';
import { isSystemLabel } from '../domain/systemLabels';
import { pastTasks, sameNamedTask, type PastTask } from '../domain/taskNames';
import { formatHHmm, parseHHmm } from '../domain/time';
import type { ISODate } from '../domain/types';
import { createLabel, errorMessage, useLabels } from './common';
import { TimeField } from './ClockPicker';
import { Modal } from './Modal';
import { NameField } from './NameField';

export interface TaskFormValue {
  name?: string;
  labelId: string;
  goalId?: string;
  /** FR-2.7: Track time is off. */
  noTimer?: boolean;
  startMin: number;
  endMin: number;
}

interface Props {
  /** For screen readers only: the time can be anything, so the form isn't headed "task". */
  title: string;
  /** The day it's on, which decides the goals it can be for (FR-8.3). */
  date: ISODate;
  initial?: TaskFormValue;
  /** Throws ValidationError for overlaps etc.; the message is shown in the form. */
  onSave: (value: TaskFormValue) => Promise<unknown>;
  onDelete?: () => Promise<unknown>;
  onClose: () => void;
  /** FR-4.4: day tasks may end after midnight; onSave then gets an end before the start. */
  allowOvernight?: boolean;
}

const NEW_LABEL = '__new__';

export function TaskForm({ title, date, initial, onSave, onDelete, onClose, allowOvernight = false }: Props) {
  const labels = useLabels();
  const allGoals = useLiveQuery(() => repos.goals.list(), []);
  const latest = useLiveQuery(() => repos.days.listLatest(), []);
  const past = useMemo(() => latest && labels && pastTasks(latest, (id) => labels.byId.get(id)), [latest, labels]);
  const [name, setName] = useState(initial?.name ?? '');
  const [start, setStart] = useState(initial ? formatHHmm(initial.startMin) : '09:00');
  // The clock has no 24:00: show 23:59 and save it as end of day.
  const [end, setEnd] = useState(initial ? formatHHmm(Math.min(initial.endMin, 1439)) : '10:00');
  const [labelId, setLabelId] = useState(initial?.labelId ?? '');
  const [goalId, setGoalId] = useState(initial?.goalId ?? '');
  const [trackTime, setTrackTime] = useState(!initial?.noTimer);
  /** The label, goal or Track time was chosen, so typing a name used before leaves them alone. */
  const [chosen, setChosen] = useState(!!initial?.labelId);
  const [newLabelName, setNewLabelName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // "HH:mm" strings compare in time order. An end of 00:00 or 23:59 means midnight.
  const endsAtMidnight = end === '00:00' || end === '23:59';
  const overnight = allowOvernight && !endsAtMidnight && end < start;

  // With none of their own yet, the user starts on a new one.
  const creatingLabel = labelId === NEW_LABEL || (labelId === '' && labels?.list.length === 0);

  if (!labels || !allGoals || !past) return null;

  // The one it has stays, even if that's over by now.
  const goals = allGoals
    .filter((g) => takesTasksOn(g, date) || g.id === initial?.goalId)
    .map((g) => ({ id: g.id, name: goalName(g, labels.byId.get(g.labelId)) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const goal = goals.find((g) => g.id === goalId);
  // Everyday time counts towards no goal, and is never timed (FR-2.6).
  const everyday = isSystemLabel(labelId);

  /** FR-4.5: the same label, goal and Track time as last time. */
  function fillFrom(task: PastTask) {
    setLabelId(task.labelId);
    setGoalId(task.goalId ?? '');
    setTrackTime(!task.noTimer);
  }

  function typeName(text: string) {
    setName(text);
    const same = !chosen && sameNamedTask(past!, text);
    if (same) fillFrom(same);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      let id = labelId;
      if (creatingLabel) {
        id = (await createLabel(newLabelName, labels!.list.length)).id;
        setLabelId(id); // if the task save fails, don't try to create the label again
      }
      if (!id) throw new Error('No label selected');
      const endMin = endsAtMidnight ? 1440 : parseHHmm(end);
      await onSave({
        name,
        labelId: id,
        goalId: everyday ? undefined : goal?.id,
        noTimer: !everyday && !trackTime,
        startMin: parseHHmm(start),
        endMin,
      });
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
    <Modal title={title} hideTitle quiet={!!initial?.labelId} onClose={onClose}>
      <form onSubmit={submit} className="form">
        <NameField
          value={name}
          placeholder={labels.byId.get(labelId)?.name}
          past={past}
          labels={labels}
          goalNameOf={(id) => goals.find((g) => g.id === id)?.name}
          onChange={typeName}
          onPick={(task) => {
            setName(task.name);
            fillFrom(task);
          }}
        />

        <div className="row">
          <TimeField label="Start" value={start} onChange={setStart} />
          <TimeField label="End" value={end} onChange={setEnd} />
        </div>
        {overnight && (
          <p className="muted small">
            Runs past midnight: saved as {start}–24:00 on this day and 00:00–{end} on the next day.
          </p>
        )}

        <label>
          Label
          <select
            required
            value={creatingLabel ? NEW_LABEL : labelId}
            onChange={(e) => {
              setLabelId(e.target.value);
              setChosen(true);
            }}
          >
            <option value="" disabled>
              Choose a label
            </option>
            {labels.list.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
            {/* FR-2.6: time with one of these only counts as spent. */}
            <optgroup label="Everyday">
              {labels.system.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </optgroup>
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

        {!everyday && goals.length > 0 && (
          <label>
            Goal
            <select
              value={goal?.id ?? ''}
              onChange={(e) => {
                setGoalId(e.target.value);
                setChosen(true);
              }}
            >
              <option value="">None</option>
              {goals.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
        )}

        {!everyday && (
          <label className="checkbox">
            <input
              type="checkbox"
              checked={trackTime}
              onChange={(e) => {
                setTrackTime(e.target.checked);
                setChosen(true);
              }}
            />
            Track time
          </label>
        )}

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
