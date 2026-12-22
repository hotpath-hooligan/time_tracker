import { useLiveQuery } from 'dexie-react-hooks';
import { lazy, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { repos } from '../../db/repositories';
import { groupItems, itemHoursMin } from '../../domain/checklist';
import { goalName } from '../../domain/goals';
import { formatDuration, hoursValue, parseHours } from '../../domain/time';
import { MAX_TODO_TEXT, type TodoItem } from '../../domain/types';
import { BackLink } from '../../ui/BackLink';
import { errorMessage, useLabels } from '../../ui/common';
import { LazyBoundary } from '../../ui/LazyBoundary';
import { Menu } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { useAutosave } from '../../ui/useAutosave';
import { ItemRow, SubItemForm } from './TodoItems';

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
    const [items, list, goal] = await Promise.all([
      repos.todos.listItems(listId),
      repos.todos.getList(listId),
      repos.goals.get(listId),
    ]);
    return { items, list, goal };
  }, [listId, itemId]);

  if (!data || !labels) return null;
  const { items, list, goal } = data;
  const item = items.find((i) => i.id === itemId);
  const { subsOf } = groupItems(items);
  // A sub-item goes back to its item (FR-8.4).
  const above = item?.parentId !== undefined ? items.find((i) => i.id === item.parentId) : undefined;
  const listPath = goal ? `/goals/${goal.id}` : list ? `/todo/${list.id}` : '/todo';
  const parent = above
    ? { path: `${listPath}/${above.id}`, name: above.text }
    : goal
      ? { path: listPath, name: goalName(goal, labels.byId.get(goal.labelId)) }
      : list
        ? { path: listPath, name: list.name }
        : { path: listPath, name: 'Lists' };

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
  return (
    <ItemPage
      key={item.id}
      item={item}
      subs={subsOf.get(item.id) ?? []}
      parent={parent}
      listPath={listPath}
      timed={goal !== undefined}
    />
  );
}

interface ItemPageProps {
  item: TodoItem;
  /** Its sub-items, oldest first (FR-8.4). */
  subs: TodoItem[];
  parent: { path: string; name: string };
  /** The list's or goal's path, under which every item of it opens. */
  listPath: string;
  /** An item of a goal's checklist, which has hours (FR-8.2) and can have sub-items (FR-8.4). */
  timed: boolean;
}

function ItemPage({ item, subs, parent, listPath, timed }: ItemPageProps) {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** A sub-item waiting for a yes before it is deleted with its description. */
  const [confirmSub, setConfirmSub] = useState<TodoItem | null>(null);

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
      {timed &&
        (subs.length > 0 ? (
          <p className="todo-item-hours">Hours {formatDuration(itemHoursMin(item, subs) ?? 0)}</p>
        ) : (
          <HoursField item={item} onError={setError} />
        ))}

      {timed && item.parentId === undefined && (
        <div className="todo-item-subs">
          {subs.length > 0 && (
            <ul className="todo-items">
              {subs.map((sub) => (
                <ItemRow
                  key={sub.id}
                  item={sub}
                  path={listPath}
                  hoursMin={sub.durationMin ?? null}
                  onTick={(done) => void act(() => repos.todos.setDone(sub.id, done))}
                  onDelete={() =>
                    sub.description ? setConfirmSub(sub) : void act(() => repos.todos.deleteItems([sub.id]))
                  }
                />
              ))}
            </ul>
          )}
          <SubItemForm parent={item} onError={setError} />
        </div>
      )}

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
            Deletes “{item.text}”{subs.length > 0 ? ' and its sub-items' : item.description && ' and its description'}.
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

      {confirmSub && (
        <Modal title="Delete item?" onClose={() => setConfirmSub(null)}>
          <p>Deletes “{confirmSub.text}” and its description.</p>
          <div className="actions">
            <span className="spacer" />
            <button onClick={() => setConfirmSub(null)}>Cancel</button>
            <button
              className="danger"
              onClick={() => {
                setConfirmSub(null);
                void act(() => repos.todos.deleteItems([confirmSub.id]));
              }}
            >
              Delete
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

/** FR-8.2: how long the item should take, saved as it is typed. Leaving it empty puts the old hours back. */
function HoursField({ item, onError }: { item: TodoItem; onError: (message: string | null) => void }) {
  const stored = item.durationMin === undefined ? '' : hoursValue(item.durationMin);
  const [draft, setDraft] = useState(stored);
  const [focused, setFocused] = useState(false);
  // An edit from another device shows up here, unless the user is typing.
  const [seen, setSeen] = useState(stored);
  if (stored !== seen) {
    setSeen(stored);
    if (!focused) setDraft(stored);
  }

  const save = useCallback(
    async (durationMin: number | null) => {
      if (durationMin === null) return;
      try {
        await repos.todos.setDuration(item.id, durationMin);
        onError(null);
      } catch (err) {
        onError(errorMessage(err));
      }
    },
    [item.id, onError],
  );
  const autosave = useAutosave(save);

  return (
    <label className="todo-item-hours">
      Hours
      <input
        className="hours-input"
        type="number"
        inputMode="decimal"
        min={0}
        step="any"
        enterKeyHint="done"
        value={draft}
        onFocus={() => setFocused(true)}
        onChange={(e) => {
          setDraft(e.target.value);
          autosave.change(parseHours(e.target.value));
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        onBlur={() => {
          setFocused(false);
          autosave.flush();
          if (parseHours(draft) === null) setDraft(stored);
        }}
      />
    </label>
  );
}
