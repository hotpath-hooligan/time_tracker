import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { ListNameForm } from './ListNameForm';

/** FR-12: every todo list, with how much of each is done. */
export function TodoListsScreen() {
  const navigate = useNavigate();
  const lists = useLiveQuery(() => repos.todos.listLists(), []);
  const counts = useLiveQuery(() => repos.todos.counts(), []);
  const [creating, setCreating] = useState(false);

  if (!lists || !counts) return null;

  return (
    <section>
      <header className="screen-header">
        <h1>Checklist</h1>
        <button className="primary" onClick={() => setCreating(true)}>
          New list
        </button>
      </header>

      {lists.length === 0 && <p className="placeholder">No lists yet. Make one for groceries, a trip, or anything to tick off.</p>}

      <ul className="todo-lists">
        {lists.map((list) => {
          const c = counts[list.id];
          return (
            <li key={list.id}>
              <Link to={`/todo/${list.id}`}>
                <span className="todo-list-name">{list.name}</span>
                <span className="muted small">
                  {!c ? 'Empty' : c.done === c.total ? `All ${c.total} done` : `${c.total - c.done} to do · ${c.done} done`}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>

      {creating && (
        <ListNameForm
          onSave={async (name) => navigate(`/todo/${(await repos.todos.createList(name)).id}`)}
          onClose={() => setCreating(false)}
        />
      )}
    </section>
  );
}
