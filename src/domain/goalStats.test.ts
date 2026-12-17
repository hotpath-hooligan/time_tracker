import { describe, expect, it } from 'vitest';
import { computeGoalStats } from './goalStats';
import type { Goal } from './types';

const goal: Goal = { id: 'g', labelId: 'fr', targetMin: 600, startDate: '2026-12-01', endDate: '2026-12-10', updatedAt: 1 };

// 2h of French on 6 days (12h total).
const scheduledDays = ['2026-12-01', '2026-12-02', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09'];
const tasks = scheduledDays.map((date) => ({ date, startMin: 9 * 60, endMin: 11 * 60 }));
const session = (date: string, min: number) => ({ date, focusSec: min * 60 });
/** End of the day: all of today's blocks are over. */
const END = 1440;

describe('computeGoalStats', () => {
  it('matches the worked example in the HLD (expected 5h, 1h behind)', () => {
    // By 4 Dec, 3 scheduled days (6h) have passed. 10h * 6/12 = 5h expected.
    const s = computeGoalStats(goal, tasks, [session('2026-12-01', 120), session('2026-12-02', 120)], '2026-12-04', END);
    expect(s.scheduledToDateMin).toBe(360);
    expect(s.scheduledTotalMin).toBe(720);
    expect(s.expectedMin).toBe(300);
    expect(s.doneMin).toBe(240);
    expect(s.aheadBehindMin).toBe(-60);
    expect(s.plannedRemainingMin).toBe(360); // 7, 8, 9 Dec
    expect(s.todayRemainingMin).toBe(120); // 4 Dec's block, not started yet
    expect(s.projectedMin).toBe(720); // 4h done + 2h today + 6h later
    expect(s.shortfallMin).toBe(0);
    expect(s.nothingScheduled).toBe(false);
  });

  it('does not count unscheduled days against the user', () => {
    // 3 Dec has no French. Expected stays at 2 days' worth (4h of 12h).
    const s = computeGoalStats(goal, tasks, [], '2026-12-03', END);
    expect(s.expectedMin).toBe(200);
  });

  it("counts today's block only once it has ended (FR-9.5)", () => {
    // 1 Dec has a 09:00-11:00 block. Before it ends, nothing is expected yet: no false "behind".
    const morning = computeGoalStats(goal, tasks, [], '2026-12-01', 8 * 60);
    expect(morning.scheduledToDateMin).toBe(0);
    expect(morning.expectedMin).toBe(0);
    expect(morning.aheadBehindMin).toBe(0);
    const during = computeGoalStats(goal, tasks, [], '2026-12-01', 10 * 60);
    expect(during.expectedMin).toBe(0);
    // Skipped: once it ends, the 2h counts and the user is behind.
    const after = computeGoalStats(goal, tasks, [], '2026-12-01', 11 * 60);
    expect(after.scheduledToDateMin).toBe(120);
    expect(after.expectedMin).toBe(100);
    expect(after.aheadBehindMin).toBe(-100);
  });

  it('expects nothing before the goal starts and the full target after it ends', () => {
    expect(computeGoalStats(goal, tasks, [], '2026-11-30', END).expectedMin).toBe(0);
    expect(computeGoalStats(goal, tasks, [], '2026-12-20', END).expectedMin).toBe(600);
  });

  it('falls back to calendar days when nothing is scheduled (FR-9.4)', () => {
    const s = computeGoalStats(goal, [], [], '2026-12-05', END);
    expect(s.nothingScheduled).toBe(true);
    expect(s.expectedMin).toBe(240); // 4 full days of 10
    expect(s.shortfallMin).toBe(600);
  });

  it('allows over-completion and ignores sessions outside the range or in the future', () => {
    const s = computeGoalStats(
      goal,
      tasks,
      [session('2026-12-01', 300), session('2026-11-30', 60), session('2026-12-09', 60)],
      '2026-12-04',
      END,
    );
    expect(s.doneMin).toBe(300);
    expect(s.aheadBehindMin).toBe(0);
  });

  it('reports a shortfall when the plan cannot reach the target (FR-9.3)', () => {
    const s = computeGoalStats({ ...goal, targetMin: 900 }, tasks, [], '2026-12-01', END);
    expect(s.projectedMin).toBe(720); // today's 2h + 10h after today
    expect(s.shortfallMin).toBe(180);
  });

  it("counts the unfinished part of today's block in the projection", () => {
    // Plan is exactly 12h. 25m done today out of a 2h block: no shortfall.
    const s = computeGoalStats({ ...goal, targetMin: 720 }, tasks, [session('2026-12-01', 25)], '2026-12-01', END);
    expect(s.todayRemainingMin).toBe(95);
    expect(s.projectedMin).toBe(720);
    expect(s.shortfallMin).toBe(0);
    // Over-completing today doesn't make today's remaining negative.
    const over = computeGoalStats(goal, tasks, [session('2026-12-01', 180)], '2026-12-01', END);
    expect(over.todayRemainingMin).toBe(0);
  });

  it('leaves today out of the calendar fallback until it is over (FR-9.4)', () => {
    // 10-day goal, nothing scheduled. All of the first day: nothing expected yet, so no false "behind".
    for (const nowMin of [0, 164, 12 * 60, END - 1]) {
      expect(computeGoalStats(goal, [], [], '2026-12-01', nowMin).aheadBehindMin).toBe(0);
    }
    // From the next day, the first day's share is expected.
    expect(computeGoalStats(goal, [], [], '2026-12-02', 0).aheadBehindMin).toBe(-60);
    // Time focused today counts as ahead.
    expect(computeGoalStats(goal, [], [session('2026-12-01', 30)], '2026-12-01', 12 * 60).aheadBehindMin).toBe(30);
    // The last day's share is expected only after the end.
    expect(computeGoalStats(goal, [], [], '2026-12-10', 12 * 60).expectedMin).toBe(540);
    expect(computeGoalStats(goal, [], [], '2026-12-11', 0).expectedMin).toBe(600);
  });

  describe('extra time a day to close a shortfall (FR-9.3)', () => {
    // 50h goal, 8 Dec to 1 Jan, X planned 1h30m every day (37.5h), 2h done on each of 8-10 Dec.
    const big: Goal = { ...goal, targetMin: 3000, startDate: '2026-12-08', endDate: '2027-01-01' };
    const everyDay = Array.from({ length: 25 }, (_, i) => ({
      date: new Date(Date.UTC(2026, 11, 8 + i)).toISOString().slice(0, 10),
      startMin: 9 * 60,
      endMin: 10 * 60 + 30,
    }));
    const threeDays = ['2026-12-08', '2026-12-09', '2026-12-10'].map((d) => session(d, 120));

    it('spreads the shortfall over the planned days left, today included until its block is done', () => {
      const morning = computeGoalStats(big, everyDay, threeDays, '2026-12-11', 8 * 60);
      expect(morning.projectedMin).toBe(360 + 90 + 21 * 90); // 6h + today's 1h30m + 31h30m = 39h
      expect(morning.shortfallMin).toBe(660); // 11h
      expect(morning.daysLeft).toBe(22); // 11 Dec to 1 Jan
      expect(morning.extraPerDayMin).toBe(30);

      const evening = computeGoalStats(big, everyDay, [...threeDays, session('2026-12-11', 90)], '2026-12-11', 20 * 60);
      expect(evening.shortfallMin).toBe(660);
      expect(evening.daysLeft).toBe(21); // today's block is done
      expect(evening.extraPerDayMin).toBeCloseTo(31.43, 2);
    });

    it('is 0 when the plan reaches the target', () => {
      const enough = computeGoalStats({ ...big, targetMin: 2000 }, everyDay, threeDays, '2026-12-11', 8 * 60);
      expect(enough.shortfallMin).toBe(0);
      expect(enough.extraPerDayMin).toBe(0);
    });

    it('uses calendar days when nothing is planned, and none after the end', () => {
      const s = computeGoalStats(goal, [], [session('2026-12-01', 60)], '2026-12-06', END);
      expect(s.daysLeft).toBe(5); // 6 to 10 Dec
      expect(s.extraPerDayMin).toBe(108); // 9h short / 5 days
      const ended = computeGoalStats(goal, tasks, [], '2026-12-11', END);
      expect(ended.daysLeft).toBe(0);
      expect(ended.extraPerDayMin).toBe(0);
    });
  });
});
