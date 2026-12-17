import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DayTask, RoutineTask } from '../domain/types';
import { moveTrackingToTasks } from './moveTrackingToTasks';
import { TimeTrackerDB } from './schema';

let db: TimeTrackerDB;

beforeEach(() => {
  db = new TimeTrackerDB(`test-${crypto.randomUUID()}`);
});

const routineTask = (id: string, labelId: string, extra: Partial<RoutineTask> = {}): RoutineTask => ({
  id,
  routineId: 'default',
  labelId,
  startMin: 0,
  endMin: 60,
  updatedAt: 1,
  ...extra,
});

const dayTask = (id: string, labelId: string, extra: Partial<DayTask> = {}): DayTask => ({
  id,
  date: '2026-12-10',
  labelId,
  startMin: 0,
  endMin: 60,
  sourceRoutineTaskId: null,
  updatedAt: 1,
  ...extra,
});

/** Data as the app stored it while labels carried the Track time setting. */
async function seedOldData() {
  await db.labels.bulkPut([
    { id: 'lbl:lunch', name: 'lunch', color: '#000', updatedAt: 1, tracked: false },
    { id: 'lbl:study', name: 'study', color: '#000', updatedAt: 1, tracked: true },
    { id: 'lbl:old', name: 'old', color: '#000', updatedAt: 1 },
  ] as never[]);
  await db.routineTasks.bulkPut([
    routineTask('r-lunch', 'lbl:lunch'),
    routineTask('r-lunch-on', 'lbl:lunch', { tracked: true }),
    routineTask('r-study', 'lbl:study'),
  ]);
  await db.dayTasks.bulkPut([
    dayTask('d-lunch', 'lbl:lunch'),
    dayTask('d-lunch-focused', 'lbl:lunch'),
    dayTask('d-study', 'lbl:study'),
  ]);
  await db.focusSessions.put({
    id: 's1',
    dayTaskId: 'd-lunch-focused',
    date: '2026-12-10',
    labelId: 'lbl:lunch',
    startedAt: 0,
    endedAt: 0,
    focusSec: 600,
    updatedAt: 1,
  });
}

describe('moveTrackingToTasks', () => {
  it("puts an untracked label's setting on its tasks and removes it from labels", async () => {
    await seedOldData();
    await moveTrackingToTasks(db);

    expect((await db.routineTasks.get('r-lunch'))?.tracked).toBe(false);
    expect((await db.dayTasks.get('d-lunch'))?.tracked).toBe(false);
    // Its own setting wins; focus already recorded keeps the task tracked; tracked labels change nothing.
    expect((await db.routineTasks.get('r-lunch-on'))?.tracked).toBe(true);
    expect((await db.dayTasks.get('d-lunch-focused'))?.tracked).toBeUndefined();
    expect((await db.routineTasks.get('r-study'))?.tracked).toBeUndefined();
    expect((await db.dayTasks.get('d-study'))?.tracked).toBeUndefined();

    for (const label of await db.labels.toArray()) expect(label).not.toHaveProperty('tracked');
    const pending = (await db.pendingChanges.toArray()).map((p) => `${p.kind}/${p.id}`).sort();
    expect(pending).toEqual(['dayTask/d-lunch', 'label/lbl:lunch', 'label/lbl:study', 'routineTask/r-lunch']);
  });

  it('does nothing once labels have no setting', async () => {
    await seedOldData();
    await moveTrackingToTasks(db);
    await db.pendingChanges.clear();
    const before = await db.dayTasks.toArray();

    await moveTrackingToTasks(db);
    expect(await db.pendingChanges.count()).toBe(0);
    expect(await db.dayTasks.toArray()).toEqual(before);
  });
});
