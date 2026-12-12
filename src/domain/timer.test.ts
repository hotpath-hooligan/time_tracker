import { describe, expect, it } from 'vitest';
import {
  msUntilNextSecond,
  NoPlannedTimeLeftError,
  pause,
  plannedLeftSec,
  reconcile,
  remainingMs,
  resume,
  skipBreak,
  startFocus,
  stop,
  upcomingAlerts,
} from './timer';
import type { TimerSettings } from './types';

const S: TimerSettings = { focusMin: 25, shortBreakMin: 5, longBreakMin: 15, sessionsBeforeLongBreak: 4 };
const MIN = 60_000;
const T0 = 1_800_000_000_000;

describe('timer engine', () => {
  it('counts down from the focus length', () => {
    const t = startFocus('task', S, T0);
    expect(remainingMs(t, T0)).toBe(25 * MIN);
    expect(remainingMs(t, T0 + 10 * MIN)).toBe(15 * MIN);
  });

  it('does not count paused time (FR-5.10)', () => {
    let t = startFocus('task', S, T0);
    t = pause(t, T0 + 10 * MIN);
    expect(remainingMs(t, T0 + 30 * MIN)).toBe(15 * MIN); // frozen while paused
    t = resume(t, T0 + 30 * MIN);
    expect(remainingMs(t, T0 + 35 * MIN)).toBe(10 * MIN);
    expect(reconcile(t, T0 + 44 * MIN).sessions).toHaveLength(0);
    const r = reconcile(t, T0 + 45 * MIN);
    expect(r.sessions[0].focusSec).toBe(25 * 60);
  });

  it('saves partial focus when stopped (FR-5.9)', () => {
    let t = startFocus('task', S, T0);
    t = pause(t, T0 + 5 * MIN);
    t = resume(t, T0 + 8 * MIN);
    const r = stop(t, T0 + 18 * MIN + 30_000);
    expect(r.timer).toBeNull();
    expect(r.sessions[0].focusSec).toBe(15 * 60 + 30);
  });

  it('saves nothing when stopped during a break', () => {
    const { timer } = reconcile(startFocus('task', S, T0), T0 + 26 * MIN);
    expect(timer!.phase).toBe('shortBreak');
    expect(stop(timer!, T0 + 27 * MIN).sessions).toHaveLength(0);
  });

  it('starts the break automatically, then waits for the user (FR-5.7)', () => {
    const t = startFocus('task', S, T0);
    const r1 = reconcile(t, T0 + 25 * MIN);
    expect(r1.sessions).toHaveLength(1);
    expect(r1.timer!.phase).toBe('shortBreak');
    expect(remainingMs(r1.timer!, T0 + 26 * MIN)).toBe(4 * MIN);

    const r2 = reconcile(r1.timer!, T0 + 31 * MIN);
    expect(r2.timer!.phase).toBe('ready');
    expect(r2.sessions).toHaveLength(0);
  });

  it('credits focus up to the alert, not to when the app was reopened (HLD 6.5)', () => {
    const t = startFocus('task', S, T0);
    const r = reconcile(t, T0 + 3 * 60 * MIN); // app closed for 3 hours
    expect(r.sessions).toEqual([{ dayTaskId: 'task', startedAt: T0, endedAt: T0 + 25 * MIN, focusSec: 1500 }]);
    expect(r.timer!.phase).toBe('ready');
  });

  it('takes a long break after every 4th focus and then resets the cycle', () => {
    let t = startFocus('task', S, T0);
    let now = T0;
    const breaks: string[] = [];
    for (let i = 0; i < 5; i++) {
      now = upcomingAlerts(t)[0].at;
      const r = reconcile(t, now);
      breaks.push(r.timer!.phase);
      now = upcomingAlerts(r.timer!)[0].at;
      const ready = reconcile(r.timer!, now).timer!;
      t = startFocus('task', S, now, ready);
    }
    expect(breaks).toEqual(['shortBreak', 'shortBreak', 'shortBreak', 'longBreak', 'shortBreak']);
  });

  it('starts a fresh cycle when switching to another task', () => {
    const ready = { ...reconcile(startFocus('a', S, T0), T0 + 31 * MIN).timer! };
    expect(ready.focusCountInCycle).toBe(1);
    expect(startFocus('b', S, T0 + 32 * MIN, ready).focusCountInCycle).toBe(0);
  });

  it('skipping a break goes straight to ready', () => {
    const brk = reconcile(startFocus('task', S, T0), T0 + 25 * MIN).timer!;
    expect(skipBreak(brk, T0 + 26 * MIN).phase).toBe('ready');
  });

  it('schedules focus end and break end together, and nothing while paused', () => {
    const t = startFocus('task', S, T0);
    expect(upcomingAlerts(t).map((a) => [a.kind, a.at])).toEqual([
      ['focusEnd', T0 + 25 * MIN],
      ['breakEnd', T0 + 30 * MIN],
    ]);
    expect(upcomingAlerts(pause(t, T0 + MIN))).toEqual([]);
    const resumed = resume(pause(t, T0 + MIN), T0 + 3 * MIN);
    expect(upcomingAlerts(resumed)[0].at).toBe(T0 + 27 * MIN);
  });

  it('keeps the break length fixed at focus start even if settings change', () => {
    const t = startFocus('task', S, T0);
    const brk = reconcile(t, T0 + 25 * MIN).timer!;
    expect(brk.phaseLengthSec).toBe(5 * 60);
  });
});

describe('planned time cap (FR-5.13)', () => {
  const twoHours = { startMin: 9 * 60, endMin: 11 * 60 };

  it('is the task length minus focus so far, and none once under a minute is left', () => {
    expect(plannedLeftSec(twoHours, 0)).toBe(7200);
    expect(plannedLeftSec(twoHours, 7200 - 600)).toBe(600);
    expect(plannedLeftSec(twoHours, 7200 - 60)).toBe(60);
    expect(plannedLeftSec(twoHours, 7200 - 59)).toBe(0);
    expect(plannedLeftSec(twoHours, 8000)).toBe(0); // over, from time added by hand
  });

  it('runs a full focus when enough time is left', () => {
    const t = startFocus('task', S, T0, null, 7200);
    expect(t.phaseLengthSec).toBe(25 * 60);
    expect(t.usesUpTask).toBe(false);
  });

  it('cuts the last focus short to the time left, then takes the break as usual', () => {
    const t = startFocus('task', S, T0, null, 10 * 60);
    expect(t.phaseLengthSec).toBe(10 * 60);
    expect(t.usesUpTask).toBe(true);
    const r = reconcile(t, T0 + 10 * MIN);
    expect(r.sessions[0].focusSec).toBe(10 * 60);
    expect(r.timer!.phase).toBe('shortBreak');
    expect(r.timer!.usesUpTask).toBe(true);
  });

  it('marks a focus that exactly fills the time left as the last one', () => {
    expect(startFocus('task', S, T0, null, 25 * 60).usesUpTask).toBe(true);
  });

  it('refuses to start with no time left', () => {
    expect(() => startFocus('task', S, T0, null, 0)).toThrow(NoPlannedTimeLeftError);
    expect(() => startFocus('task', S, T0, null, 59)).toThrow(NoPlannedTimeLeftError);
  });
});

describe('msUntilNextSecond', () => {
  it('waits until just past the next whole second of the countdown', () => {
    expect(msUntilNextSecond(25 * 60_000)).toBe(1005); // 25:00 → 24:59 in one second
    expect(msUntilNextSecond(1_499_250)).toBe(255); // 24:59.25 shows 25:00 → 24:59 in 250 ms
    expect(msUntilNextSecond(400)).toBe(405); // 00:01 → 00:00
    expect(msUntilNextSecond(0)).toBe(0);
  });
});
