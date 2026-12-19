import { describe, expect, it } from 'vitest';
import {
  cycleOf,
  focusCountToContinue,
  msUntilNextSecond,
  pause,
  reconcile,
  remainingMs,
  resume,
  sessionsDone,
  skipBreak,
  SlotOverError,
  slotEndAt,
  slotLeftSec,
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
      t = startFocus('task', S, now, focusCountToContinue(cycleOf(ready), now));
    }
    expect(breaks).toEqual(['shortBreak', 'shortBreak', 'shortBreak', 'longBreak', 'shortBreak']);
  });

  it('leaves the cycle where it stands when the timer stops, with a break counted as over', () => {
    const focus = startFocus('a', S, T0, 2);
    expect(cycleOf(focus)).toEqual({ focusCount: 2, at: T0 }); // the focus under way doesn't count
    const brk = reconcile(focus, T0 + 25 * MIN).timer!;
    expect(cycleOf(brk)).toEqual({ focusCount: 3, at: T0 + 25 * MIN });
    expect(cycleOf(reconcile(brk, T0 + 30 * MIN).timer!).focusCount).toBe(3);
    // A long break that is cut short still ends the cycle.
    const longBrk = reconcile(startFocus('a', S, T0, 3), T0 + 25 * MIN).timer!;
    expect(longBrk.phase).toBe('longBreak');
    expect(cycleOf(longBrk).focusCount).toBe(0);
  });

  it('carries the cycle on across stops and task switches on the same day', () => {
    const ready = reconcile(startFocus('a', S, T0), T0 + 31 * MIN).timer!;
    const next = startFocus('b', S, T0 + 32 * MIN, focusCountToContinue(cycleOf(ready), T0 + 32 * MIN));
    expect(next.focusCountInCycle).toBe(1);
  });

  it('starts a new cycle on a new day', () => {
    const evening = new Date(2026, 11, 14, 21, 0).getTime();
    const cycle = { focusCount: 3, at: evening };
    expect(focusCountToContinue(cycle, evening + 2 * 60 * MIN)).toBe(3); // 23:00, same day
    expect(focusCountToContinue(cycle, new Date(2026, 11, 15, 0, 5).getTime())).toBe(0);
    expect(focusCountToContinue(null, evening)).toBe(0);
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

  it('keeps the break end alert unchanged when focus ends, so it is not rescheduled then', () => {
    // At the focus end the app may be running in the background with the screen locked, and
    // the phone can sleep mid-change: the alert set at focus start must still stand.
    for (const t of [startFocus('task', S, T0), resume(pause(startFocus('task', S, T0), T0 + MIN), T0 + 3 * MIN)]) {
      const atStart = upcomingAlerts(t)[1];
      const brk = reconcile(t, atStart.at - S.shortBreakMin * MIN + 50).timer!;
      expect(upcomingAlerts(brk)).toEqual([atStart]);
    }
  });

  it('keeps the break length fixed at focus start even if settings change', () => {
    const t = startFocus('task', S, T0);
    const brk = reconcile(t, T0 + 25 * MIN).timer!;
    expect(brk.phaseLengthSec).toBe(5 * 60);
  });
});

describe('slot end limit (FR-5.13)', () => {
  it('finds when a slot ends in local time, with 24:00 as the next midnight', () => {
    expect(slotEndAt({ date: '2026-12-12', endMin: 14 * 60 + 30 })).toBe(new Date(2026, 11, 12, 14, 30).getTime());
    expect(slotEndAt({ date: '2026-12-31', endMin: 1440 })).toBe(new Date(2027, 0, 1).getTime());
  });

  it('counts whole seconds left, and none once under a minute is left', () => {
    expect(slotLeftSec(T0 + 10 * MIN, T0)).toBe(600);
    expect(slotLeftSec(T0 + 60_000, T0)).toBe(60);
    expect(slotLeftSec(T0 + 59_999, T0)).toBe(0);
    expect(slotLeftSec(T0 - MIN, T0)).toBe(0);
  });

  it('runs a full focus when the slot has room, even before the slot starts', () => {
    const t = startFocus('task', S, T0, 0, T0 + 2 * 60 * MIN);
    expect(t.phaseLengthSec).toBe(25 * 60);
    expect(t.usesUpTask).toBe(false);
    expect(t.slotEndAt).toBe(T0 + 2 * 60 * MIN);
  });

  it('cuts the focus short at the slot end, then takes the break as usual', () => {
    const t = startFocus('task', S, T0, 0, T0 + 10 * MIN);
    expect(t.phaseLengthSec).toBe(10 * 60);
    expect(t.usesUpTask).toBe(true);
    const r = reconcile(t, T0 + 10 * MIN);
    expect(r.sessions[0].focusSec).toBe(10 * 60);
    expect(r.timer!.phase).toBe('shortBreak');
  });

  it('refuses to start once the slot is over or nearly over', () => {
    expect(() => startFocus('task', S, T0, 0, T0)).toThrow(SlotOverError);
    expect(() => startFocus('task', S, T0, 0, T0 + 59_000)).toThrow(SlotOverError);
  });

  it("doesn't let a pause carry the focus past the slot end", () => {
    // 25 min focus in a slot ending 30 min from now; paused 10 min after 5 min of focus.
    let t = startFocus('task', S, T0, 0, T0 + 30 * MIN);
    t = pause(t, T0 + 5 * MIN);
    t = resume(t, T0 + 15 * MIN);
    expect(t.phaseLengthSec).toBe(20 * 60); // 5 min done + 15 min to the slot end
    expect(t.usesUpTask).toBe(true);
    expect(upcomingAlerts(t)[0].at).toBe(T0 + 30 * MIN);
  });

  it('leaves the focus alone when the pause still fits in the slot', () => {
    let t = startFocus('task', S, T0, 0, T0 + 60 * MIN);
    t = resume(pause(t, T0 + 5 * MIN), T0 + 10 * MIN);
    expect(t.phaseLengthSec).toBe(25 * 60);
    expect(t.usesUpTask).toBe(false);
  });

  it('ends the focus at once, saving the time before the pause, when resumed after the slot ended', () => {
    let t = startFocus('task', S, T0, 0, T0 + 30 * MIN);
    t = pause(t, T0 + 8 * MIN);
    const r = reconcile(resume(t, T0 + 45 * MIN), T0 + 45 * MIN);
    expect(r.sessions).toHaveLength(1);
    expect(r.sessions[0].focusSec).toBe(8 * 60);
    expect(r.timer!.phase).toBe('shortBreak');
  });

  it('saves nothing when a focus paused at its start is resumed after the slot', () => {
    const t = pause(startFocus('task', S, T0, 0, T0 + 30 * MIN), T0);
    const r = reconcile(resume(t, T0 + 45 * MIN), T0 + 45 * MIN);
    expect(r.sessions).toHaveLength(0);
    expect(r.timer!.phase).toBe('shortBreak');
  });
});

describe('sessionsDone (FR-5.14)', () => {
  it('fills up over the cycle and empties after the long break', () => {
    const seen: number[] = [];
    let now = T0;
    let count = 0;
    for (let i = 0; i < 4; i++) {
      const focus = startFocus('task', S, now, count);
      const onBreak = reconcile(focus, now + 25 * MIN).timer!;
      const ready = skipBreak(onBreak, now + 26 * MIN);
      seen.push(...[focus, onBreak, ready].map((t) => sessionsDone(t, S.sessionsBeforeLongBreak)));
      count = cycleOf(ready).focusCount;
      now += 30 * MIN;
    }
    expect(seen).toEqual([0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 0]);
  });

  it('stays in range when the cycle is made shorter part way', () => {
    expect(sessionsDone({ phase: 'focus', focusCountInCycle: 3 }, 2)).toBe(1);
    expect(sessionsDone({ phase: 'longBreak', focusCountInCycle: 4 }, 2)).toBe(2);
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
