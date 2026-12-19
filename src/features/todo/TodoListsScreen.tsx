import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { repos } from '../../db/repositories';
import type { TodoList } from '../../domain/types';
import { completedText } from '../../ui/common';
import { ListNameForm } from './ListNameForm';

/** FR-12: every todo list, with how much of each is done. Completed ones come last (FR-12.7). */
export function TodoListsScreen() {
  const navigate = useNavigate();
  const lists = useLiveQuery(() => repos.todos.listLists(), []);
  const counts = useLiveQuery(() => repos.todos.counts(), []);
  const [creating, setCreating] = useState(false);

  if (!lists || !counts) return null;

  const open = lists.filter((l) => l.completedOn === undefined);
  const completed = lists
    .filter((l) => l.completedOn !== undefined)
    .sort((a, b) => b.completedOn!.localeCompare(a.completedOn!) || b.updatedAt - a.updatedAt);

  const status = (list: TodoList) => {
    if (list.completedOn !== undefined) return completedText(list.completedOn);
    const c = counts[list.id];
    if (!c) return 'Empty';
    return c.done === c.total ? `All ${c.total} done` : `${c.total - c.done} to do · ${c.done} done`;
  };
  const row = (list: TodoList) => (
    <li key={list.id}>
      <Link to={`/todo/${list.id}`}>
        <span className="todo-list-name">{list.name}</span>
        <span className="muted small">{status(list)}</span>
      </Link>
    </li>
  );

  return (
    <section>
      <header className="screen-header">
        <h1>Checklist</h1>
        <button className="primary" onClick={() => setCreating(true)}>
          New list
        </button>
      </header>

      {lists.length === 0 && <p className="placeholder">No lists yet. Make one for groceries, a trip, or anything to tick off.</p>}

      {open.length > 0 && <ul className="todo-lists">{open.map(row)}</ul>}

      {completed.length > 0 && (
        <>
          <h2>Completed</h2>
          <ul className="todo-lists">{completed.map(row)}</ul>
        </>
      )}

      {creating && (
        <ListNameForm
          onSave={async (name) => navigate(`/todo/${(await repos.todos.createList(name)).id}`)}
          onClose={() => setCreating(false)}
        />
      )}
    </section>
  );
}
