import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { MAX_TODO_TEXT, type TodoItem } from '../../domain/types';
import { errorMessage } from '../../ui/common';
import { Modal } from '../../ui/Modal';
import { ListNameForm } from './ListNameForm';

/** FR-12: one list's items, to add, tick, edit and delete. */
export function TodoListScreen() {
  const { listId = '' } = useParams();
  const navigate = useNavigate();
  // null once loaded if the list doesn't exist (deleted here or on another device).
  const list = useLiveQuery(async () => (await repos.todos.getList(listId)) ?? null, [listId]);
  const items = useLiveQuery(() => repos.todos.listItems(listId), [listId]);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const addInput = useRef<HTMLInputElement>(null);

  if (list === undefined || !items) return null;

  if (list === null) {
    return (
      <section>
        <h1>List not found</h1>
        <p className="placeholder">
          It may have been deleted on another device. <Link to="/todo">Back to your lists</Link>
        </p>
      </section>
    );
  }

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
    if (await act(() => repos.todos.addItem(listId, text))) setText('');
    // Keep the keyboard up for the next item.
    addInput.current?.focus();
  }

  const open = items.filter((i) => !i.done);
  const done = items.filter((i) => i.done);

  return (
    <section>
      <Link to="/todo" className="back-link">
        ‹ Lists
      </Link>
      <header className="screen-header">
        <h1 className="todo-title">{list.name}</h1>
        <div className="header-actions">
          <button onClick={() => setRenaming(true)}>Rename</button>
          <button className="danger" onClick={() => setConfirmDelete(true)}>
            Delete
          </button>
        </div>
      </header>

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

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {items.length === 0 && <p className="placeholder">Nothing here yet.</p>}

      <ul className="todo-items">
        {open.map((item) => (
          <ItemRow key={item.id} item={item} act={act} />
        ))}
      </ul>

      {done.length > 0 && (
        <>
          <div className="screen-header">
            <h2>Done ({done.length})</h2>
            <button onClick={() => act(() => repos.todos.clearDone(listId))}>Clear done</button>
          </div>
          <ul className="todo-items">
            {done.map((item) => (
              <ItemRow key={item.id} item={item} act={act} />
            ))}
          </ul>
        </>
      )}

      {renaming && (
        <ListNameForm initial={list} onSave={(name) => repos.todos.renameList(listId, name)} onClose={() => setRenaming(false)} />
      )}

      {confirmDelete && (
        <Modal title="Delete list?" onClose={() => setConfirmDelete(false)}>
          <p>
            This deletes “{list.name}”
            {items.length > 0 && ` and its ${items.length} ${items.length === 1 ? 'item' : 'items'}`}.
          </p>
          <div className="actions">
            <span className="spacer" />
            <button onClick={() => setConfirmDelete(false)}>Cancel</button>
            <button
              className="danger"
              onClick={async () => {
                if (await act(() => repos.todos.deleteList(listId))) navigate('/todo', { replace: true });
                else setConfirmDelete(false);
              }}
            >
              Delete list
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}

function ItemRow({ item, act }: { item: TodoItem; act: (fn: () => Promise<unknown>) => Promise<boolean> }) {
  const [draft, setDraft] = useState<string | null>(null);
  // Esc closes the editor; the blur that may follow must not save.
  const cancelled = useRef(false);

  async function save() {
    if (draft === null || cancelled.current) return;
    const next = draft.trim();
    setDraft(null);
    if (next === item.text) return;
    // Clearing the text deletes the item, as in most list apps.
    await act(() => (next ? repos.todos.editItem(item.id, next) : repos.todos.deleteItem(item.id)));
  }

  return (
    <li className={item.done ? 'done' : undefined}>
      <input
        type="checkbox"
        checked={item.done}
        aria-label={item.done ? `Mark “${item.text}” not done` : `Mark “${item.text}” done`}
        onChange={(e) => void act(() => repos.todos.setDone(item.id, e.target.checked))}
      />
      {draft === null ? (
        <button
          type="button"
          className="todo-text"
          onClick={() => {
            cancelled.current = false;
            setDraft(item.text);
          }}
        >
          {item.text}
        </button>
      ) : (
        <input
          className="todo-edit"
          aria-label="Edit item"
          autoFocus
          maxLength={MAX_TODO_TEXT}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => void save()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              // Keep Esc from also closing anything around the list.
              e.preventDefault();
              cancelled.current = true;
              setDraft(null);
            }
          }}
        />
      )}
      <button type="button" className="icon-button" aria-label={`Delete “${item.text}”`} onClick={() => act(() => repos.todos.deleteItem(item.id))}>
        ×
      </button>
    </li>
  );
}
