import { useState, type FormEvent } from 'react';
import { repos } from '../db/repositories';
import { MAX_NOTE_LENGTH, type FocusSession } from '../domain/types';
import { errorMessage } from './common';

interface Props {
  session: FocusSession;
  /** Link text when the session has no note yet. */
  addText?: string;
}

/** FR-7.4: shows a session's note, with a link to add or edit it in place. */
export function SessionNote({ session, addText = 'Add note' }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (draft === null) return;
    setBusy(true);
    setError(null);
    try {
      await repos.focus.setNote(session.id, draft);
      setDraft(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (draft === null) {
    return (
      <span className="session-note">
        {session.note && <span>{session.note} </span>}
        <button type="button" className="link small" onClick={() => setDraft(session.note ?? '')}>
          {session.note ? 'Edit' : addText}
        </button>
      </span>
    );
  }

  return (
    <form className="session-note-form" onSubmit={save}>
      <input
        aria-label="Note"
        autoFocus
        maxLength={MAX_NOTE_LENGTH}
        placeholder="e.g. finished chapter 3"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          // Esc cancels the edit, not the dialog around it.
          if (e.key !== 'Escape') return;
          e.preventDefault();
          setDraft(null);
        }}
      />
      <button type="submit" className="primary" disabled={busy}>
        Save
      </button>
      <button type="button" onClick={() => setDraft(null)}>
        Cancel
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
