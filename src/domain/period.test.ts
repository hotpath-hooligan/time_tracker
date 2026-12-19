import { describe, expect, it } from 'vitest';
import { periodName, periodOf, periodParts, shiftPeriod } from './period';

const today = '2026-12-19'; // a Saturday

describe('periodOf', () => {
  it('finds the week (from Monday), month or year a date is in', () => {
    expect(periodOf('week', today)).toEqual({ unit: 'week', from: '2026-12-14', to: '2026-12-20' });
    expect(periodOf('week', '2026-12-20').from).toBe('2026-12-14');
    expect(periodOf('month', '2028-02-10')).toEqual({ unit: 'month', from: '2028-02-01', to: '2028-02-29' });
    expect(periodOf('year', today)).toEqual({ unit: 'year', from: '2026-01-01', to: '2026-12-31' });
  });
});

describe('shiftPeriod', () => {
  it('moves by whole periods, across years', () => {
    expect(shiftPeriod(periodOf('week', '2027-01-01'), -1).from).toBe('2026-12-21');
    expect(shiftPeriod(periodOf('month', '2026-12-31'), 1)).toEqual({ unit: 'month', from: '2027-01-01', to: '2027-01-31' });
    expect(shiftPeriod(periodOf('year', today), -1).to).toBe('2025-12-31');
  });
});

describe('periodName', () => {
  const name = (unit: 'week' | 'month' | 'year', date: string) => periodName(periodOf(unit, date), today);
  it('names weeks by how near they are, then by their dates', () => {
    expect(name('week', today)).toBe('This week');
    expect(name('week', '2026-12-13')).toBe('Last week');
    expect(name('week', '2026-12-02')).toBe('30 Nov – 6 Dec');
    expect(name('week', '2026-11-18')).toBe('16–22 Nov');
    expect(name('week', '2025-11-18')).toBe('17–23 Nov 2025');
  });
  it('names months and years', () => {
    expect(name('month', today)).toBe('December');
    expect(name('month', '2025-12-01')).toBe('December 2025');
    expect(name('year', today)).toBe('2026');
  });
});

describe('periodParts', () => {
  it('gives the days of a week or month, and the months of a year', () => {
    expect(periodParts(periodOf('week', today)).map((p) => p.from)).toHaveLength(7);
    expect(periodParts(periodOf('month', today))).toHaveLength(31);
    const months = periodParts(periodOf('year', today));
    expect(months).toHaveLength(12);
    expect(months[1]).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });
});
