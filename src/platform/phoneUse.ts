import { registerPlugin } from '@capacitor/core';
import type { ScreenEvent } from '../domain/sleep';

/** The app's own Android plugin: android/app/src/main/java/com/earykap/timetracker/PhoneUsePlugin.java. */
interface PhoneUsePlugin {
  isAllowed(): Promise<{ allowed: boolean }>;
  openSettings(): Promise<void>;
  screenEvents(options: { from: number; to: number }): Promise<{ events: ScreenEvent[] }>;
}

/** FR-13.5, FR-13.6: when the phone was locked and unlocked. Android only. */
export interface PhoneUse {
  /** Usage access, which the user turns on in Android settings. */
  isAllowed(): Promise<boolean>;
  /** Opens that setting. The user comes back to the app afterwards. */
  openSettings(): Promise<void>;
  /** Screen and lock screen events from `from` to `to` (epoch ms). Empty without usage access. */
  screenEvents(from: number, to: number): Promise<ScreenEvent[]>;
}

export function createPhoneUse(): PhoneUse {
  const plugin = registerPlugin<PhoneUsePlugin>('PhoneUse');
  return {
    isAllowed: async () => (await plugin.isAllowed()).allowed,
    openSettings: () => plugin.openSettings(),
    screenEvents: async (from, to) => (await plugin.screenEvents({ from, to })).events,
  };
}
