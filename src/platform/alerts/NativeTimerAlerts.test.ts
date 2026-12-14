import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScheduledAlert } from './TimerAlerts';

/**
 * A stand-in for the Android plugin: it keeps each alert's record after delivery, as the real
 * one does, and `alarms` holds the alerts Android has yet to deliver.
 */
const plugin = vi.hoisted(() => {
  type Sent = { id: number; title: string; body: string; channelId: string; extra?: unknown };
  const records = new Map<number, Sent>();
  const alarms = new Set<number>();
  const LocalNotifications = {
    getPending: async () => ({
      notifications: [...records.values()].map((n) => ({ id: n.id, title: n.title, body: n.body, extra: n.extra })),
    }),
    cancel: vi.fn(async ({ notifications }: { notifications: { id: number }[] }) => {
      for (const { id } of notifications) {
        alarms.delete(id);
        records.delete(id);
      }
    }),
    schedule: vi.fn(async ({ notifications }: { notifications: Sent[] }) => {
      for (const n of notifications) {
        records.set(n.id, n);
        alarms.add(n.id);
      }
    }),
    createChannel: async () => {},
    deleteChannel: async () => {},
  };
  return { records, alarms, LocalNotifications };
});

vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: plugin.LocalNotifications }));
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'android' } }));

const { NativeTimerAlerts } = await import('./NativeTimerAlerts');

const T0 = new Date(2026, 11, 15, 10, 0).getTime();
const FOCUS_END = T0 + 25 * 60_000;
const BREAK_END = FOCUS_END + 5 * 60_000;
const focusEnd: ScheduledAlert = { id: 1, at: FOCUS_END, title: 'Focus complete', body: 'Time for a short break.' };
const breakEnd: ScheduledAlert = { id: 2, at: BREAK_END, title: 'Break over', body: 'Ready for the next session?' };

describe('NativeTimerAlerts.replace', () => {
  let storage: Map<string, string>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0);
    storage = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
    });
    plugin.records.clear();
    plugin.alarms.clear();
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('schedules both alerts when focus starts', async () => {
    await new NativeTimerAlerts().replace([focusEnd, breakEnd]);
    expect([...plugin.alarms]).toEqual([1, 2]);
    expect(plugin.records.get(1)).toMatchObject({ channelId: 'timer-chime', extra: { at: FOCUS_END } });
  });

  it("doesn't cancel the focus end alert when the app catches up before Android delivers it", async () => {
    const alerts = new NativeTimerAlerts();
    await alerts.replace([focusEnd, breakEnd]);
    // The on-screen countdown reaches zero and the app moves to the break a moment after the
    // focus end, while Android has yet to deliver that alert.
    vi.setSystemTime(FOCUS_END + 50);
    vi.clearAllMocks();
    await alerts.replace([breakEnd]);
    expect(plugin.alarms.has(1)).toBe(true);
    // Nothing changes at all, so the phone sleeping partway through (screen locked) can't leave
    // the break end alert cancelled.
    expect(plugin.LocalNotifications.cancel).not.toHaveBeenCalled();
    expect(plugin.LocalNotifications.schedule).not.toHaveBeenCalled();
  });

  it("doesn't cancel the break end alert when the app catches up before Android delivers it", async () => {
    const alerts = new NativeTimerAlerts();
    await alerts.replace([breakEnd]);
    vi.setSystemTime(BREAK_END + 50);
    await alerts.replace([]);
    expect(plugin.alarms.has(2)).toBe(true);
  });

  it('leaves unchanged alerts alone, so opening the app just before a phase ends does not delay it', async () => {
    const alerts = new NativeTimerAlerts();
    await alerts.replace([focusEnd, breakEnd]);
    vi.setSystemTime(FOCUS_END - 2000);
    vi.clearAllMocks();
    await alerts.replace([focusEnd, breakEnd]);
    expect(plugin.LocalNotifications.schedule).not.toHaveBeenCalled();
    expect(plugin.LocalNotifications.cancel).not.toHaveBeenCalled();
  });

  it('cancels alerts still to come when the timer is paused or stopped', async () => {
    const alerts = new NativeTimerAlerts();
    await alerts.replace([focusEnd, breakEnd]);
    vi.setSystemTime(T0 + 60_000);
    await alerts.replace([]);
    expect(plugin.alarms.size).toBe(0);
  });

  it('reschedules alerts whose time changed, as on resume', async () => {
    const alerts = new NativeTimerAlerts();
    await alerts.replace([focusEnd, breakEnd]);
    const later = (a: ScheduledAlert) => ({ ...a, at: a.at + 60_000 });
    await alerts.replace([later(focusEnd), later(breakEnd)]);
    expect(plugin.records.get(1)?.extra).toMatchObject({ at: FOCUS_END + 60_000 });
    expect(plugin.records.get(2)?.extra).toMatchObject({ at: BREAK_END + 60_000 });
  });

  it('moves alerts to the silent channel once sound is turned off', async () => {
    const alerts = new NativeTimerAlerts();
    await alerts.replace([focusEnd]);
    storage.set('timer-sound', 'off');
    await alerts.replace([focusEnd]);
    expect(plugin.records.get(1)?.channelId).toBe('timer-silent');
  });

  it('cancels alerts scheduled by an older version of the app, which carry no time', async () => {
    plugin.records.set(1, { id: 1, title: 'Focus complete', body: '', channelId: 'timer-chime' });
    plugin.alarms.add(1);
    await new NativeTimerAlerts().replace([]);
    expect(plugin.alarms.size).toBe(0);
  });
});
