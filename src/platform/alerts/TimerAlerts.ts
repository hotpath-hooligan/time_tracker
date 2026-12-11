// HLD 6.6. The only code that differs between web and native builds.

export interface ScheduledAlert {
  id: number; // small positive integer, required by Capacitor local notifications
  at: number; // epoch ms
  title: string;
  body: string;
}

export type PermissionResult = 'granted' | 'denied';

export interface TimerAlerts {
  requestPermission(): Promise<PermissionResult>;
  schedule(alerts: ScheduledAlert[]): Promise<void>;
  cancelAll(): Promise<void>;
  /** Called when an alert fires while the app is in the foreground. */
  onForegroundAlert(handler: (id: number) => void): void;
  /**
   * Call synchronously from a tap (e.g. Start focus). Browsers only let a page play sound it
   * set up during a user gesture, so the web chime is prepared here and played later.
   */
  unlockSound(): void;
  /** FR-6.5: play the alert now, so the user can check it is audible. Ignores the sound setting. */
  testSound(): Promise<void>;
}
