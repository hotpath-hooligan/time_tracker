import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { repos } from '../../db/repositories';
import { DEFAULT_TIMER_SETTINGS, type TimerSettings } from '../../domain/types';
import { errorMessage } from '../../ui/common';

const FIELDS: { key: keyof TimerSettings; label: string; min: number; max: number; unit: string }[] = [
  { key: 'focusMin', label: 'Focus', min: 1, max: 120, unit: 'min' },
  { key: 'shortBreakMin', label: 'Short break', min: 1, max: 60, unit: 'min' },
  { key: 'longBreakMin', label: 'Long break', min: 1, max: 60, unit: 'min' },
  { key: 'sessionsBeforeLongBreak', label: 'Focus sessions before a long break', min: 1, max: 10, unit: '' },
];

export function SettingsScreen() {
  const saved = useLiveQuery(() => repos.settings.getTimer(), []);
  return (
    <section>
      <h1>Settings</h1>
      <h2>Timer</h2>
      {/* Rendered once settings have loaded, so the form starts from stored values. */}
      {saved && <TimerSettingsForm saved={saved} />}
      <h2>Backup</h2>
      <p className="placeholder">Export and import are not built yet (FR-10).</p>
    </section>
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
