import Dexie from 'dexie';
import { TimeTrackerDB, userDbName } from './schema';

// HLD 6.3: each account has its own IndexedDB database. The app opens it after sign-in and
// everything reads the current one through currentDb().

let current: TimeTrackerDB | null = null;

export function openUserDb(userId: string): TimeTrackerDB {
  const name = userDbName(userId);
  if (current?.name === name) return current;
  current?.close();
  current = new TimeTrackerDB(name);
  return current;
}

export function currentDb(): TimeTrackerDB {
  if (!current) throw new Error('No account is signed in');
  return current;
}

export function hasCurrentDb(): boolean {
  return current !== null;
}

/** FR-10.6, FR-10.7: removes the account's local data. */
export async function deleteUserDb(userId: string): Promise<void> {
  const name = userDbName(userId);
  if (current?.name === name) {
    current.close();
    current = null;
  }
  await Dexie.delete(name);
}
