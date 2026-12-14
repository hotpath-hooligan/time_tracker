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
  /**
   * Makes `alerts` the timer's alerts (pass [] to clear them). An alert already scheduled the
   * same is left alone, and the others are cancelled, except any whose time has come. That
   * one is ringing or about to: the app catches up at the very moment a phase ends, sometimes
   * before the OS has delivered the alert, and cancelling it then would silence it.
   */
  replace(alerts: ScheduledAlert[]): Promise<void>;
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
