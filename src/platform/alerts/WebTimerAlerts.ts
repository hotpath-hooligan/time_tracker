import { soundPref } from '../devicePrefs';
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
    unlockOnFirstTap();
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

  async replace(alerts: ScheduledAlert[]): Promise<void> {
    const now = Date.now();
    for (const p of [...this.pending]) {
      const want = alerts.find((a) => a.id === p.id);
      if (want && want.at === p.at && want.title === p.title && want.body === p.body) continue;
      // In-page timers can run late, so one whose time has come may not have fired yet: ring
      // it now rather than drop it.
      if (p.at <= now) this.fire(p);
      else this.drop(p.id);
    }
    for (const alert of alerts) {
      if (this.pending.some((p) => p.id === alert.id)) continue;
      this.pending.push(alert);
      this.timeouts.set(alert.id, setTimeout(() => this.fire(alert), Math.max(0, alert.at - now)));
    }
    if (this.pending.length > 0) await this.acquireWakeLock();
    else await this.releaseWakeLock();
  }

  onForegroundAlert(handler: (id: number) => void): void {
    this.handlers.push(handler);
  }

  unlockSound(): void {
    unlockAudio();
  }

  async testSound(): Promise<void> {
    unlockAudio();
    await playChime();
  }

  private fireOverdue() {
    const now = Date.now();
    for (const alert of [...this.pending]) if (alert.at <= now) this.fire(alert);
  }

  private fire(alert: ScheduledAlert) {
    if (!this.pending.some((a) => a.id === alert.id)) return; // already fired or cancelled
    this.drop(alert.id);

    const sound = soundPref.get();
    if (sound) {
      void playChime();
      // As the Android app's alert does. Not every browser can.
      navigator.vibrate?.(VIBRATION);
    }
    if ('Notification' in window && Notification.permission === 'granted') {
      // Our chime is the sound; keep the system one from playing over it (or at all, if off).
      new Notification(alert.title, { body: alert.body, tag: 'timer', silent: true });
    }
    this.handlers.forEach((h) => h(alert.id));
    if (this.pending.length === 0) void this.releaseWakeLock();
  }

  private drop(id: number) {
    clearTimeout(this.timeouts.get(id));
    this.timeouts.delete(id);
    this.pending = this.pending.filter((a) => a.id !== id);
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
    // Cleared first, so an acquire straight after a release (an alert firing in replace) works.
    const lock = this.wakeLock;
    this.wakeLock = null;
    await lock?.release();
  }
}

// One AudioContext for the page. Browsers start it suspended unless it was created or resumed
// during a tap, and Safari keeps a context created outside a tap silent, so it is created in
// unlockAudio() (called from Start focus) and reused for every chime.
let audio: AudioContext | null = null;

function unlockAudio() {
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume();
  } catch {
    // No Web Audio: alerts fall back to the notification alone.
  }
}

/**
 * A reload forgets the Start tap that unlocked sound, and a timer may still be running. So the
 * first tap, click or key press anywhere after the page loads unlocks it too. The listeners
 * remove themselves once sound is unlocked.
 */
function unlockOnFirstTap() {
  // Events browsers accept as a user gesture for audio (pointerdown isn't, for touch).
  const events = ['click', 'touchend', 'keydown'] as const;
  const stop = () => events.forEach((e) => document.removeEventListener(e, onGesture, true));
  const onGesture = () => {
    unlockAudio();
    // resume() settles a moment after the tap; stop listening once sound is actually on.
    audio
      ?.resume()
      .then(() => audio?.state === 'running' && stop())
      .catch(() => {});
  };
  events.forEach((e) => document.addEventListener(e, onGesture, true));
}

/** Three rising notes (C, E, G), played twice: about 2 seconds, so it's hard to miss. */
const NOTES = [523.25, 659.25, 783.99];
const NOTE_GAP = 0.18;
const NOTE_LENGTH = 0.6;
const REPEAT_GAP = 0.9;
const VOLUME = 0.5;
/** On, off, on, in ms: one buzz with each round of the chime. */
const VIBRATION = [250, 650, 250];

async function playChime() {
  try {
    audio ??= new AudioContext();
    // Resuming only works if a tap unlocked the context earlier; otherwise this stays silent.
    if (audio.state === 'suspended') await audio.resume();
    const t0 = audio.currentTime + 0.05;
    for (let round = 0; round < 2; round++) {
      NOTES.forEach((freq, i) => {
        const start = t0 + round * REPEAT_GAP + i * NOTE_GAP;
        const osc = audio!.createOscillator();
        const gain = audio!.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(VOLUME, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + NOTE_LENGTH);
        osc.connect(gain).connect(audio!.destination);
        osc.start(start);
        osc.stop(start + NOTE_LENGTH);
      });
    }
  } catch {
    // Audio blocked or unavailable. The notification still shows.
  }
}
