import { describe, expect, it } from 'vitest';
import { busiestHours, focusByHour } from './focusHistory';

const at = (h: number, m = 0) => new Date(2026, 11, 9, h, m).getTime();
const session = (startedAt: number, endedAt: number, focusMin: number, manual?: boolean) => ({
  startedAt,
  endedAt,
  focusSec: focusMin * 60,
  manual,
});

describe('focusByHour', () => {
  it('splits a session between the hours it ran in', () => {
    const hours = focusByHour([session(at(9, 45), at(10, 15), 30), session(at(10, 30), at(11), 30)]);
    expect(hours[9]).toBeCloseTo(15);
    expect(hours[10]).toBeCloseTo(45);
    expect(hours[11]).toBe(0);
  });

  it('spreads the focus evenly when the session was paused', () => {
    const hours = focusByHour([session(at(9, 30), at(10, 30), 20)]);
    expect(hours[9]).toBeCloseTo(10);
    expect(hours[10]).toBeCloseTo(10);
  });

  it('runs past midnight', () => {
    const hours = focusByHour([session(at(23, 50), at(24, 10), 20)]);
    expect(hours[23]).toBeCloseTo(10);
    expect(hours[0]).toBeCloseTo(10);
  });

  it('leaves out time added by hand, which has no time of day', () => {
    expect(focusByHour([session(at(9), at(9), 60, true)])).toEqual(Array(24).fill(0));
  });
});

describe('busiestHours', () => {
  const day = (minutes: Record<number, number>) => Array.from({ length: 24 }, (_, h) => minutes[h] ?? 0);
  it('finds the busiest 3 hours', () => {
    expect(busiestHours(day({ 9: 30, 10: 50, 11: 40, 20: 45 }))).toEqual({ from: 9, to: 12 });
    expect(busiestHours(day({ 21: 10, 22: 20, 23: 30 }))).toEqual({ from: 21, to: 24 });
  });
  it('leaves out empty hours at its ends', () => {
    expect(busiestHours(day({ 14: 25 }))).toEqual({ from: 14, to: 15 });
  });
  it('has none without focus', () => {
    expect(busiestHours(day({}))).toBeNull();
  });
});
