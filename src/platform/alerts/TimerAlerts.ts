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
}
