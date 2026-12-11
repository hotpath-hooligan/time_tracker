import { describe, expect, it } from 'vitest';
import { computeGoalStats } from './goalStats';
import type { Goal } from './types';

const goal: Goal = { id: 'g', labelId: 'fr', targetMin: 600, startDate: '2026-12-01', endDate: '2026-12-10', updatedAt: 1 };

// 2h of French on 6 days (12h total).
const scheduledDays = ['2026-12-01', '2026-12-02', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09'];
const tasks = scheduledDays.map((date) => ({ date, startMin: 9 * 60, endMin: 11 * 60 }));
const session = (date: string, min: number) => ({ date, focusSec: min * 60 });

describe('computeGoalStats', () => {
  it('matches the worked example in the HLD (expected 5h, 1h behind)', () => {
    // By 4 Dec, 3 scheduled days (6h) have passed. 10h * 6/12 = 5h expected.
    const s = computeGoalStats(goal, tasks, [session('2026-12-01', 120), session('2026-12-02', 120)], '2026-12-04');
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
    const s = computeGoalStats(goal, tasks, [], '2026-12-03');
    expect(s.expectedMin).toBe(200);
  });

  it("counts today's scheduled block in full (FR-9.5)", () => {
    const s = computeGoalStats(goal, tasks, [], '2026-12-01');
    expect(s.scheduledToDateMin).toBe(120);
    expect(s.scheduledTodayMin).toBe(120);
    expect(s.expectedMin).toBe(100);
  });

  it('expects nothing before the goal starts and the full target after it ends', () => {
    expect(computeGoalStats(goal, tasks, [], '2026-11-30').expectedMin).toBe(0);
    expect(computeGoalStats(goal, tasks, [], '2026-12-20').expectedMin).toBe(600);
  });

  it('falls back to calendar days when nothing is scheduled (FR-9.4)', () => {
    const s = computeGoalStats(goal, [], [], '2026-12-05');
    expect(s.nothingScheduled).toBe(true);
    expect(s.expectedMin).toBe(300); // 5 of 10 days
    expect(s.shortfallMin).toBe(600);
  });

  it('allows over-completion and ignores sessions outside the range or in the future', () => {
    const s = computeGoalStats(
      goal,
      tasks,
      [session('2026-12-01', 300), session('2026-11-30', 60), session('2026-12-09', 60)],
      '2026-12-04',
    );
    expect(s.doneMin).toBe(300);
    expect(s.aheadBehindMin).toBe(0);
  });

  it('reports a shortfall when the plan cannot reach the target (FR-9.3)', () => {
    const s = computeGoalStats({ ...goal, targetMin: 900 }, tasks, [], '2026-12-01');
    expect(s.projectedMin).toBe(720); // today's 2h + 10h after today
    expect(s.shortfallMin).toBe(180);
  });

  it("counts the unfinished part of today's block in the projection", () => {
    // Plan is exactly 12h. 25m done today out of a 2h block: no shortfall.
    const s = computeGoalStats({ ...goal, targetMin: 720 }, tasks, [session('2026-12-01', 25)], '2026-12-01');
    expect(s.todayRemainingMin).toBe(95);
    expect(s.projectedMin).toBe(720);
    expect(s.shortfallMin).toBe(0);
    // Over-completing today doesn't make today's remaining negative.
    const over = computeGoalStats(goal, tasks, [session('2026-12-01', 180)], '2026-12-01');
    expect(over.todayRemainingMin).toBe(0);
  });
});
