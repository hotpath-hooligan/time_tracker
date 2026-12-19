import { describe, expect, it } from 'vitest';
import { combinedStreakDays, labelRecords, nextMilestoneMin } from './labelRecords';
import { SLEEP } from './systemLabels';
import type { DayTask } from './types';

const today = '2026-12-16'; // a Wednesday
const task = (date: string, startMin: number, endMin: number, over: Partial<DayTask> = {}): DayTask => ({
  id: `${date}:${startMin}`,
  date,
  labelId: 'french',
  startMin,
  endMin,
  updatedAt: 1,
  ...over,
});
/** A task that was focused on for all of its time: `records` gives it a session. */
const done = (date: string, startMin = 60, endMin = 120, over: Partial<DayTask> = {}) =>
  task(date, startMin, endMin, { id: `done:${date}:${startMin}`, ...over });
/** An old untracked task that was ticked (FR-2.7). */
const untracked = (date: string, over: Partial<DayTask> = {}) => task(date, 800, 860, { tracked: false, done: true, ...over });
const records = (tasks: DayTask[], { sessions = [], ...over }: Partial<Parameters<typeof labelRecords>[0]> = {}) => {
  const focused = tasks.filter((t) => t.id.startsWith('done:')).map((t) => ({ dayTaskId: t.id, focusSec: (t.endMin - t.startMin) * 60 }));
  return labelRecords({ tasks, sessions: [...focused, ...sessions], today, ...over });
};
const french = (...args: Parameters<typeof records>) => records(...args).get('french');

describe('labelRecords: streak', () => {
  it('counts the days done, over days with nothing planned', () => {
    expect(french([done('2026-12-15'), done('2026-12-11'), done('2026-12-10')])?.streakDays).toBe(3);
  });
  it('ends at a day it was planned but not done', () => {
    const missed = task('2026-12-13', 60, 120);
    expect(french([done('2026-12-12'), missed, done('2026-12-14'), done('2026-12-15')])?.streakDays).toBe(2);
    expect(french([done('2026-12-12'), missed])?.streakDays).toBe(0);
  });
  it('counts a day once, however many times it was planned, if any of it was done', () => {
    expect(french([done('2026-12-15'), task('2026-12-15', 300, 360), done('2026-12-15', 400, 460)])?.streakDays).toBe(1);
  });
  it('waits for today to be over, and counts it once it is done', () => {
    const now = task(today, 600, 660);
    const before = [done('2026-12-14'), done('2026-12-15')];
    expect(french([...before, now])?.streakDays).toBe(2);
    expect(french([...before, now], { timedTaskId: now.id })?.streakDays).toBe(3);
    expect(french([...before, now], { sessions: [{ dayTaskId: now.id, focusSec: 60 }] })?.streakDays).toBe(3);
  });
  it('takes no notice of days to come', () => {
    expect(french([done('2026-12-15'), task('2026-12-17', 60, 120)])?.streakDays).toBe(1);
    expect(records([task('2026-12-17', 60, 120)]).size).toBe(0);
  });
  it('keeps labels apart', () => {
    const gym = { labelId: 'gym' };
    const r = records([done('2026-12-14'), done('2026-12-14', 200, 260, gym), done('2026-12-15'), task('2026-12-15', 300, 360, gym)]);
    expect(r.get('french')?.streakDays).toBe(2);
    expect(r.get('gym')?.streakDays).toBe(0);
  });
});

describe('combinedStreakDays', () => {
  const gym = { labelId: 'gym' };
  const streak = (tasks: DayTask[]) =>
    combinedStreakDays({ tasks, sessions: tasks.filter((t) => t.id.startsWith('done:')).map((t) => ({ dayTaskId: t.id, focusSec: 60 })), today });

  it('counts a day any of the labels was done', () => {
    expect(streak([done('2026-12-14'), task('2026-12-14', 200, 260, gym), done('2026-12-15', 60, 120, gym)])).toBe(2);
  });
  it('ends at a day one was planned and none was done', () => {
    expect(streak([done('2026-12-13'), task('2026-12-14', 200, 260, gym), done('2026-12-15')])).toBe(1);
    expect(streak([done('2026-12-13'), task('2026-12-14', 200, 260, gym)])).toBe(0);
  });
  it('takes no notice of everyday labels', () => {
    expect(streak([done('2026-12-14'), task('2026-12-15', 60, 120, { labelId: SLEEP.id })])).toBe(1);
    expect(streak([])).toBe(0);
  });
});

describe('labelRecords: which labels', () => {
  it('leaves out everyday labels (FR-2.6), and labels that never had focus, such as an old lunch', () => {
    const slept = done('2026-12-15', 0, 400, { labelId: SLEEP.id });
    const lunch = { labelId: 'lunch' };
    const r = records([done('2026-12-15'), slept, untracked('2026-12-14', lunch), task('2026-12-13', 800, 860, lunch)]);
    expect([...r.keys()]).toEqual(['french']);
  });
  it('counts old untracked time of a label that has focus too', () => {
    const r = french([done('2026-12-14'), untracked('2026-12-15', { donePct: 50 })]);
    expect(r).toMatchObject({ streakDays: 2, totalMin: 60 + 30 });
  });
});

describe('labelRecords: time', () => {
  it('adds up what was done, not the whole of what was planned', () => {
    const half = task('2026-12-14', 60, 180);
    const r = french([half, task('2026-12-15', 60, 120), done(today, 900, 930)], {
      sessions: [{ dayTaskId: half.id, focusSec: 1800 }, { dayTaskId: half.id, focusSec: 1800 }],
    });
    expect(r?.totalMin).toBe(60 + 30);
  });
});

describe('labelRecords: best week', () => {
  const week = (monday: string, min: number) => done(monday, 0, min);

  it('is the longest week, once it beats one before it', () => {
    expect(french([week('2026-11-30', 60)])?.bestWeek).toBeNull();
    expect(french([week('2026-11-30', 60), week('2026-12-07', 60)])?.bestWeek).toBeNull();
    expect(french([week('2026-11-30', 60), week('2026-12-07', 90)])?.bestWeek).toBe('2026-12-07');
  });
  it('stays until a later week beats it, with that week still going or not', () => {
    const before = [week('2026-11-23', 60), week('2026-11-30', 120), week('2026-12-07', 90)];
    expect(french(before)?.bestWeek).toBe('2026-11-30');
    expect(french([...before, week('2026-12-14', 120)])?.bestWeek).toBe('2026-11-30');
    expect(french([...before, week('2026-12-14', 120), done(today, 0, 10)])?.bestWeek).toBe('2026-12-14');
  });
  it('adds up the days of a week, Monday to Sunday', () => {
    const r = french([week('2026-12-06', 100), week('2026-12-07', 60), done('2026-12-13', 0, 60)]);
    expect(r?.bestWeek).toBe('2026-12-07');
  });
});

describe('nextMilestoneMin', () => {
  it('climbs 10, 25, 50, 100, 250 and so on, in hours', () => {
    const next = (hours: number) => nextMilestoneMin(hours * 60) / 60;
    expect([0, 9.9, 10, 47, 50, 100, 499, 500, 1000, 3000].map(next)).toEqual([10, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000]);
  });
});
