import { useState, type FormEvent } from 'react';
import { MAX_TODO_LIST_NAME, type TodoList } from '../../domain/types';
import { errorMessage } from '../../ui/common';
import { Modal } from '../../ui/Modal';

interface Props {
  /** The list to rename; omit to name a new one. */
  initial?: TodoList;
  onSave: (name: string) => Promise<unknown>;
  onClose: () => void;
}

/** FR-12.1: names a new list or renames one. */
export function ListNameForm({ initial, onSave, onClose }: Props) {
  const [name, setName] = useState(initial?.name ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSave(name);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Modal title={initial ? 'Rename list' : 'New list'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label>
          Name
          <input
            autoFocus
            required
            maxLength={MAX_TODO_LIST_NAME}
            placeholder="e.g. Groceries"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <span className="spacer" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {initial ? 'Save' : 'Create'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
