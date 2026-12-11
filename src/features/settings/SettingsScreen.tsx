import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { AuthError, deleteAccount, signOut, unsyncedChanges, useAuth } from '../../auth/auth';
import type { StoredSession } from '../../auth/session';
import { repos } from '../../db/repositories';
import { getTimerAlerts, isNative } from '../../platform';
import { isSoundOn, setSoundOn } from '../../platform/alerts/soundPreference';
import { DEFAULT_TIMER_SETTINGS, isTracked, type Label, type TimerSettings } from '../../domain/types';
import { syncNow } from '../../sync/service';
import { errorMessage, useLabels } from '../../ui/common';
import { Modal } from '../../ui/Modal';
import { useSyncInfo } from '../../ui/useSyncInfo';

const FIELDS: { key: keyof TimerSettings; label: string; min: number; max: number; unit: string }[] = [
  { key: 'focusMin', label: 'Focus', min: 1, max: 120, unit: 'min' },
  { key: 'shortBreakMin', label: 'Short break', min: 1, max: 60, unit: 'min' },
  { key: 'longBreakMin', label: 'Long break', min: 1, max: 60, unit: 'min' },
  { key: 'sessionsBeforeLongBreak', label: 'Focus sessions before a long break', min: 1, max: 10, unit: '' },
];

export function SettingsScreen() {
  const saved = useLiveQuery(() => repos.settings.getTimer(), []);
  const auth = useAuth();
  return (
    <section>
      <h1>Settings</h1>
      <h2>Timer</h2>
      {/* Rendered once settings have loaded, so the form starts from stored values. */}
      {saved && <TimerSettingsForm saved={saved} />}
      <h2>Sound</h2>
      <SoundSection />
      <h2>Labels</h2>
      <LabelsSection />
      {auth.status === 'signedIn' && (
        <>
          <h2>Sync</h2>
          <SyncSection expired={auth.session.expired} />
          <h2>Account</h2>
          <AccountSection session={auth.session} />
        </>
      )}
    </section>
  );
}

/** FR-6.5: alert sound on or off for this device, and a way to hear it. */
function SoundSection() {
  const [on, setOn] = useState(isSoundOn);
  const [error, setError] = useState<string | null>(null);

  async function test() {
    setError(null);
    try {
      await getTimerAlerts().testSound();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="form">
      <label className="checkbox">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setSoundOn(e.target.checked);
            setOn(e.target.checked);
          }}
        />
        Play a sound when focus or a break ends
        <span className="small">
          {isNative
            ? on
              ? 'Uses your phone’s notification sound. Applies from the next timer you start.'
              : 'Alerts still appear as silent notifications. Applies from the next timer you start.'
            : 'On this device only. In the browser, the sound plays only while the app is open.'}
        </span>
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="button" onClick={() => void test()}>
          Test sound
        </button>
      </div>
    </div>
  );
}

/** FR-2.6: choose which labels count as tracked time. */
function LabelsSection() {
  const labels = useLabels();
  const [error, setError] = useState<string | null>(null);
  if (!labels) return null;
  if (labels.list.length === 0) return <p className="placeholder">Labels you create on tasks appear here.</p>;

  async function toggle(label: Label, track: boolean) {
    setError(null);
    try {
      await repos.labels.setTracked(label.id, track);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <>
      <p className="muted small">
        Untracked labels (lunch, commute) have no timer and are left out of progress, goals and statistics.
      </p>
      <ul className="label-list">
        {labels.list.map((l) => (
          <li key={l.id}>
            <span>
              <span className="swatch" style={{ background: l.color }} aria-hidden />
              {l.name}
            </span>
            <label>
              <input type="checkbox" checked={isTracked(l)} onChange={(e) => void toggle(l, e.target.checked)} />
              Track time
            </label>
          </li>
        ))}
      </ul>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/** FR-11.7: last synced time, pending changes, the last error, and Sync now. */
function SyncSection({ expired }: { expired: boolean }) {
  const { status, state, pending } = useSyncInfo();
  if (!state || pending === undefined) return null;

  let line: string;
  if (expired) line = 'Paused until you sign in again.';
  else if (status === 'syncing') line = 'Syncing…';
  else if (status === 'offline') line = 'Offline. Changes will sync when you reconnect.';
  else line = state.lastSyncedAt ? `Last synced ${formatWhen(state.lastSyncedAt)}.` : 'Not synced yet.';

  return (
    <div className="form">
      <p role="status">{line}</p>
      <p className="muted">
        {pending === 0 ? 'All changes uploaded.' : `${pending} ${pending === 1 ? 'change' : 'changes'} waiting to upload.`}
      </p>
      {state.lastError && status !== 'syncing' && status !== 'offline' && !expired && (
        <p className="error">Last sync failed: {state.lastError}</p>
      )}
      <div className="actions">
        <button onClick={() => void syncNow()} disabled={expired || status === 'syncing'}>
          Sync now
        </button>
      </div>
    </div>
  );
}

function formatWhen(t: number): string {
  const d = new Date(t);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return sameDay ? `at ${time}` : `on ${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} at ${time}`;
}

type Confirm = { kind: 'signOut'; unsynced: number } | { kind: 'delete' };

/** FR-10.5 to FR-10.7. */
function AccountSection({ session }: { session: StoredSession }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  async function act(label: string, action: () => Promise<void>) {
    setBusy(label);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof AuthError ? err.message : errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  // FR-10.6: sign out at once if everything has uploaded; otherwise say how much would be lost.
  const startSignOut = () =>
    act('Checking for changes that haven’t synced…', async () => {
      const unsynced = await unsyncedChanges();
      if (unsynced > 0) setConfirm({ kind: 'signOut', unsynced });
      else await signOut();
    });

  return (
    <div className="form">
      <p>
        Signed in as <strong>{session.user.email}</strong>
        {session.user.name && <span className="muted"> ({session.user.name})</span>}
      </p>
      <p className="muted small">Signing out removes your data from this device. It stays in your account.</p>
      {busy && (
        <p className="muted" role="status">
          {busy}
        </p>
      )}
      {error && !confirm && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button onClick={() => void startSignOut()} disabled={!!busy}>
          Sign out
        </button>
        <span className="spacer" />
        <button className="danger" onClick={() => setConfirm({ kind: 'delete' })} disabled={!!busy}>
          Delete account
        </button>
      </div>

      {confirm?.kind === 'signOut' && (
        <Modal title="Sign out?" onClose={() => setConfirm(null)}>
          <p className="warning">
            {confirm.unsynced} {confirm.unsynced === 1 ? 'change hasn’t' : 'changes haven’t'} synced and will be lost if
            you sign out now. Connect to the internet and sync first to keep {confirm.unsynced === 1 ? 'it' : 'them'}.
          </p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="actions">
            <button onClick={() => setConfirm(null)}>Cancel</button>
            <span className="spacer" />
            <button className="danger" onClick={() => void act('Signing out…', signOut)}>
              Sign out and lose changes
            </button>
          </div>
        </Modal>
      )}

      {confirm?.kind === 'delete' && (
        <Modal title="Delete account?" onClose={() => setConfirm(null)}>
          <p>
            This permanently deletes your routine, tasks, focus sessions, goals and settings from the server and from this
            device. Other devices stop syncing and keep their copy until you sign out on them.
          </p>
          {busy && (
            <p className="muted" role="status">
              {busy}
            </p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="actions">
            <button onClick={() => setConfirm(null)} disabled={!!busy}>
              Cancel
            </button>
            <span className="spacer" />
            <button className="danger" disabled={!!busy} onClick={() => void act('Deleting account…', deleteAccount)}>
              Delete account
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function TimerSettingsForm({ saved }: { saved: TimerSettings }) {
  const [values, setValues] = useState(() =>
    Object.fromEntries(FIELDS.map((f) => [f.key, String(saved[f.key])])) as Record<keyof TimerSettings, string>,
  );
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      const next = Object.fromEntries(FIELDS.map((f) => [f.key, Number(values[f.key])])) as unknown as TimerSettings;
      await repos.settings.setTimer(next);
      setMessage({ text: 'Saved. Applies from the next focus session.', error: false });
    } catch (err) {
      setMessage({ text: errorMessage(err), error: true });
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      {FIELDS.map((f) => (
        <label key={f.key}>
          {f.label}
          {f.unit && ` (${f.unit})`}
          <input
            type="number"
            inputMode="numeric"
            required
            min={f.min}
            max={f.max}
            step={1}
            value={values[f.key]}
            onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
          />
        </label>
      ))}
      {message && (
        <p className={message.error ? 'error' : 'muted'} role="status">
          {message.text}
        </p>
      )}
      <div className="actions">
        <button
          type="button"
          onClick={() =>
            setValues(
              Object.fromEntries(FIELDS.map((f) => [f.key, String(DEFAULT_TIMER_SETTINGS[f.key])])) as Record<
                keyof TimerSettings,
                string
              >,
            )
          }
        >
          Reset to defaults
        </button>
        <span className="spacer" />
        <button type="submit" className="primary">
          Save
        </button>
      </div>
    </form>
  );
}
