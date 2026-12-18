import { Capacitor } from '@capacitor/core';
import { NativeTimerAlerts } from './alerts/NativeTimerAlerts';
import { WebTimerAlerts } from './alerts/WebTimerAlerts';
import type { TimerAlerts } from './alerts/TimerAlerts';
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

// A Stats → Apps card used to keep daily minutes per app on the phone. It's gone, so clear them.
if (phoneUse) localStorage.removeItem('app-days');
