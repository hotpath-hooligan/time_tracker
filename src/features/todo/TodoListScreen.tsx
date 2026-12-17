import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { errorMessage } from '../../ui/common';
import { Modal } from '../../ui/Modal';
import { ListNameForm } from './ListNameForm';
import { TodoItems } from './TodoItems';

/** FR-12: one list, to rename or delete, and its items. */
export function TodoListScreen() {
  const { listId = '' } = useParams();
  const navigate = useNavigate();
  // null once loaded if the list doesn't exist (deleted here or on another device).
  const list = useLiveQuery(async () => (await repos.todos.getList(listId)) ?? null, [listId]);
  const itemCount = useLiveQuery(async () => (await repos.todos.listItems(listId)).length, [listId]);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (list === undefined || itemCount === undefined) return null;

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

  async function remove() {
    try {
      await repos.todos.deleteList(listId);
      navigate('/todo', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setConfirmDelete(false);
    }
  }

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

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <TodoItems listId={listId} path={`/todo/${listId}`} empty="Nothing here yet." />

      {renaming && (
        <ListNameForm initial={list} onSave={(name) => repos.todos.renameList(listId, name)} onClose={() => setRenaming(false)} />
      )}

      {confirmDelete && (
        <Modal title="Delete list?" onClose={() => setConfirmDelete(false)}>
          <p>
            This deletes “{list.name}”
            {itemCount > 0 && ` and its ${itemCount} ${itemCount === 1 ? 'item' : 'items'}`}.
          </p>
          <div className="actions">
            <span className="spacer" />
            <button onClick={() => setConfirmDelete(false)}>Cancel</button>
            <button className="danger" onClick={() => void remove()}>
              Delete list
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
