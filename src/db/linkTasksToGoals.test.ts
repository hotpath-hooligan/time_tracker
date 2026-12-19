import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { SLEEP } from '../domain/systemLabels';
import type { DayTask, Goal } from '../domain/types';
import { linkTasksToGoals } from './linkTasksToGoals';
import { TimeTrackerDB } from './schema';

let db: TimeTrackerDB;

beforeEach(() => {
  db = new TimeTrackerDB(`test-${crypto.randomUUID()}`);
});

const task = (id: string, date: string, labelId: string, extra: Partial<DayTask> = {}): DayTask => ({
  id,
  date,
  labelId,
  startMin: 0,
  endMin: 60,
  updatedAt: 1,
  ...extra,
});
/** A goal as stored while its labels decided which tasks counted. */
const oldGoal = (id: string, labelId: string, extra: Partial<Goal> = {}): Goal => ({
  id,
  labelId,
  startDate: '2026-12-01',
  endDate: '2026-12-31',
  updatedAt: 1,
  ...extra,
});
const goalIds = async () => Object.fromEntries((await db.dayTasks.toArray()).map((t) => [t.id, t.goalId]));

describe('linkTasksToGoals (FR-8.3)', () => {
  it('links the tasks each goal counted, by any of its labels, within its dates', async () => {
    await db.goals.put(oldGoal('g', 'fr', { otherLabelIds: ['books', SLEEP.id] }));
    await db.dayTasks.bulkPut([
      task('first', '2026-12-01', 'fr'),
      task('last', '2026-12-31', 'books'),
      task('before', '2026-11-30', 'fr'),
      task('after', '2027-01-01', 'fr'),
      task('other', '2026-12-10', 'gym'),
      task('sleep', '2026-12-10', SLEEP.id),
      task('taken', '2026-12-10', 'fr', { goalId: 'mine' }),
    ]);
    await linkTasksToGoals(db);
    expect(await goalIds()).toEqual({
      first: 'g',
      last: 'g',
      before: undefined,
      after: undefined,
      other: undefined,
      sleep: undefined,
      taken: 'mine',
    });
    expect(await db.goals.get('g')).toMatchObject({ tasksLinked: true });
    const pending = (await db.pendingChanges.toArray()).map((p) => `${p.kind}/${p.id}`).sort();
    expect(pending).toEqual(['dayTask/first', 'dayTask/last', 'goal/g']);
  });

  it('gives a completed goal the days up to its end, and the next goal the rest', async () => {
    await db.goals.bulkPut([oldGoal('a-next', 'fr'), oldGoal('b-done', 'fr', { completedOn: '2026-12-10' })]);
    await db.dayTasks.bulkPut([task('d9', '2026-12-09', 'fr'), task('d10', '2026-12-10', 'fr'), task('d11', '2026-12-11', 'fr')]);
    await linkTasksToGoals(db);
    expect(await goalIds()).toEqual({ d9: 'b-done', d10: 'b-done', d11: 'a-next' });
  });

  it('runs once for a goal, so a task taken off it stays off', async () => {
    await db.goals.put(oldGoal('g', 'fr'));
    await linkTasksToGoals(db);
    await db.pendingChanges.clear();
    await db.dayTasks.put(task('new', '2026-12-10', 'fr'));
    await linkTasksToGoals(db);
    expect(await goalIds()).toEqual({ new: undefined });
    expect(await db.pendingChanges.count()).toBe(0);
  });
});
