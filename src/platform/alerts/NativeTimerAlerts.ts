import { LocalNotifications } from '@capacitor/local-notifications';
import { Capacitor } from '@capacitor/core';
import type { PermissionResult, ScheduledAlert, TimerAlerts } from './TimerAlerts';

import { isSoundOn } from './soundPreference';

const CHANNEL_ID = 'timer';
// FR-6.5: Android channels can't be silenced while staying high priority, so "sound off" uses a
// separate low-importance channel: the alert shows in the shade without sound or a banner.
const SILENT_CHANNEL_ID = 'timer-silent';
const TEST_ALERT_ID = 9999;

/**
 * OS-scheduled notifications. They fire with the screen off, the app killed, and no network.
 * Android 14+ also needs exact alarm access (SCHEDULE_EXACT_ALARM) granted in system settings,
 * otherwise alerts can be minutes late in Doze. See HLD 6.6.
 */
export class NativeTimerAlerts implements TimerAlerts {
  private scheduledIds: number[] = [];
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

  async schedule(alerts: ScheduledAlert[]): Promise<void> {
    await this.ensureChannel();
    await LocalNotifications.schedule({
      notifications: alerts.map((a) => ({
        id: a.id,
        title: a.title,
        body: a.body,
        channelId: isSoundOn() ? CHANNEL_ID : SILENT_CHANNEL_ID,
        schedule: { at: new Date(a.at), allowWhileIdle: true },
      })),
    });
    this.scheduledIds.push(...alerts.map((a) => a.id));
  }

  async cancelAll(): Promise<void> {
    const pending = await LocalNotifications.getPending();
    const ids = new Set([...this.scheduledIds, ...pending.notifications.map((n) => n.id)]);
    if (ids.size > 0) {
      await LocalNotifications.cancel({ notifications: [...ids].map((id) => ({ id })) });
    }
    this.scheduledIds = [];
  }

  unlockSound(): void {
    // The OS plays native alerts; nothing to unlock.
  }

  async testSound(): Promise<void> {
    if ((await this.requestPermission()) !== 'granted') return;
    await this.ensureChannel();
    await LocalNotifications.schedule({
      notifications: [
        {
          id: TEST_ALERT_ID,
          title: 'Test alert',
          body: 'This is how the timer will sound.',
          channelId: CHANNEL_ID,
          schedule: { at: new Date(Date.now() + 1000), allowWhileIdle: true },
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
    ]).then(() => undefined);
    return this.channelReady;
  }
}
