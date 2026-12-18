// FR-14.2: what the phone tracks is a per-device choice, like the alert sound, so it lives in
// localStorage rather than the synced settings. Everything is off until the user turns it on.

export interface PhoneTracking {
  /** FR-13.5: suggest the night's sleep. */
  sleep: boolean;
  /** FR-14: time in apps. */
  apps: boolean;
  /** Every app with an icon, or only `selected`. */
  allApps: boolean;
  /** Package names, when not all apps. */
  selected: string[];
}

const KEY = 'phone-tracking';

export const TRACKING_OFF: PhoneTracking = { sleep: false, apps: false, allApps: true, selected: [] };

export function getPhoneTracking(): PhoneTracking {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<PhoneTracking> | null;
    return { ...TRACKING_OFF, ...stored };
  } catch {
    return TRACKING_OFF;
  }
}

export function setPhoneTracking(value: PhoneTracking): void {
  localStorage.setItem(KEY, JSON.stringify(value));
}

/** The apps to read: their package names, null for every app, or 'off'. */
export function trackedApps(t: PhoneTracking): string[] | null | 'off' {
  if (!t.apps) return 'off';
  if (t.allApps) return null;
  return t.selected.length > 0 ? t.selected : 'off';
}
