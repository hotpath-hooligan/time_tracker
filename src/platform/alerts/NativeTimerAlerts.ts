import { LocalNotifications } from '@capacitor/local-notifications';
import { Capacitor } from '@capacitor/core';
import type { PermissionResult, ScheduledAlert, TimerAlerts } from './TimerAlerts';

const CHANNEL_ID = 'timer';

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
        channelId: CHANNEL_ID,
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

  onForegroundAlert(handler: (id: number) => void): void {
    void LocalNotifications.addListener('localNotificationReceived', (n) => handler(n.id));
  }

  private ensureChannel(): Promise<void> {
    if (Capacitor.getPlatform() !== 'android') return Promise.resolve();
    this.channelReady ??= LocalNotifications.createChannel({
      id: CHANNEL_ID,
      name: 'Timer alerts',
      description: 'Focus and break end alerts',
      importance: 5, // high: sound and heads-up
      visibility: 1,
      vibration: true,
    });
    return this.channelReady;
  }
}
