import { useLiveQuery } from 'dexie-react-hooks';
import { lazy, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { groupItems, isChecklistDone, itemHoursMin } from '../../domain/checklist';
import { formatDuration, parseHours } from '../../domain/time';
import { MAX_TODO_TEXT, type TodoItem } from '../../domain/types';
import { errorMessage } from '../../ui/common';
import { FinishMark } from '../../ui/FinishMark';
import { NoteIcon, PlusIcon } from '../../ui/icons';
import { LazyBoundary } from '../../ui/LazyBoundary';
import { Modal } from '../../ui/Modal';

// The editor library is large, so it loads after the list.
const DraftDescription = lazy(() => import('./DescriptionEditor').then((m) => ({ default: m.DraftDescription })));

interface Props {
  /** A todo list's id, or a goal's id for its checklist (FR-8.4). */
  listId: string;
  /** The list's or goal's own path. An item opens at `${path}/${item.id}`. */
  path: string;
  /** Each item needs hours, and can have sub-items, as in a goal's checklist (FR-8.2, FR-8.4). */
  timed?: boolean;
  /** The color of a goal's label, for the mark on completing its checklist. */
  color?: string;
}

/**
 * FR-12.2, FR-12.3, FR-12.6, FR-12.7: a list's items, to add (with a description), tick, open and
 * delete. In a goal's checklist, each item's sub-items sit under it (FR-8.4). The list is complete
 * once every item is ticked.
 */
export function TodoItems({ listId, path, timed = false, color }: Props) {
  const items = useLiveQuery(() => repos.todos.listItems(listId), [listId]);
  const [text, setText] = useState('');
  const [hours, setHours] = useState('');
  /** The new item's description, as the editor's HTML. */
  const [description, setDescription] = useState('');
  /** Changed to empty the description box after an item is added. */
  const [draft, setDraft] = useState(0);
  const [error, setError] = useState<string | null>(null);
  /** Items waiting for a yes before they are deleted, because a description or sub-items would go with them. */
  const [confirming, setConfirming] = useState<TodoItem[] | null>(null);
  /** The item whose sub-item form is open. */
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const addInput = useRef<HTMLInputElement>(null);

  if (!items) return null;

  const durationMin = parseHours(hours) ?? undefined;
  const { top, subsOf } = groupItems(items);

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    if (await act(() => repos.todos.addItem(listId, text, description, durationMin))) {
      setText('');
      setHours('');
      setDescription('');
      setDraft((n) => n + 1);
    }
    // Keep the keyboard up for the next item.
    addInput.current?.focus();
  }

  async function tick(item: TodoItem, done: boolean) {
    // The ring plays only when this tick is what completes the list (FR-8.7).
    const after = items!.map((i) => (i.id === item.id || i.parentId === item.id ? { ...i, done } : i));
    const finishes = done && !isChecklistDone(items!) && isChecklistDone(after);
    if ((await act(() => repos.todos.setDone(item.id, done))) && finishes) setFinishing(true);
  }

  const remove = (doomed: TodoItem[]) => act(() => repos.todos.deleteItems(doomed.map((i) => i.id)));

  function askOrRemove(doomed: TodoItem[]) {
    const lost = doomed.flatMap((i) => [i, ...(subsOf.get(i.id) ?? [])]);
    if (lost.length > doomed.length || lost.some((i) => i.description)) setConfirming(doomed);
    else void remove(doomed);
  }

  const open = top.filter((i) => !i.done);
  const done = top.filter((i) => i.done);
  const rows = (item: TodoItem) => {
    const subs = subsOf.get(item.id) ?? [];
    return [
      <ItemRow
        key={item.id}
        item={item}
        path={path}
        hoursMin={timed ? (itemHoursMin(item, subs) ?? null) : undefined}
        onTick={(d) => void tick(item, d)}
        onDelete={() => askOrRemove([item])}
        onAddSub={
          timed && item.parentId === undefined
            ? () => setAddingTo((id) => (id === item.id ? null : item.id))
            : undefined
        }
      />,
      ...subs.map((sub) => (
        <ItemRow
          key={sub.id}
          item={sub}
          path={path}
          sub
          hoursMin={sub.durationMin ?? null}
          onTick={(d) => void tick(sub, d)}
          onDelete={() => askOrRemove([sub])}
        />
      )),
      addingTo === item.id && (
        <li key={`${item.id}-add`} className="todo-sub">
          <SubItemForm parent={item} autoFocus onError={setError} onClose={() => setAddingTo(null)} />
        </li>
      ),
    ];
  };

  const deletingSubs = confirming?.some((i) => subsOf.has(i.id));
  return (
    <>
      <form className="todo-add" onSubmit={add}>
        <input
          ref={addInput}
          aria-label="New item"
          maxLength={MAX_TODO_TEXT}
          placeholder="Add an item"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {timed && (
          <input
            className="hours-input"
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            aria-label="Hours"
            placeholder="Hours"
            value={hours}
            onChange={(e) => setHours(e.target.value)}
          />
        )}
        <button type="submit" className="primary" disabled={!text.trim() || (timed && durationMin === undefined)}>
          Add
        </button>
      </form>
      <div className="todo-draft">
        <LazyBoundary what="the editor" className="rich-text">
          <DraftDescription key={draft} onChange={setDescription} />
        </LazyBoundary>
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <ul className="todo-items">{open.flatMap(rows)}</ul>

      {done.length > 0 && (
        <>
          <div className="screen-header">
            <h2>Done ({done.length})</h2>
            {/* Not for a goal: its done items are part of its hours (FR-8.2). */}
            {!timed && <button onClick={() => askOrRemove(done)}>Clear done</button>}
          </div>
          <ul className="todo-items">{done.flatMap(rows)}</ul>
        </>
      )}

      {finishing && <FinishMark color={color} onEnd={() => setFinishing(false)} />}

      {confirming && (
        <Modal title={confirming.length === 1 ? 'Delete item?' : 'Delete items?'} onClose={() => setConfirming(null)}>
          <p>
            {confirming.length === 1
              ? `Deletes “${confirming[0].text}”${deletingSubs ? ' and its sub-items' : ' and its description'}.`
              : `Deletes ${confirming.length} done items and their descriptions.`}
          </p>
          <div className="actions">
            <span className="spacer" />
            <button onClick={() => setConfirming(null)}>Cancel</button>
            <button
              className="danger"
              onClick={() => {
                setConfirming(null);
                void remove(confirming);
              }}
            >
              Delete
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

interface ItemRowProps {
  item: TodoItem;
  /** The list's or goal's path. The item opens at `${path}/${item.id}`. */
  path: string;
  /** A sub-item, indented under its item (FR-8.4). */
  sub?: boolean;
  /** Its hours in a goal's checklist, null while unset; undefined on a todo list. */
  hoursMin?: number | null;
  onTick: (done: boolean) => void;
  onDelete: () => void;
  /** Opens or closes the form for a new sub-item under it. */
  onAddSub?: () => void;
}

/** One item or sub-item, to tick, open and delete. */
export function ItemRow({ item, path, sub = false, hoursMin, onTick, onDelete, onAddSub }: ItemRowProps) {
  const classes = [sub && 'todo-sub', item.done && 'done'].filter(Boolean).join(' ');
  return (
    <li className={classes || undefined}>
      <input
        type="checkbox"
        checked={item.done}
        aria-label={item.done ? `Mark “${item.text}” not done` : `Mark “${item.text}” done`}
        onChange={(e) => onTick(e.target.checked)}
      />
      <Link className="todo-text" to={`${path}/${item.id}`}>
        <span>{item.text}</span>
        {item.description && (
          <span className="todo-has-note">
            <NoteIcon />
            <span className="sr-only">Has a description</span>
          </span>
        )}
        {hoursMin !== undefined && (
          <span className={`todo-hours${hoursMin === null ? ' missing' : ''}`}>
            {hoursMin === null ? 'Set hours' : formatDuration(hoursMin)}
          </span>
        )}
      </Link>
      {onAddSub && (
        <button type="button" className="icon-button" aria-label={`Add a sub-item to “${item.text}”`} onClick={onAddSub}>
          <PlusIcon />
        </button>
      )}
      <button type="button" className="icon-button" aria-label={`Delete “${item.text}”`} onClick={onDelete}>
        ×
      </button>
    </li>
  );
}

interface SubItemFormProps {
  parent: TodoItem;
  autoFocus?: boolean;
  onError: (message: string | null) => void;
  /** Escape closes it, where it was opened from a button. */
  onClose?: () => void;
}

/** FR-8.4: adds a sub-item, with its hours, under an item of a goal's checklist. */
export function SubItemForm({ parent, autoFocus, onError, onClose }: SubItemFormProps) {
  const [text, setText] = useState('');
  const [hours, setHours] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const durationMin = parseHours(hours) ?? undefined;

  async function add(e: FormEvent) {
    e.preventDefault();
    onError(null);
    try {
      await repos.todos.addItem(parent.listId, text, null, durationMin, parent.id);
      setText('');
      setHours('');
    } catch (err) {
      onError(errorMessage(err));
    }
    input.current?.focus();
  }

  return (
    <form
      className="todo-add"
      onSubmit={add}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && onClose) onClose();
      }}
    >
      <input
        ref={input}
        aria-label="New sub-item"
        maxLength={MAX_TODO_TEXT}
        placeholder="Add a sub-item"
        autoFocus={autoFocus}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <input
        className="hours-input"
        type="number"
        inputMode="decimal"
        min={0}
        step="any"
        aria-label="Hours"
        placeholder="Hours"
        value={hours}
        onChange={(e) => setHours(e.target.value)}
      />
      <button type="submit" className="primary" disabled={!text.trim() || durationMin === undefined}>
        Add
      </button>
    </form>
  );
}
