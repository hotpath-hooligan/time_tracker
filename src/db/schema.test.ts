import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { SINGLETON_KEY, TimeTrackerDB } from './schema';

describe('schema upgrades', () => {
  it('v2 adds todo tables and pulls everything again, since older apps skipped todo records', async () => {
    const name = `test-${crypto.randomUUID()}`;
    // A version 1 database, as the app before todo lists left it.
    const old = new Dexie(name);
    old.version(1).stores({ syncState: 'key', labels: 'id, name' });
    await old.table('syncState').put({ key: SINGLETON_KEY, lastRev: 42, lastSyncedAt: 1, lastError: null });
    old.close();

    const db = new TimeTrackerDB(name);
    expect(await db.syncState.get(SINGLETON_KEY)).toMatchObject({ lastRev: 0, lastSyncedAt: 1 });
    await db.todoLists.put({ id: 'l', name: 'Groceries', createdAt: 1, updatedAt: 1 });
    expect(await db.todoLists.count()).toBe(1);
    db.close();
  });

  it('v4 drops routines and day plans, with their unsent changes and tombstones', async () => {
    const name = `test-${crypto.randomUUID()}`;
    const old = new Dexie(name);
    old.version(3).stores({
      routines: 'id',
      routineTasks: 'id, routineId',
      dayPlans: 'date',
      dayTasks: 'id, date, [labelId+date]',
      pendingChanges: '[kind+id]',
      tombstones: '[kind+id]',
    });
    await old.table('routineTasks').put({ id: 'r1', routineId: 'default', updatedAt: 1 });
    await old.table('pendingChanges').bulkPut([
      { kind: 'dayPlan', id: '2026-12-10', updatedAt: 1, deleted: false },
      { kind: 'routineTask', id: 'r1', updatedAt: 1, deleted: false },
      { kind: 'dayTask', id: 'd1', updatedAt: 1, deleted: false },
    ]);
    await old.table('tombstones').bulkPut([
      { kind: 'routineTask', id: 'r0', updatedAt: 1 },
      { kind: 'dayTask', id: 'd0', updatedAt: 1 },
    ]);
    old.close();

    const db = new TimeTrackerDB(name);
    await db.open();
    expect(db.tables.map((t) => t.name)).not.toContain('routineTasks');
    expect(db.tables.map((t) => t.name)).not.toContain('dayPlans');
    expect((await db.pendingChanges.toArray()).map((p) => p.id)).toEqual(['d1']);
    expect((await db.tombstones.toArray()).map((t) => t.id)).toEqual(['d0']);
    db.close();
  });

  it('v5 finds the tasks already there by their goal', async () => {
    const name = `test-${crypto.randomUUID()}`;
    const old = new Dexie(name);
    old.version(4).stores({ dayTasks: 'id, date, [labelId+date]' });
    await old.table('dayTasks').bulkPut([
      { id: 'd1', date: '2026-12-10', labelId: 'fr', goalId: 'g', updatedAt: 1 },
      { id: 'd2', date: '2026-12-10', labelId: 'fr', updatedAt: 1 },
    ]);
    old.close();

    const db = new TimeTrackerDB(name);
    const found = await db.dayTasks.where('[goalId+date]').between(['g', '2026-12-01'], ['g', '2026-12-31']).toArray();
    expect(found.map((t) => t.id)).toEqual(['d1']);
    db.close();
  });
});
