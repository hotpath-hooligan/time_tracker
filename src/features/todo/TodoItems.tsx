import { useLiveQuery } from 'dexie-react-hooks';
import { lazy, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { MAX_TODO_TEXT, type TodoItem } from '../../domain/types';
import { errorMessage } from '../../ui/common';
import { NoteIcon } from '../../ui/icons';
import { LazyBoundary } from '../../ui/LazyBoundary';
import { Modal } from '../../ui/Modal';

// The editor library is large, so it loads after the list.
const DraftDescription = lazy(() => import('./DescriptionEditor').then((m) => ({ default: m.DraftDescription })));

interface Props {
  /** A todo list's id, or a goal's id for its checklist (FR-8.4). */
  listId: string;
  /** The list's or goal's own path. An item opens at `${path}/${item.id}`. */
  path: string;
}

/** FR-12.2, FR-12.3, FR-12.6: a list's items, to add (with a description), tick, open and delete. */
export function TodoItems({ listId, path }: Props) {
  const items = useLiveQuery(() => repos.todos.listItems(listId), [listId]);
  const [text, setText] = useState('');
  /** The new item's description, as the editor's HTML. */
  const [description, setDescription] = useState('');
  /** Changed to empty the description box after an item is added. */
  const [draft, setDraft] = useState(0);
  const [error, setError] = useState<string | null>(null);
  /** Items waiting for a yes before they are deleted, because a description would go with them. */
  const [confirming, setConfirming] = useState<TodoItem[] | null>(null);
  const addInput = useRef<HTMLInputElement>(null);

  if (!items) return null;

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
    if (await act(() => repos.todos.addItem(listId, text, description))) {
      setText('');
      setDescription('');
      setDraft((n) => n + 1);
    }
    // Keep the keyboard up for the next item.
    addInput.current?.focus();
  }

  const remove = (doomed: TodoItem[]) => act(() => repos.todos.deleteItems(doomed.map((i) => i.id)));

  function askOrRemove(doomed: TodoItem[]) {
    if (doomed.some((i) => i.description)) setConfirming(doomed);
    else void remove(doomed);
  }

  const open = items.filter((i) => !i.done);
  const done = items.filter((i) => i.done);
  const row = (item: TodoItem) => (
    <li key={item.id} className={item.done ? 'done' : undefined}>
      <input
        type="checkbox"
        checked={item.done}
        aria-label={item.done ? `Mark “${item.text}” not done` : `Mark “${item.text}” done`}
        onChange={(e) => void act(() => repos.todos.setDone(item.id, e.target.checked))}
      />
      <Link className="todo-text" to={`${path}/${item.id}`}>
        <span>{item.text}</span>
        {item.description && (
          <span className="todo-has-note">
            <NoteIcon />
            <span className="sr-only">Has a description</span>
          </span>
        )}
      </Link>
      <button type="button" className="icon-button" aria-label={`Delete “${item.text}”`} onClick={() => askOrRemove([item])}>
        ×
      </button>
    </li>
  );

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
        <button type="submit" className="primary" disabled={!text.trim()}>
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

      <ul className="todo-items">{open.map(row)}</ul>

      {done.length > 0 && (
        <>
          <div className="screen-header">
            <h2>Done ({done.length})</h2>
            <button onClick={() => askOrRemove(done)}>Clear done</button>
          </div>
          <ul className="todo-items">{done.map(row)}</ul>
        </>
      )}

      {confirming && (
        <Modal title={confirming.length === 1 ? 'Delete item?' : 'Delete items?'} onClose={() => setConfirming(null)}>
          <p>
            {confirming.length === 1
              ? `Deletes “${confirming[0].text}” and its description.`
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
