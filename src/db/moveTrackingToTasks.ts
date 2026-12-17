import type { DayTask, Label, RoutineTask } from '../domain/types';
import type { TimeTrackerDB } from './schema';
import { putTracked } from './tracking';

/** Labels used to carry a Track time setting, which tasks without their own followed. */
type OldLabel = Label & { tracked?: boolean };

/**
 * Tracking is now set on each task only (FR-2.6). This writes an untracked label's setting onto
 * its tasks that had none, then removes the setting from every label. Tasks with focus recorded
 * stay tracked, so that time doesn't disappear.
 *
 * Runs when an account opens and after each sync, so data from a device that hasn't updated yet
 * is moved too. It does nothing once no label has the setting. Remove when every device has updated.
 */
export async function moveTrackingToTasks(db: TimeTrackerDB): Promise<void> {
  const tables = [db.labels, db.routineTasks, db.dayTasks, db.focusSessions, db.pendingChanges, db.tombstones];
  await db.transaction('rw', tables, async () => {
    const labels = (await db.labels.toArray()) as OldLabel[];
    const withSetting = labels.filter((l) => l.tracked !== undefined);
    if (withSetting.length === 0) return;

    const untracked = new Set(withSetting.filter((l) => l.tracked === false).map((l) => l.id));
    const followsUntracked = (t: RoutineTask | DayTask) => untracked.has(t.labelId) && t.tracked === undefined;
    const routineTasks = await db.routineTasks.filter(followsUntracked).toArray();
    const dayTasks = await db.dayTasks.filter(followsUntracked).toArray();
    const sessions = await db.focusSessions.where('dayTaskId').anyOf(dayTasks.map((t) => t.id)).toArray();
    const withFocus = new Set(sessions.map((s) => s.dayTaskId));

    await putTracked<RoutineTask>(db, 'routineTask', routineTasks.map((t) => ({ ...t, tracked: false })));
    await putTracked<DayTask>(
      db,
      'dayTask',
      dayTasks.filter((t) => !withFocus.has(t.id)).map((t) => ({ ...t, tracked: false })),
    );
    await putTracked<Label>(db, 'label', withSetting.map(({ tracked: _tracked, ...label }) => label));
  });
}
