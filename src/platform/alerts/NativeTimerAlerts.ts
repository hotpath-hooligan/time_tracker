import { LocalNotifications } from '@capacitor/local-notifications';
import { Capacitor } from '@capacitor/core';
import type { PermissionResult, ScheduledAlert, TimerAlerts } from './TimerAlerts';

import { soundPref } from '../devicePrefs';

// Android fixes a channel's sound when it is created, so the chime needed a new channel id.
// 'timer' was the first channel, with the default notification sound; it is deleted.
const CHANNEL_ID = 'timer-chime';
const OLD_CHANNEL_ID = 'timer';
// android/app/src/main/res/raw/timer_chime.wav: the web chime (WebTimerAlerts), rendered to a file.
const CHIME = 'timer_chime.wav';
// FR-6.5: Android channels can't be silenced while staying high priority, so "sound off" uses a
// separate low-importance channel: the alert shows in the shade without sound or a banner.
const SILENT_CHANNEL_ID = 'timer-silent';
const TEST_ALERT_ID = 9999;

/**
 * Saved with each alert. getPending() returns the alert's time only as a Java date string, so
 * replace() reads it from here to tell which alerts are still to come.
 */
interface AlertExtra {
  at: number; // epoch ms
  channelId: string;
}

/**
 * OS-scheduled notifications. They fire with the screen off, the app killed, and no network.
 * They need exact alarm access, otherwise Android may deliver them seconds to minutes late. The
 * manifest asks for USE_EXACT_ALARM, which is granted at install; if it is ever missing,
 * requestPermission() opens the system screen for it. See HLD 6.6.
 */
export class NativeTimerAlerts implements TimerAlerts {
  private channelReady: Promise<void> | null = null;

  async requestPermission(): Promise<PermissionResult> {
    const current = await LocalNotifications.checkPermissions();
    const result = current.display === 'granted' ? current : await LocalNotifications.requestPermissions();
    if (result.display !== 'granted') return 'denied';

    if (Capacitor.getPlatform() === 'android') {
      const exact = await LocalNotifications.checkExactNotificationSetting();
      if (exact.exact_alarm !== 'granted') {
        // Opens the system screen. The user returns to the app afterwards.
        await LocalNotifications.changeExactNotificationSetting();
      }
    }
    return 'granted';
  }

  async replace(alerts: ScheduledAlert[]): Promise<void> {
    const channelId = soundPref.get() ? CHANNEL_ID : SILENT_CHANNEL_ID;
    const now = Date.now();
    const wanted = new Map(alerts.map((a) => [a.id, a]));
    // The plugin keeps each alert's record until it's cancelled or swiped away, so this also
    // lists alerts that have already been delivered, and survives the app being restarted.
    const { notifications: existing } = await LocalNotifications.getPending();

    const unchanged = new Set<number>();
    const toCancel: number[] = [];
    for (const n of existing) {
      const extra = n.extra as Partial<AlertExtra> | null | undefined;
      const want = wanted.get(n.id);
      if (want && extra?.at === want.at && extra.channelId === channelId && n.title === want.title && n.body === want.body) {
        // Rescheduling it would gain nothing, and Android delays an alarm set under 5 seconds
        // ahead to 5 seconds: opening the app just before a phase ends would make it late.
        unchanged.add(n.id);
      } else if (typeof extra?.at === 'number' && extra.at <= now) {
        // Its time has come: it is ringing, or Android is about to deliver it. Leave it be.
      } else {
        toCancel.push(n.id);
      }
    }
    if (toCancel.length > 0) {
      await LocalNotifications.cancel({ notifications: toCancel.map((id) => ({ id })) });
    }

    const toSchedule = alerts.filter((a) => !unchanged.has(a.id));
    if (toSchedule.length === 0) return;
    await this.ensureChannel();
    await LocalNotifications.schedule({
      notifications: toSchedule.map((a) => ({
        id: a.id,
        title: a.title,
        body: a.body,
        channelId,
        schedule: { at: new Date(a.at), allowWhileIdle: true },
        extra: { at: a.at, channelId } satisfies AlertExtra,
      })),
    });
  }

  unlockSound(): void {
    // The OS plays native alerts; nothing to unlock.
  }

  async testSound(): Promise<void> {
    if ((await this.requestPermission()) !== 'granted') return;
    await this.ensureChannel();
    // No `schedule`: the plugin posts it straight away. Scheduling it even a second ahead goes
    // through AlarmManager, which Android may deliver several seconds late.
    await LocalNotifications.schedule({
      notifications: [
        {
          id: TEST_ALERT_ID,
          title: 'Test alert',
          body: 'This is how the timer will sound.',
          channelId: CHANNEL_ID,
        },
      ],
    });
  }

  onForegroundAlert(handler: (id: number) => void): void {
    void LocalNotifications.addListener('localNotificationReceived', (n) => handler(n.id));
  }

  private ensureChannel(): Promise<void> {
    if (Capacitor.getPlatform() !== 'android') return Promise.resolve();
    this.channelReady ??= Promise.all([
      LocalNotifications.createChannel({
        id: CHANNEL_ID,
        name: 'Timer alerts',
        description: 'Focus and break end alerts',
        importance: 5, // high: sound and heads-up
        sound: CHIME,
        visibility: 1,
        vibration: true,
      }),
      LocalNotifications.createChannel({
        id: SILENT_CHANNEL_ID,
        name: 'Timer alerts (silent)',
        description: 'Focus and break end alerts when timer sound is off',
        importance: 2, // low: no sound, no heads-up
        visibility: 1,
        vibration: false,
      }),
      LocalNotifications.deleteChannel({ id: OLD_CHANNEL_ID }),
    ]).then(() => undefined);
    return this.channelReady;
  }
}
