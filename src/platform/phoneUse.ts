import { registerPlugin } from '@capacitor/core';
import type { AppEvent } from '../domain/appUse';
import type { ScreenEvent } from '../domain/sleep';

/** The app's own Android plugin: android/app/src/main/java/com/earykap/timetracker/PhoneUsePlugin.java. */
interface PhoneUsePlugin {
  isAllowed(): Promise<{ allowed: boolean }>;
  openSettings(): Promise<void>;
  screenEvents(options: { from: number; to: number }): Promise<{ events: ScreenEvent[] }>;
  listApps(options: { since: number }): Promise<{ apps: AppInfo[] }>;
  appEvents(options: { from: number; to: number; apps?: string[] }): Promise<{
    events: AppEvent[];
    names: Record<string, string>;
    earliest?: number;
  }>;
}

/** FR-14.2: an app that can be tracked. */
export interface AppInfo {
  id: string; // package name
  name: string;
  /** Minutes on screen in the last week. */
  recentMin: number;
}

export interface AppEvents {
  events: AppEvent[];
  /** Each app's name, by id. */
  names: Record<string, string>;
  /** When Android's records in the range begin, or null if there are none. */
  earliest: number | null;
}

/** FR-13.5, FR-14: when the phone was locked and unlocked, and when apps were on screen. Android only. */
export interface PhoneUse {
  /** Usage access, which the user turns on in Android settings. */
  isAllowed(): Promise<boolean>;
  /** Opens that setting. The user comes back to the app afterwards. */
  openSettings(): Promise<void>;
  /** Screen and lock screen events from `from` to `to` (epoch ms). Empty without usage access. */
  screenEvents(from: number, to: number): Promise<ScreenEvent[]>;
  /** Apps with an icon, except this one and the home screen, most used in the last week first. */
  listApps(): Promise<AppInfo[]>;
  /** When apps came on screen and left it. `apps` null: every app listApps lists. */
  appEvents(from: number, to: number, apps: string[] | null): Promise<AppEvents>;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function createPhoneUse(): PhoneUse {
  const plugin = registerPlugin<PhoneUsePlugin>('PhoneUse');
  return {
    isAllowed: async () => (await plugin.isAllowed()).allowed,
    openSettings: () => plugin.openSettings(),
    screenEvents: async (from, to) => (await plugin.screenEvents({ from, to })).events,
    listApps: async () => {
      const { apps } = await plugin.listApps({ since: Date.now() - WEEK_MS });
      return apps.sort((a, b) => b.recentMin - a.recentMin || a.name.localeCompare(b.name));
    },
    appEvents: async (from, to, apps) => {
      const result = await plugin.appEvents({ from, to, ...(apps ? { apps } : {}) });
      return { events: result.events, names: result.names, earliest: result.earliest ?? null };
    },
  };
}
