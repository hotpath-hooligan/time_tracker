import { Capacitor } from '@capacitor/core';
import { NativeTimerAlerts } from './alerts/NativeTimerAlerts';
import { WebTimerAlerts } from './alerts/WebTimerAlerts';
import type { TimerAlerts } from './alerts/TimerAlerts';

// HLD 6.1: the platform is checked once here. No other code should call Capacitor.isNativePlatform().
export const isNative = Capacitor.isNativePlatform();

let alerts: TimerAlerts | null = null;

export function getTimerAlerts(): TimerAlerts {
  alerts ??= isNative ? new NativeTimerAlerts() : new WebTimerAlerts();
  return alerts;
}
