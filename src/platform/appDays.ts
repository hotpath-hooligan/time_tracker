// FR-14.4: Android keeps only about a week of detail on app use, so the totals of finished days
// are kept on this device, never synced, for Stats to look further back.
import type { ISODate } from '../domain/types';

const KEY = 'app-days';
/** Days older than this are dropped. */
export const APP_DAYS_KEPT = 120;

export interface AppDays {
  /** Each app's name, by id. */
  names: Record<string, string>;
  /** Minutes per app id, for each finished day read. */
  days: Record<ISODate, Record<string, number>>;
}

export function loadAppDays(): AppDays {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null') as AppDays | null;
    return stored ?? { names: {}, days: {} };
  } catch {
    return { names: {}, days: {} };
  }
}

export function saveAppDays(value: AppDays, oldest: ISODate): void {
  const days = Object.fromEntries(Object.entries(value.days).filter(([d]) => d >= oldest));
  try {
    localStorage.setItem(KEY, JSON.stringify({ names: value.names, days }));
  } catch (err) {
    console.error(err); // storage full: Stats still shows what Android has
  }
}
