// Choices that belong to one device rather than the account (a laptop and a phone often want
// different things), so they live in localStorage instead of the synced settings. Each one keeps
// the storage key and format it has always had, so existing choices carry over.

export interface DevicePref<T> {
  /** The stored value, or the default if there is none or storage can't be read. */
  get(): T;
  set(value: T): void;
}

function devicePref<T>(key: string, fallback: T, decode: (raw: string) => T, encode: (value: T) => string): DevicePref<T> {
  return {
    get() {
      try {
        const raw = localStorage.getItem(key);
        return raw === null ? fallback : decode(raw);
      } catch {
        return fallback; // storage unavailable or the value is corrupt
      }
    },
    set(value) {
      localStorage.setItem(key, encode(value));
    },
  };
}

/** FR-6.5: play a sound when focus or a break ends. On by default. */
export const soundPref = devicePref(
  'timer-sound',
  true,
  (raw) => raw !== 'off',
  (on) => (on ? 'on' : 'off'),
);

/** FR-15.1: the accent colors to choose from. Their values are in styles/tokens.css. */
export const ACCENTS = ['indigo', 'blue', 'teal', 'green', 'orange', 'pink', 'graphite'] as const;
export type Accent = (typeof ACCENTS)[number];

export const accentPref = devicePref<Accent>(
  'accent-color',
  'indigo',
  (raw) => ACCENTS.find((a) => a === raw) ?? 'indigo',
  (accent) => accent,
);

/** FR-14.2: what the phone tracks. Everything is off until the user turns it on. */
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

const TRACKING_OFF: PhoneTracking = { sleep: false, apps: false, allApps: true, selected: [] };

export const phoneTrackingPref = devicePref<PhoneTracking>(
  'phone-tracking',
  TRACKING_OFF,
  (raw) => ({ ...TRACKING_OFF, ...(JSON.parse(raw) as Partial<PhoneTracking>) }),
  (value) => JSON.stringify(value),
);

/** The apps to read: their package names, null for every app, or 'off'. */
export function trackedApps(t: PhoneTracking): string[] | null | 'off' {
  if (!t.apps) return 'off';
  if (t.allApps) return null;
  return t.selected.length > 0 ? t.selected : 'off';
}

/** FR-6.3: the browser's "keep this page open" notice has been seen. */
export const webNoticeSeenPref = devicePref(
  'webTimerNoticeSeen',
  false,
  (raw) => raw !== '',
  (seen) => (seen ? '1' : ''),
);
