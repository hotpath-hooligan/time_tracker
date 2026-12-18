import { useEffect, useState } from 'react';
import { getPhoneUse } from '../../platform';
import type { AppInfo, PhoneUse } from '../../platform/phoneUse';
import { getPhoneTracking, setPhoneTracking, type PhoneTracking } from '../../platform/phoneTracking';
import { formatDuration } from '../../domain/time';

/**
 * FR-14.2: what this phone tracks, all off to start: sleep (FR-13.5), and time in apps (FR-14),
 * either every app or the ones chosen. Both need Usage access. Android only.
 */
export function PhoneSection({ phoneUse }: { phoneUse: PhoneUse }) {
  const [tracking, setTracking] = useState(getPhoneTracking);
  const [allowed, setAllowed] = useState<boolean | null>(null);

  // Checked again on coming back from Android's settings.
  useEffect(() => {
    const check = () => void phoneUse.isAllowed().then(setAllowed, () => setAllowed(false));
    check();
    const onShow = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [phoneUse]);

  const update = (next: PhoneTracking) => {
    setPhoneTracking(next);
    setTracking(next);
    // Turning something on without access goes straight to the setting for it.
    const turnedOn = (next.sleep && !tracking.sleep) || (next.apps && !tracking.apps);
    if (turnedOn && allowed === false) void phoneUse.openSettings();
  };

  return (
    <div className="form">
      <label className="switch-row">
        <span>Track sleep</span>
        <input
          type="checkbox"
          role="switch"
          className="switch"
          checked={tracking.sleep}
          onChange={(e) => update({ ...tracking, sleep: e.target.checked })}
        />
        <span className="small">From when your phone was locked.</span>
      </label>
      <label className="switch-row">
        <span>Track apps</span>
        <input
          type="checkbox"
          role="switch"
          className="switch"
          checked={tracking.apps}
          onChange={(e) => update({ ...tracking, apps: e.target.checked })}
        />
        <span className="small">Time in apps, on Unknown time and in Stats.</span>
      </label>

      {tracking.apps && (
        <div className="choice" role="radiogroup" aria-label="Apps to track">
          <label className="checkbox">
            <input type="radio" name="apps" checked={tracking.allApps} onChange={() => update({ ...tracking, allApps: true })} />
            All apps
          </label>
          <label className="checkbox">
            <input type="radio" name="apps" checked={!tracking.allApps} onChange={() => update({ ...tracking, allApps: false })} />
            Selected apps
          </label>
        </div>
      )}
      {tracking.apps && !tracking.allApps && (
        <AppPicker phoneUse={phoneUse} selected={tracking.selected} onChange={(selected) => update({ ...tracking, selected })} />
      )}

      {(tracking.sleep || tracking.apps) && allowed === false && (
        <div className="actions">
          <span className="small muted">Needs Usage access.</span>
          <span className="spacer" />
          <button type="button" onClick={() => void phoneUse.openSettings()}>
            Allow
          </button>
        </div>
      )}
    </div>
  );
}

/** FR-14.2: the phone's apps, most used this week first, to tick the ones to track. */
function AppPicker({ phoneUse, selected, onChange }: { phoneUse: PhoneUse; selected: string[]; onChange: (s: string[]) => void }) {
  const [apps, setApps] = useState<AppInfo[] | null>(null);
  useEffect(() => {
    let live = true;
    phoneUse.listApps().then(
      (list) => live && setApps(list),
      (err) => {
        console.error(err);
        if (live) setApps([]);
      },
    );
    return () => {
      live = false;
    };
  }, [phoneUse]);

  if (!apps) return null;
  const chosen = new Set(selected);
  return (
    <ul className="app-picker">
      {apps.map((app) => (
        <li key={app.id}>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={chosen.has(app.id)}
              onChange={(e) => onChange(e.target.checked ? [...selected, app.id] : selected.filter((id) => id !== app.id))}
            />
            <span className="app-name">{app.name}</span>
            {app.recentMin > 0 && <span className="small muted">{formatDuration(app.recentMin)} in 7 days</span>}
          </label>
        </li>
      ))}
    </ul>
  );
}

/** The Phone section, on Android only. */
export function PhoneSettings() {
  const phoneUse = getPhoneUse();
  if (!phoneUse) return null;
  return (
    <>
      <h2>Phone</h2>
      <PhoneSection phoneUse={phoneUse} />
    </>
  );
}
