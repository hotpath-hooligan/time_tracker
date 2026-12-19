import { goalLabelIds } from '../domain/goals';
import { isSystemLabel } from '../domain/systemLabels';
import type { DayTask, Goal } from '../domain/types';
import type { TimeTrackerDB } from './schema';
import { putTracked } from './tracking';

/** Finished goals first, so each keeps the days up to its end and the one after it has the rest. */
const inOrder = (a: Goal, b: Goal) =>
  (a.completedOn ?? '9999').localeCompare(b.completedOn ?? '9999') ||
  a.startDate.localeCompare(b.startDate) ||
  a.id.localeCompare(b.id);

/**
 * A goal used to count the time on its labels between its dates. Its tasks now say they're for it (FR-8.3),
 * so this puts the id of each goal from before on the tasks it counted, once, and its progress stays the
 * same. The order is fixed, so two devices doing it apart agree.
 *
 * Runs when an account opens and after each sync, for goals from a device that hasn't updated yet. It
 * does nothing once every goal has been done. Remove when every device has updated.
 */
export async function linkTasksToGoals(db: TimeTrackerDB): Promise<void> {
  await db.transaction('rw', [db.goals, db.dayTasks, db.pendingChanges, db.tombstones], async () => {
    const goals = (await db.goals.toArray()).filter((g) => !g.tasksLinked).sort(inOrder);
    for (const goal of goals) {
      const { startDate, endDate, completedOn } = goal;
      const lastDay = completedOn !== undefined && completedOn < endDate ? completedOn : endDate;
      for (const labelId of goalLabelIds(goal).filter((id) => !isSystemLabel(id))) {
        const tasks = await db.dayTasks
          .where('[labelId+date]')
          .between([labelId, startDate], [labelId, lastDay], true, true)
          .filter((t) => t.goalId === undefined)
          .toArray();
        await putTracked<DayTask>(db, 'dayTask', tasks.map((t) => ({ ...t, goalId: goal.id })));
      }
    }
    await putTracked<Goal>(db, 'goal', goals.map((g) => ({ ...g, tasksLinked: true })));
  });
}
