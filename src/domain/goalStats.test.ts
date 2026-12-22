import { describe, expect, it } from 'vitest';
import { computeGoalStats, goalTargetMin } from './goalStats';
import type { Goal } from './types';

const goal: Goal = { id: 'g', labelId: 'fr', startDate: '2026-12-01', endDate: '2026-12-10', updatedAt: 1 };

// 2h of French on 6 days (12h total).
const scheduledDays = ['2026-12-01', '2026-12-02', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09'];
const tasks = scheduledDays.map((date) => ({ date, startMin: 9 * 60, endMin: 11 * 60 }));
const session = (date: string, min: number) => ({ date, focusSec: min * 60 });
/** End of the day: all of today's blocks are over. */
const END = 1440;

describe('computeGoalStats', () => {
  it('matches the worked example in the HLD (expected 5h, 1h behind)', () => {
    // By 4 Dec, 3 scheduled days (6h) have passed. 10h * 6/12 = 5h expected.
    const s = computeGoalStats(goal, 600, tasks, [session('2026-12-01', 120), session('2026-12-02', 120)], '2026-12-04', END);
    expect(s.scheduledToDateMin).toBe(360);
    expect(s.scheduledTotalMin).toBe(720);
    expect(s.expectedMin).toBe(300);
    expect(s.doneMin).toBe(240);
    expect(s.aheadBehindMin).toBe(-60);
    expect(s.nothingScheduled).toBe(false);
  });

  it('does not count unscheduled days against the user', () => {
    // 3 Dec has no French. Expected stays at 2 days' worth (4h of 12h).
    const s = computeGoalStats(goal, 600, tasks, [], '2026-12-03', END);
    expect(s.expectedMin).toBe(200);
  });

  it("counts today's block only once it has ended (FR-9.5)", () => {
    // 1 Dec has a 09:00-11:00 block. Before it ends, nothing is expected yet: no false "behind".
    const morning = computeGoalStats(goal, 600, tasks, [], '2026-12-01', 8 * 60);
    expect(morning.scheduledToDateMin).toBe(0);
    expect(morning.expectedMin).toBe(0);
    expect(morning.aheadBehindMin).toBe(0);
    const during = computeGoalStats(goal, 600, tasks, [], '2026-12-01', 10 * 60);
    expect(during.expectedMin).toBe(0);
    // Skipped: once it ends, the 2h counts and the user is behind.
    const after = computeGoalStats(goal, 600, tasks, [], '2026-12-01', 11 * 60);
    expect(after.scheduledToDateMin).toBe(120);
    expect(after.expectedMin).toBe(100);
    expect(after.aheadBehindMin).toBe(-100);
  });

  it('expects nothing before the goal starts and the full target after it ends', () => {
    expect(computeGoalStats(goal, 600, tasks, [], '2026-11-30', END).expectedMin).toBe(0);
    expect(computeGoalStats(goal, 600, tasks, [], '2026-12-20', END).expectedMin).toBe(600);
  });

  it('falls back to calendar days when nothing is scheduled (FR-9.4)', () => {
    const s = computeGoalStats(goal, 600, [], [], '2026-12-05', END);
    expect(s.nothingScheduled).toBe(true);
    expect(s.expectedMin).toBe(240); // 4 full days of 10
  });

  it('allows over-completion and ignores sessions outside the range or in the future', () => {
    const s = computeGoalStats(
      goal,
      600,
      tasks,
      [session('2026-12-01', 300), session('2026-11-30', 60), session('2026-12-09', 60)],
      '2026-12-04',
      END,
    );
    expect(s.doneMin).toBe(300);
    expect(s.aheadBehindMin).toBe(0);
  });

  it('leaves today out of the calendar fallback until it is over (FR-9.4)', () => {
    // 10-day goal, nothing scheduled. All of the first day: nothing expected yet, so no false "behind".
    for (const nowMin of [0, 164, 12 * 60, END - 1]) {
      expect(computeGoalStats(goal, 600, [], [], '2026-12-01', nowMin).aheadBehindMin).toBe(0);
    }
    // From the next day, the first day's share is expected.
    expect(computeGoalStats(goal, 600, [], [], '2026-12-02', 0).aheadBehindMin).toBe(-60);
    // Time focused today counts as ahead.
    expect(computeGoalStats(goal, 600, [], [session('2026-12-01', 30)], '2026-12-01', 12 * 60).aheadBehindMin).toBe(30);
    // The last day's share is expected only after the end.
    expect(computeGoalStats(goal, 600, [], [], '2026-12-10', 12 * 60).expectedMin).toBe(540);
    expect(computeGoalStats(goal, 600, [], [], '2026-12-11', 0).expectedMin).toBe(600);
  });

  it('stops counting after the day the goal was completed (FR-8.6)', () => {
    const done = { ...goal, completedOn: '2026-12-02' };
    const sessions = [session('2026-12-01', 60), session('2026-12-02', 60), session('2026-12-03', 60)];
    expect(computeGoalStats(done, 600, tasks, sessions, '2026-12-05', END).doneMin).toBe(120);
    // Completed after its last day: the dates still limit what counts.
    const late = { ...goal, completedOn: '2026-12-15' };
    expect(computeGoalStats(late, 600, tasks, [...sessions, session('2026-12-12', 60)], '2026-12-20', END).doneMin).toBe(180);
  });
});

describe('goalTargetMin (FR-8.2)', () => {
  it('is the total of the checklist', () => {
    expect(goalTargetMin({}, [{ durationMin: 90 }, { durationMin: 30 }])).toBe(120);
    expect(goalTargetMin({}, [])).toBe(0);
  });

  it("keeps an older goal's own target until every item has hours", () => {
    const old = { targetMin: 600 };
    expect(goalTargetMin(old, [])).toBe(600);
    expect(goalTargetMin(old, [{ durationMin: 90 }, {}])).toBe(600);
    expect(goalTargetMin(old, [{ durationMin: 90 }, { durationMin: 30 }])).toBe(120);
  });

  it("counts an objective's sub-objectives in place of its own hours", () => {
    const items = [
      { id: 'a', durationMin: 600 },
      { id: 'b', parentId: 'a', durationMin: 90 },
      { id: 'c', parentId: 'a', durationMin: 30 },
      { id: 'd', durationMin: 60 },
    ];
    expect(goalTargetMin({}, items)).toBe(180);
  });

  it('counts what it can when a new goal has an item without hours', () => {
    expect(goalTargetMin({}, [{ durationMin: 90 }, {}])).toBe(90);
  });
});
