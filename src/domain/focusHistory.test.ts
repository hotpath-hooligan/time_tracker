import { describe, expect, it } from 'vitest';
import { dailyFocus, focusSummary, shiftDate, summaryStart, trailingAverage } from './focusHistory';

const session = (date: string, min: number) => ({ date, focusSec: min * 60 });

describe('dailyFocus', () => {
  it('adds up sessions per day and fills days without focus with 0', () => {
    const days = dailyFocus([session('2026-12-01', 25), session('2026-12-01', 50), session('2026-12-03', 30)], '2026-12-01', '2026-12-04');
    expect(days).toEqual([
      { date: '2026-12-01', focusMin: 75 },
      { date: '2026-12-02', focusMin: 0 },
      { date: '2026-12-03', focusMin: 30 },
      { date: '2026-12-04', focusMin: 0 },
    ]);
  });

  it('crosses month and year ends', () => {
    expect(dailyFocus([], '2026-12-30', '2027-01-02').map((d) => d.date)).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
  });
});

describe('trailingAverage', () => {
  it('averages each day with the days before it once a full window exists', () => {
    const days = [10, 20, 30, 40].map((focusMin, i) => ({ date: shiftDate('2026-12-01', i), focusMin }));
    expect(trailingAverage(days, 3)).toEqual([null, null, 20, 30]);
  });
});

describe('focusSummary', () => {
  // Friday 11 Dec 2026. This week started Monday 7 Dec; last week was 30 Nov to 6 Dec.
  const today = '2026-12-11';

  it('needs sessions from the earlier of last Monday-week and a week ago', () => {
    expect(summaryStart(today)).toBe('2026-11-30');
    // On a Monday, a week ago is the same as last week's Monday.
    expect(summaryStart('2026-12-07')).toBe('2026-11-30');
  });

  it('reports today, yesterday, this week, last week and the 7-day average', () => {
    const s = focusSummary(
      [
        session('2026-11-30', 60), // last week (Mon)
        session('2026-12-06', 120), // last week (Sun)
        session('2026-12-07', 240), // this week (Mon)
        session('2026-12-10', 270), // yesterday
        session('2026-12-11', 150), // today
        session('2026-12-11', 30),
      ],
      today,
    );
    expect(s.todayMin).toBe(180);
    expect(s.yesterdayMin).toBe(270);
    expect(s.thisWeekMin).toBe(240 + 270 + 180);
    expect(s.lastWeekMin).toBe(180);
    // 4 to 10 Dec: 120 + 240 + 270 = 630 over 7 days. Today isn't included.
    expect(s.average7Min).toBe(90);
  });
});
