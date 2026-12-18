import { Capacitor } from '@capacitor/core';
import { NativeTimerAlerts } from './alerts/NativeTimerAlerts';
import { WebTimerAlerts } from './alerts/WebTimerAlerts';
import type { TimerAlerts } from './alerts/TimerAlerts';
import { createBrowserUse, type BrowserUse } from './browserUse';
import { createPhoneUse, type PhoneUse } from './phoneUse';

// HLD 6.1: the platform is checked once here. No other code should call Capacitor.isNativePlatform().
export const isNative = Capacitor.isNativePlatform();

let alerts: TimerAlerts | null = null;

export function getTimerAlerts(): TimerAlerts {
  alerts ??= isNative ? new NativeTimerAlerts() : new WebTimerAlerts();
  return alerts;
}

const phoneUse: PhoneUse | null = Capacitor.getPlatform() === 'android' ? createPhoneUse() : null;

/** FR-13.5: when the phone was locked and unlocked. Null except on Android. */
export function getPhoneUse(): PhoneUse | null {
  return phoneUse;
}

// Phone and tablet browsers don't run the extension; the Android app covers phones (FR-14).
const onComputer = !isNative && !/Android|iPhone|iPad|iPod/i.test(globalThis.navigator?.userAgent ?? '');
const browserUse: BrowserUse | null = onComputer ? createBrowserUse() : null;

/** FR-15: time on sites, from the browser extension. Null except in the web app on a computer. */
export function getBrowserUse(): BrowserUse | null {
  return browserUse;
}
