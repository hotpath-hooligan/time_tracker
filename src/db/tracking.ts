import type { Table } from 'dexie';
import type { PendingChange, RecordKind, Tombstone } from '../domain/types';
import type { TimeTrackerDB } from './schema';

// HLD 6.11 "Recording changes". Every synced write goes through putTracked/deleteTracked, which
// must run inside a transaction that includes the record table, pendingChanges, and tombstones.
// Dexie throws if a table is missing from the transaction, so mistakes fail loudly.

export type SyncedRow = { updatedAt: number } & Record<string, unknown>;

const TABLE_NAMES: Record<RecordKind, string> = {
  label: 'labels',
  routine: 'routines',
  routineTask: 'routineTasks',
  dayPlan: 'dayPlans',
  dayTask: 'dayTasks',
  focusSession: 'focusSessions',
  goal: 'goals',
  settings: 'settings',
  todoList: 'todoLists',
  todoItem: 'todoItems',
};

export function syncedTable(db: TimeTrackerDB, kind: RecordKind): Table<SyncedRow, string> {
  return db.table(TABLE_NAMES[kind]);
}

/** Day plans are keyed by date; everything else by id. */
export function recordId(kind: RecordKind, record: Record<string, unknown>): string {
  return String(kind === 'dayPlan' ? record.date : record.id);
}

/**
 * Writes records and records a pending change for each. updatedAt is set to
 * max(now, previous + 1), so successive edits always order correctly, even within one
 * millisecond or after a remote copy with a slightly-ahead clock. Clears any tombstone.
 */
export async function putTracked<T extends { updatedAt: number }>(
  db: TimeTrackerDB,
  kind: RecordKind,
  records: (Omit<T, 'updatedAt'> & { updatedAt?: number })[],
): Promise<T[]> {
  if (records.length === 0) return [];
  const table = syncedTable(db, kind);
  const ids = records.map((r) => recordId(kind, r as Record<string, unknown>));
  const keys = ids.map((id): [RecordKind, string] => [kind, id]);
  const [previous, tombstones] = await Promise.all([table.bulkGet(ids), db.tombstones.bulkGet(keys)]);

  const now = Date.now();
  const full = records.map((r, i) => ({
    ...r,
    updatedAt: Math.max(now, (previous[i]?.updatedAt ?? 0) + 1, (tombstones[i]?.updatedAt ?? 0) + 1),
  })) as unknown as T[];

  await table.bulkPut(full as unknown as SyncedRow[]);
  const revived = keys.filter((_, i) => tombstones[i] !== undefined);
  if (revived.length) await db.tombstones.bulkDelete(revived);
  await db.pendingChanges.bulkPut(
    full.map((r, i): PendingChange => ({ kind, id: ids[i], updatedAt: r.updatedAt, deleted: false })),
  );
  return full;
}

/** Deletes records that exist, leaving a tombstone and a pending delete for each. */
export async function deleteTracked(db: TimeTrackerDB, kind: RecordKind, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const table = syncedTable(db, kind);
  const previous = await table.bulkGet(ids);
  const now = Date.now();
  const tombstones: Tombstone[] = [];
  ids.forEach((id, i) => {
    const prev = previous[i];
    if (prev) tombstones.push({ kind, id, updatedAt: Math.max(now, prev.updatedAt + 1) });
  });
  if (tombstones.length === 0) return;

  await table.bulkDelete(tombstones.map((t) => t.id));
  await db.tombstones.bulkPut(tombstones);
  await db.pendingChanges.bulkPut(tombstones.map((t): PendingChange => ({ ...t, deleted: true })));
}
