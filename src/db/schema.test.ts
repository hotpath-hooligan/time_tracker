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
});
