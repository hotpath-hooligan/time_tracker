import { describe, expect, it } from 'vitest';
import { accountedByDay } from './accounted';
import type { DayTask } from './types';

const TODAY = '2026-12-18';
const PAST = '2026-12-17';
const m = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));

let id = 0;
/** An untracked task that was done, unless `more` says otherwise. */
const task = (date: string, from: string, to: string, more: Partial<DayTask> = {}): DayTask => ({
  id: `t${++id}`,
  date,
  labelId: 'l',
  startMin: m(from),
  endMin: m(to),
  tracked: false,
  done: true,
  updatedAt: 0,
  ...more,
});

const accounted = (tasks: DayTask[], more: Partial<Parameters<typeof accountedByDay>[0]> = {}) =>
  accountedByDay({ tasks, sessions: [], today: TODAY, nowMin: m('12:00'), ...more });

describe('accountedByDay', () => {
  it('is the share of the day that is not unknown', () => {
    expect(accounted([task(PAST, '00:00', '06:00'), task(PAST, '12:00', '18:00')]).get(PAST)).toBe(0.5);
  });

  it('counts a day as full from 90%', () => {
    // 21:36 is 90% of the day.
    expect(accounted([task(PAST, '00:00', '21:36')]).get(PAST)).toBe(1);
    expect(accounted([task(PAST, '00:00', '21:30')]).get(PAST)).toBeCloseTo(0.896, 3);
  });

  it("doesn't hold changeovers under 15 minutes against the day", () => {
    expect(accounted([task(PAST, '00:00', '06:00'), task(PAST, '06:14', '12:00')]).get(PAST)).toBe(0.5);
  });

  it('counts only what was done: ticked, focused on, or being timed', () => {
    const missed = task(PAST, '00:00', '12:00', { done: undefined });
    const timed = task(PAST, '00:00', '12:00', { tracked: true, done: undefined });
    expect(accounted([missed]).has(PAST)).toBe(false);
    expect(accounted([timed]).has(PAST)).toBe(false);
    expect(accounted([timed], { sessions: [{ dayTaskId: timed.id, focusSec: 60 }] }).get(PAST)).toBe(0.5);
    expect(accounted([timed], { timedTaskId: timed.id }).get(PAST)).toBe(0.5);
  });

  it('fills today up to now, of the whole day', () => {
    expect(accounted([task(TODAY, '00:00', '06:00')]).get(TODAY)).toBe(0.25);
    expect(accounted([task(TODAY, '00:00', '18:00')]).get(TODAY)).toBe(0.5);
  });

  it('leaves out days with nothing done, and time still to come', () => {
    expect(accounted([task(TODAY, '13:00', '14:00'), task('2026-12-19', '00:00', '23:00')]).size).toBe(0);
  });
});
