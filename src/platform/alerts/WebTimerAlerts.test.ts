import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScheduledAlert } from './TimerAlerts';
import { WebTimerAlerts } from './WebTimerAlerts';

const T0 = new Date(2026, 11, 15, 10, 0).getTime();
const focusEnd: ScheduledAlert = { id: 1, at: T0 + 25 * 60_000, title: 'Focus complete', body: '' };
const breakEnd: ScheduledAlert = { id: 2, at: focusEnd.at + 5 * 60_000, title: 'Break over', body: '' };

describe('WebTimerAlerts.replace', () => {
  let fired: number[];
  let alerts: WebTimerAlerts;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    // No Notification, wake lock or Web Audio here: the alert only calls its handlers.
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', { addEventListener: () => {}, removeEventListener: () => {}, visibilityState: 'visible' });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
    fired = [];
    alerts = new WebTimerAlerts();
    alerts.onForegroundAlert((id) => fired.push(id));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('rings each alert at its time', async () => {
    await alerts.replace([focusEnd, breakEnd]);
    vi.advanceTimersByTime(30 * 60_000);
    expect(fired).toEqual([1, 2]);
  });

  it("rings a due alert whose timer is late instead of dropping it when the app catches up", async () => {
    await alerts.replace([focusEnd, breakEnd]);
    // The clock reaches the focus end before the page's timer for it has run.
    vi.setSystemTime(focusEnd.at + 5);
    await alerts.replace([breakEnd]);
    expect(fired).toEqual([1]);
    vi.advanceTimersByTime(30 * 60_000);
    expect(fired).toEqual([1, 2]);
  });

  it('keeps an unchanged alert, ringing it once', async () => {
    await alerts.replace([focusEnd]);
    await alerts.replace([focusEnd]);
    vi.advanceTimersByTime(30 * 60_000);
    expect(fired).toEqual([1]);
  });

  it('cancels alerts still to come', async () => {
    await alerts.replace([focusEnd, breakEnd]);
    await alerts.replace([]);
    vi.advanceTimersByTime(30 * 60_000);
    expect(fired).toEqual([]);
  });
});
