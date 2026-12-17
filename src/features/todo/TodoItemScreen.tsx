import { useLiveQuery } from 'dexie-react-hooks';
import { lazy, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { MAX_TODO_TEXT, type TodoItem } from '../../domain/types';
import { BackLink } from '../../ui/BackLink';
import { errorMessage, useLabels } from '../../ui/common';
import { LazyBoundary } from '../../ui/LazyBoundary';
import { Menu } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { useAutosave } from '../../ui/useAutosave';

// The editor library is large, so it loads only when an item is opened.
const DescriptionEditor = lazy(() => import('./DescriptionEditor'));

/**
 * FR-12.6: one item, with its description. Opened from a todo list (/todo/:listId/:itemId) or a
 * goal's checklist (/goals/:listId/:itemId).
 */
export function TodoItemScreen() {
  const { listId = '', itemId = '' } = useParams();
  const labels = useLabels();
  const data = useLiveQuery(async () => {
    const [item, list, goal] = await Promise.all([
      repos.todos.getItem(itemId),
      repos.todos.getList(listId),
      repos.goals.get(listId),
    ]);
    return { item: item?.listId === listId ? item : undefined, list, goal };
  }, [listId, itemId]);

  if (!data || !labels) return null;
  const { item, list, goal } = data;
  const parent = goal
    ? { path: `/goals/${goal.id}`, name: labels.byId.get(goal.labelId)?.name ?? 'Goal' }
    : list
      ? { path: `/todo/${list.id}`, name: list.name }
      : { path: '/todo', name: 'Lists' };

  if (!item) {
    return (
      <section>
        <h1>Item not found</h1>
        <p className="placeholder">
          It may have been deleted on another device. <Link to={parent.path}>Back to {parent.name}</Link>
        </p>
      </section>
    );
  }
  // Keyed by item, so one item's unsaved text can never end up in another.
  return <ItemPage key={item.id} item={item} parent={parent} />;
}

function ItemPage({ item, parent }: { item: TodoItem; parent: { path: string; name: string } }) {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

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

  return (
    <section className="todo-item-page">
      <header className="screen-header">
        <BackLink to={parent.path}>{parent.name}</BackLink>
        <Menu label="Item actions" items={[{ label: 'Delete item', danger: true, onSelect: () => setConfirmDelete(true) }]} />
      </header>

      <div className={`todo-heading${item.done ? ' done' : ''}`}>
        <input
          type="checkbox"
          checked={item.done}
          aria-label="Done"
          onChange={(e) => void act(() => repos.todos.setDone(item.id, e.target.checked))}
        />
        <TitleField item={item} onError={setError} />
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <LazyBoundary what="the editor" className="rich-text">
        <DescriptionEditor item={item} onError={setError} />
      </LazyBoundary>

      {confirmDelete && (
        <Modal title="Delete item?" onClose={() => setConfirmDelete(false)}>
          <p>
            Deletes “{item.text}”{item.description && ' and its description'}.
          </p>
          <div className="actions">
            <span className="spacer" />
            <button onClick={() => setConfirmDelete(false)}>Cancel</button>
            <button
              className="danger"
              onClick={async () => {
                if (await act(() => repos.todos.deleteItems([item.id]))) navigate(parent.path, { replace: true });
                else setConfirmDelete(false);
              }}
            >
              Delete item
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}

/** The item's text, saved as it is typed. Leaving it empty puts the old text back. */
function TitleField({ item, onError }: { item: TodoItem; onError: (message: string | null) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState(item.text);
  const [focused, setFocused] = useState(false);
  // An edit from another device shows up here, unless the user is typing.
  const [seen, setSeen] = useState(item.text);
  if (item.text !== seen) {
    setSeen(item.text);
    if (!focused) setDraft(item.text);
  }

  const save = useCallback(
    async (text: string) => {
      if (!text.trim()) return;
      try {
        await repos.todos.editItem(item.id, text);
        onError(null);
      } catch (err) {
        onError(errorMessage(err));
      }
    },
    [item.id, onError],
  );
  const autosave = useAutosave(save);

  // Grows with its text, for browsers without `field-sizing: content`.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || CSS.supports('field-sizing', 'content')) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);

  return (
    <textarea
      ref={ref}
      className="todo-heading-text"
      aria-label="Item"
      rows={1}
      maxLength={MAX_TODO_TEXT}
      enterKeyHint="done"
      value={draft}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        const text = e.target.value.replace(/\n+/g, ' ');
        setDraft(text);
        autosave.change(text);
      }}
      onKeyDown={(e) => {
        // Not while an input method is still composing a word.
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        setFocused(false);
        autosave.flush();
        if (!draft.trim()) setDraft(item.text);
      }}
    />
  );
}
