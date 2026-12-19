import { describe, expect, it } from 'vitest';
import { periodOf, type PeriodUnit } from './period';
import { comparedDays, periodStats, type PeriodInput } from './periodStats';
import { SLEEP } from './systemLabels';
import type { DayTask, FocusSession } from './types';

const today = '2026-12-16'; // a Wednesday
const NOON = 720;
const task = (date: string, labelId: string, startMin: number, endMin: number, over: Partial<DayTask> = {}): DayTask => ({
  id: `${date}:${labelId}:${startMin}`,
  date,
  labelId,
  startMin,
  endMin,
  updatedAt: 1,
  ...over,
});
/** Time done without focus, as of an old untracked task. */
const done = (date: string, labelId: string, startMin: number, endMin: number) =>
  task(date, labelId, startMin, endMin, { tracked: false, done: true });
const focus = (t: DayTask, min: number): FocusSession => {
  const startedAt = new Date(`${t.date}T00:00:00`).getTime() + t.startMin * 60_000;
  return { id: t.id, dayTaskId: t.id, date: t.date, labelId: t.labelId, startedAt, endedAt: startedAt + min * 60_000, focusSec: min * 60, updatedAt: 1 };
};
const stats = (input: Partial<PeriodInput>, unit: PeriodUnit = 'week') =>
  periodStats({ period: periodOf(unit, today), today, nowMin: NOON, since: '2026-01-01', tasks: [], sessions: [], ...input });

describe('comparedDays', () => {
  it('compares a week still going with the same days of the week before', () => {
    expect(comparedDays(periodOf('week', today), '2026-01-01', today)).toEqual({
      over: { from: '2026-12-14', to: '2026-12-15' },
      before: { from: '2026-12-07', to: '2026-12-08' },
    });
  });
  it('compares a month that is over with the whole month before, whatever their lengths', () => {
    const april = comparedDays(periodOf('month', '2026-04-10'), '2026-01-01', today);
    expect(april.before).toEqual({ from: '2026-03-01', to: '2026-03-31' });
  });
  it("doesn't run past the end of a shorter month", () => {
    const march = comparedDays(periodOf('month', '2026-03-31'), '2026-01-01', '2026-03-31');
    expect(march.over).toEqual({ from: '2026-03-01', to: '2026-03-30' });
    expect(march.before).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });
  it('has nothing to compare on the first day, or when the period before was not recorded in full', () => {
    expect(comparedDays(periodOf('week', today), '2026-01-01', '2026-12-14')).toEqual({ over: null, before: null });
    expect(comparedDays(periodOf('week', today), '2026-12-09', today).before).toBeNull();
  });
});

describe('periodStats: time', () => {
  it('counts all time done, tracked or not, and the rest up to now as unknown', () => {
    const work = task('2026-12-14', 'work', 600, 720);
    const s = stats({
      tasks: [
        done('2026-12-14', 'sleep', 0, 480),
        done('2026-12-15', 'sleep', 0, 420),
        work,
        task('2026-12-15', 'work', 600, 720), // never timed: not done
        done('2026-12-16', 'lunch', 700, 760), // cut at noon, today
      ],
      sessions: [focus(work, 60)],
    });
    expect(s.labels.map((l) => [l.labelId, l.totalMin])).toEqual([
      ['sleep', 900],
      ['work', 120],
      ['lunch', 20],
    ]);
    expect(s.unknown.totalMin).toBe(1440 * 2 + NOON - 900 - 120 - 20);
  });

  it("averages over the days that are over, and says how far that is from the week before's same days", () => {
    const s = stats({
      tasks: [
        done('2026-12-07', 'sleep', 0, 400),
        done('2026-12-08', 'sleep', 0, 420),
        done('2026-12-09', 'sleep', 0, 600), // Wednesday: this week's isn't over
        done('2026-12-14', 'sleep', 0, 480),
        done('2026-12-15', 'sleep', 0, 420),
        done('2026-12-16', 'sleep', 0, 500),
      ],
    });
    expect(s.labels).toEqual([
      { labelId: 'sleep', totalMin: 1400, averageMin: 450, changeMin: 40, parts: [480, 420, 500, 0, 0, 0, 0] },
    ]);
  });

  it('counts no days from before anything was recorded', () => {
    const s = stats({ since: '2026-12-15', tasks: [done('2026-12-15', 'sleep', 0, 480)] });
    expect(s.labels[0]).toMatchObject({ labelId: 'sleep', totalMin: 480, averageMin: 480, changeMin: null });
    expect(s.unknown.totalMin).toBe(960 + NOON);
    expect(s.columns.map((c) => c.elapsedMin)).toEqual([0, 1440, NOON, 0, 0, 0, 0]);
  });

  it('leaves out a label with time only in the period before', () => {
    expect(stats({ tasks: [done('2026-12-08', 'gym', 600, 660)] }).labels).toEqual([]);
  });
});

describe('periodStats: columns', () => {
  it('places what was done at its time of day', () => {
    const { columns } = stats({ tasks: [done('2026-12-14', 'sleep', 0, 480), done('2026-12-16', 'lunch', 700, 760), done('2026-12-16', 'gym', 1080, 1140)] });
    expect(columns).toHaveLength(7);
    expect(columns[0].blocks).toEqual([{ labelId: 'sleep', startMin: 0, endMin: 480 }]);
    expect(columns[2].blocks).toEqual([{ labelId: 'lunch', startMin: 700, endMin: NOON }]);
  });

  it("stacks a year's months as an average day", () => {
    const { columns } = stats(
      { since: '2026-11-29', tasks: [done('2026-11-29', 'sleep', 0, 480), done('2026-11-30', 'sleep', 0, 360), done('2026-11-30', 'gym', 600, 720)] },
      'year',
    );
    expect(columns).toHaveLength(12);
    expect(columns[9].elapsedMin).toBe(0);
    expect(columns[10]).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
      elapsedMin: 1440,
      blocks: [
        { labelId: 'sleep', startMin: 0, endMin: 420 },
        { labelId: 'gym', startMin: 420, endMin: 480 },
      ],
    });
  });
});

describe('periodStats: focus', () => {
  it('compares focus with what was planned up to now', () => {
    const mon = task('2026-12-14', 'lld', 540, 660);
    const skipped = task('2026-12-15', 'lld', 540, 600);
    const now = task(today, 'french', 660, 780);
    const s = stats({
      tasks: [mon, skipped, now, task('2026-12-17', 'lld', 540, 660), done('2026-12-14', 'sleep', 0, 480)],
      sessions: [focus(mon, 90), focus(now, 25)],
    });
    expect(s.focus).toMatchObject({ totalMin: 115, averageMin: 45, plannedMin: 120 + 60 + 60 });
    expect(s.focus!.labels).toEqual([
      { labelId: 'lld', focusMin: 90, scheduledMin: 180 },
      { labelId: 'french', focusMin: 25, scheduledMin: 60 },
    ]);
    expect(s.focus!.parts).toEqual([90, 0, 25, 0, 0, 0, 0]);
    expect(s.focus!.hours[9]).toBeCloseTo(60);
    expect(s.focus!.hours[10]).toBeCloseTo(30);
  });

  it('leaves everyday time out, which counts as time spent without a tick (FR-2.6)', () => {
    const slept = task('2026-12-14', SLEEP.id, 0, 480);
    const s = stats({ tasks: [slept], sessions: [focus(slept, 30)] }); // focus from before it was built in
    expect(s.labels).toMatchObject([{ labelId: SLEEP.id, totalMin: 480 }]);
    expect(s.focus).toBeNull();
  });

  it('has none when nothing was tracked', () => {
    expect(stats({ tasks: [done('2026-12-14', 'sleep', 0, 480)] }).focus).toBeNull();
  });
});
