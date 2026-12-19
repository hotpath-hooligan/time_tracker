import { useId, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { matchingTasks, type PastTask } from '../domain/taskNames';
import { MAX_TASK_NAME } from '../domain/types';
import type { Labels } from './common';

interface Props {
  value: string;
  /** Shown while it's empty: what it goes by without a name. */
  placeholder?: string;
  past: readonly PastTask[];
  labels: Labels;
  /** The name of a goal that can be used here. undefined for any other, which isn't shown. */
  goalNameOf: (goalId: string | undefined) => string | undefined;
  onChange: (name: string) => void;
  onPick: (task: PastTask) => void;
}

/** FR-4.5: a task's name, with earlier ones under it as it's typed, or the latest ones before that. */
export function NameField({ value, placeholder, past, labels, goalNameOf, onChange, onPick }: Props) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  /** The one the arrow keys are on. -1: none, so Enter saves the form. */
  const [active, setActive] = useState(-1);
  const matches = open ? matchingTasks(past, value) : [];

  function show(next: boolean) {
    setOpen(next);
    setActive(-1);
  }

  function pick(task: PastTask) {
    onPick(task);
    show(false);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return;
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (step !== 0) {
      e.preventDefault();
      if (!open) return show(true);
      // Past either end is back in the text, at -1.
      const count = matches.length + 1;
      setActive(((active + 1 + step + count) % count) - 1);
    } else if (e.key === 'Enter' && matches[active]) {
      e.preventDefault();
      pick(matches[active]);
    } else if (e.key === 'Escape' && matches.length > 0) {
      e.preventDefault(); // closes the list, not the dialog
      show(false);
    }
  }

  return (
    <div className="name-field">
      <label>
        Name
        <input
          role="combobox"
          aria-expanded={matches.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={matches[active] ? `${listId}-${active}` : undefined}
          autoComplete="off"
          maxLength={MAX_TASK_NAME}
          placeholder={placeholder}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            show(true);
          }}
          onFocus={() => value === '' && show(true)}
          onBlur={() => show(false)}
          onKeyDown={onKeyDown}
        />
      </label>
      {matches.length > 0 && (
        // Pressing on it keeps the field focused, which would close the list before the click.
        <ul className="name-options" id={listId} role="listbox" aria-label="Names" onMouseDown={(e) => e.preventDefault()}>
          {matches.map((t, i) => {
            const goal = goalNameOf(t.goalId);
            return (
              <li
                key={t.name}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                style={{ '--c': labels.byId.get(t.labelId)?.color } as CSSProperties}
                onClick={() => pick(t)}
              >
                <span className="label-dot" aria-hidden />
                <span className="name-option">{t.name}</span>
                {goal && <span className="name-goal">{goal}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
