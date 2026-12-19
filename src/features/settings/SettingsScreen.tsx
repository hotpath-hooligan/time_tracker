import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useId, useState } from 'react';
import { AuthError, clearData, deleteAccount, signOut, unsyncedChanges, useAuth } from '../../auth/auth';
import type { StoredSession } from '../../auth/session';
import { repos } from '../../db/repositories';
import { getTimerAlerts, isNative } from '../../platform';
import { ACCENTS, accentPref, soundPref, type Accent } from '../../platform/devicePrefs';
import { DEFAULT_TIMER_SETTINGS, TIMER_SETTING_LIMITS, type TimerSettings } from '../../domain/types';
import { syncNow } from '../../sync/service';
import { applyAccent } from '../../ui/accent';
import { BackLink } from '../../ui/BackLink';
import { errorMessage } from '../../ui/common';
import { Modal } from '../../ui/Modal';
import { useAutosave } from '../../ui/useAutosave';
import { PhoneSettings } from './PhoneSection';
import { useSyncInfo } from '../../ui/useSyncInfo';

const FIELDS: { key: keyof TimerSettings; label: string; unit: string }[] = [
  { key: 'focusMin', label: 'Focus', unit: 'min' },
  { key: 'shortBreakMin', label: 'Short break', unit: 'min' },
  { key: 'longBreakMin', label: 'Long break', unit: 'min' },
  { key: 'sessionsBeforeLongBreak', label: 'Focus sessions before a long break', unit: '' },
];

export function SettingsScreen() {
  const saved = useLiveQuery(() => repos.settings.getTimer(), []);
  const auth = useAuth();
  return (
    <section>
      <BackLink to="/today">Today</BackLink>
      <h1>Settings</h1>
      <h2>Timer</h2>
      {/* Rendered once settings have loaded, so the form starts from stored values. */}
      {saved && <TimerSettingsForm saved={saved} />}
      <h2>Sound</h2>
      <SoundSection />
      <h2 id="accent-heading">Accent color</h2>
      <AccentSection />
      <PhoneSettings />
      {auth.status === 'signedIn' && (
        <>
          <h2>Sync</h2>
          <SyncSection expired={auth.session.expired} />
          <h2>Data</h2>
          <DataSection />
          <h2>Account</h2>
          <AccountSection session={auth.session} />
        </>
      )}
    </section>
  );
}

/** FR-6.5: alert sound on or off for this device, and a way to hear it. */
function SoundSection() {
  const [on, setOn] = useState(soundPref.get);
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
      <label className="switch-row">
        <span>Play a sound when focus or a break ends</span>
        <input
          type="checkbox"
          role="switch"
          className="switch"
          checked={on}
          onChange={(e) => {
            soundPref.set(e.target.checked);
            setOn(e.target.checked);
          }}
        />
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

/** FR-15.1: the app's accent color, on this device. */
function AccentSection() {
  const [accent, setAccent] = useState(accentPref.get);
  const choose = (next: Accent) => {
    accentPref.set(next);
    applyAccent(next);
    setAccent(next);
  };
  return (
    <div className="form">
      <div className="accent-choice" role="radiogroup" aria-labelledby="accent-heading">
        {ACCENTS.map((a) => (
          <input
            key={a}
            type="radio"
            name="accent"
            data-accent={a}
            aria-label={a}
            title={a[0].toUpperCase() + a.slice(1)}
            checked={a === accent}
            onChange={() => choose(a)}
          />
        ))}
      </div>
    </div>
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

/** FR-10.9: clear everything, on every device. */
function DataSection() {
  const [step, setStep] = useState<'idle' | 'confirm' | 'clearing' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function clear() {
    setStep('clearing');
    setError(null);
    try {
      await clearData();
      setStep('done');
    } catch (err) {
      setError(err instanceof AuthError ? err.message : errorMessage(err));
      setStep('confirm');
    }
  }
  const close = () => {
    if (step === 'clearing') return;
    setError(null);
    setStep('idle');
  };

  return (
    <div className="form">
      {step === 'done' && (
        <p className="muted" role="status">
          Cleared
        </p>
      )}
      <div className="actions">
        <button className="danger" onClick={() => setStep('confirm')}>
          Clear data
        </button>
      </div>

      {(step === 'confirm' || step === 'clearing') && (
        <Modal title="Clear all data?" onClose={close}>
          <p>Removes everything from all your devices. This can’t be undone.</p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="actions">
            <button onClick={close} disabled={step === 'clearing'}>
              Cancel
            </button>
            <span className="spacer" />
            <button className="danger" onClick={() => void clear()} disabled={step === 'clearing'}>
              {step === 'clearing' ? 'Clearing…' : 'Clear data'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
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
            This permanently deletes your tasks, focus sessions, goals and settings from the server and from this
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

/** FR-5.2: timer lengths, saved as they change. They apply from the next focus. */
function TimerSettingsForm({ saved }: { saved: TimerSettings }) {
  const [values, setValues] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const save = useCallback(async (next: TimerSettings) => {
    try {
      await repos.settings.setTimer(next);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  const autosave = useAutosave(save, 400);
  const change = (next: TimerSettings) => {
    setValues(next);
    autosave.change(next);
  };
  const isDefault = FIELDS.every((f) => values[f.key] === DEFAULT_TIMER_SETTINGS[f.key]);

  return (
    <div className="form">
      {FIELDS.map((f) => (
        <Stepper
          key={f.key}
          label={f.label}
          unit={f.unit}
          min={TIMER_SETTING_LIMITS[f.key].min}
          max={TIMER_SETTING_LIMITS[f.key].max}
          value={values[f.key]}
          onChange={(v) => change({ ...values, [f.key]: v })}
        />
      ))}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="button" className="ghost" disabled={isDefault} onClick={() => change(DEFAULT_TIMER_SETTINGS)}>
          Reset to defaults
        </button>
      </div>
    </div>
  );
}

/** A whole number with − and + buttons. It can be typed too; a value out of range isn't taken. */
function Stepper({
  label,
  unit,
  min,
  max,
  value,
  onChange,
}: {
  label: string;
  unit: string;
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const [text, setText] = useState(String(value));
  // A change from the buttons or Reset shows in the field.
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setText(String(value));
  }
  const step = (by: number) => onChange(Math.min(max, Math.max(min, value + by)));

  return (
    <div className="stepper-row">
      <label htmlFor={id}>{label}</label>
      <div className="stepper">
        <button type="button" aria-label={`Less ${label.toLowerCase()}`} disabled={value <= min} onClick={() => step(-1)}>
          −
        </button>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={1}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const n = Number(e.target.value);
            if (e.target.value !== '' && Number.isInteger(n) && n >= min && n <= max) onChange(n);
          }}
          onBlur={() => setText(String(value))}
        />
        {unit && <span className="stepper-unit">{unit}</span>}
        <button type="button" aria-label={`More ${label.toLowerCase()}`} disabled={value >= max} onClick={() => step(1)}>
          +
        </button>
      </div>
    </div>
  );
}
