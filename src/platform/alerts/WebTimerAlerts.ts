import type { PermissionResult, ScheduledAlert, TimerAlerts } from './TimerAlerts';

/**
 * Browser / PWA alerts (FR-6.3). Uses in-page timers, so alerts only fire while the page is
 * running. Browsers pause pages with the screen off; reconciliation (HLD 6.5) still records
 * correct focus time. A Screen Wake Lock is held while alerts are pending.
 */
export class WebTimerAlerts implements TimerAlerts {
  private timeouts = new Map<number, ReturnType<typeof setTimeout>>();
  private handlers: ((id: number) => void)[] = [];
  private wakeLock: WakeLockSentinel | null = null;
  private pending: ScheduledAlert[] = [];

  constructor() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      // The page may have been frozen past an alert time. Fire anything overdue, re-acquire the lock.
      this.fireOverdue();
      if (this.pending.length > 0) void this.acquireWakeLock();
    });
  }

  async requestPermission(): Promise<PermissionResult> {
    if (!('Notification' in window)) return 'denied';
    if (Notification.permission === 'granted') return 'granted';
    return (await Notification.requestPermission()) === 'granted' ? 'granted' : 'denied';
  }

  async schedule(alerts: ScheduledAlert[]): Promise<void> {
    for (const alert of alerts) {
      this.pending.push(alert);
      const delay = Math.max(0, alert.at - Date.now());
      this.timeouts.set(alert.id, setTimeout(() => this.fire(alert), delay));
    }
    await this.acquireWakeLock();
  }

  async cancelAll(): Promise<void> {
    this.timeouts.forEach(clearTimeout);
    this.timeouts.clear();
    this.pending = [];
    await this.releaseWakeLock();
  }

  onForegroundAlert(handler: (id: number) => void): void {
    this.handlers.push(handler);
  }

  private fireOverdue() {
    const now = Date.now();
    for (const alert of [...this.pending]) if (alert.at <= now) this.fire(alert);
  }

  private fire(alert: ScheduledAlert) {
    if (!this.pending.some((a) => a.id === alert.id)) return; // already fired or cancelled
    clearTimeout(this.timeouts.get(alert.id));
    this.timeouts.delete(alert.id);
    this.pending = this.pending.filter((a) => a.id !== alert.id);

    void playChime();
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(alert.title, { body: alert.body, tag: 'timer' });
    }
    this.handlers.forEach((h) => h(alert.id));
    if (this.pending.length === 0) void this.releaseWakeLock();
  }

  private async acquireWakeLock() {
    if (!('wakeLock' in navigator) || this.wakeLock || document.visibilityState !== 'visible') return;
    try {
      this.wakeLock = await navigator.wakeLock.request('screen');
      this.wakeLock.addEventListener('release', () => (this.wakeLock = null));
    } catch {
      // Denied (low battery, unsupported context). Alerts still work while the screen is on.
    }
  }

  private async releaseWakeLock() {
    await this.wakeLock?.release();
    this.wakeLock = null;
  }
}

/** Short two-tone chime via Web Audio, so no audio file is needed for v1. */
async function playChime() {
  try {
    const ctx = new AudioContext();
    for (const [freq, start] of [[880, 0], [660, 0.35]] as const) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.3, ctx.currentTime + start);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + 0.3);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + start);
      osc.stop(ctx.currentTime + start + 0.3);
    }
    setTimeout(() => void ctx.close(), 1000);
  } catch {
    // Audio blocked until the user has interacted with the page.
  }
}
