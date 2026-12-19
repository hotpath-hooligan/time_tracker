import { RECORD_KINDS, type PendingChange, type RecordKind, type SyncState } from '../domain/types';
import { linkTasksToGoals } from '../db/linkTasksToGoals';
import { moveTrackingToTasks } from '../db/moveTrackingToTasks';
import { SINGLETON_KEY, type TimeTrackerDB } from '../db/schema';
import { syncedTable } from '../db/tracking';
import { ClearedError, KEPT_ON_CLEAR, MAX_PUSH, MAX_PUSH_BYTES, PULL_LIMIT, type RemoteChange, type SyncApi } from './protocol';

// HLD 6.11 "Client sync loop". One run pushes every pending change, then pulls everything new.
// The caller (service.ts) makes sure only one run happens at a time.

export interface SyncResult {
  pushed: number;
  pulled: number;
  /** Remote changes that altered local data. The UI updates through live queries either way. */
  applied: number;
}

const DEFAULT_STATE: SyncState = { lastRev: 0, lastSyncedAt: null, lastError: null };
/** Stops a run from looping forever if the user keeps editing while it pushes. */
const MAX_PUSH_ROUNDS = 20;

export async function getSyncState(db: TimeTrackerDB): Promise<SyncState> {
  const row = await db.syncState.get(SINGLETON_KEY);
  if (!row) return DEFAULT_STATE;
  const { key: _key, ...state } = row;
  return state;
}

async function patchSyncState(db: TimeTrackerDB, patch: Partial<SyncState>) {
  const state = await getSyncState(db);
  await db.syncState.put({ ...state, ...patch, key: SINGLETON_KEY });
}

export async function recordSyncError(db: TimeTrackerDB, message: string) {
  await patchSyncState(db, { lastError: message });
}

/** Every table a sync transaction may touch. */
function syncTables(db: TimeTrackerDB) {
  return [
    ...RECORD_KINDS.map((k) => syncedTable(db, k)),
    db.pendingChanges,
    db.tombstones,
    db.activeTimer,
    db.timerCycle,
    db.syncState,
  ];
}

const emptyResult = (): SyncResult => ({ pushed: 0, pulled: 0, applied: 0 });

/** `onCleared` is called when this device drops its data because the account's was cleared (FR-10.9). */
export async function syncOnce(db: TimeTrackerDB, api: SyncApi, onCleared?: () => void): Promise<SyncResult> {
  const result = emptyResult();
  // A push must name the account's last clear, so a device that doesn't know it pulls first.
  const pushed = (await getSyncState(db)).clearedRev !== undefined && (await pushUnlessCleared(db, api, result));
  await pullRemote(db, api, result, onCleared);
  if (!pushed) await pushPending(db, api, result);
  // What these change is pushed on the next run, which the new pending changes start.
  await moveTrackingToTasks(db);
  await linkTasksToGoals(db);
  await patchSyncState(db, { lastSyncedAt: Date.now(), lastError: null });
  return result;
}

/** False if the data was cleared since this device last pulled. The next pull drops its copy. */
async function pushUnlessCleared(db: TimeTrackerDB, api: SyncApi, result: SyncResult): Promise<boolean> {
  try {
    await pushPending(db, api, result);
    return true;
  } catch (err) {
    if (err instanceof ClearedError) return false;
    throw err;
  }
}

/** Push step only. Exported for tests; the app calls syncOnce. */
export async function pushPending(db: TimeTrackerDB, api: SyncApi, result: SyncResult = emptyResult()) {
  for (let round = 0; round < MAX_PUSH_ROUNDS; round++) {
    // Read pending changes and their current values together, so they're consistent.
    const { changes, orphans, clearedRev } = await db.transaction('r', syncTables(db), async () => {
      const pending = await db.pendingChanges.limit(MAX_PUSH).toArray();
      return { ...(await buildChanges(db, pending)), clearedRev: (await getSyncState(db)).clearedRev ?? 0 };
    });
    if (orphans.length) await db.pendingChanges.bulkDelete(orphans);
    if (changes.length === 0) return;

    const response = await api.push(changes, clearedRev);

    await db.transaction('rw', syncTables(db), async () => {
      for (const [i, r] of response.results.entries()) {
        const sent = changes[i];
        // Remove the pending change only if the record hasn't been edited again since we read it.
        const key: [RecordKind, string] = [sent.kind, sent.id];
        const pending = await db.pendingChanges.get(key);
        if (pending && pending.updatedAt === sent.updatedAt) await db.pendingChanges.delete(key);
        // A rejected change comes back with the server's copy (HLD 6.11), which is newer.
        if (r.current && (await applyRemote(db, r.current))) result.applied++;
      }
    });
    result.pushed += changes.length;
  }
}

/**
 * Turns pending changes into wire changes using each record's current value or tombstone. Stops
 * before the batch gets too big for one request; the rest go in the next round.
 */
async function buildChanges(db: TimeTrackerDB, pending: PendingChange[]) {
  const changes: RemoteChange[] = [];
  const orphans: [RecordKind, string][] = [];
  let bytes = 0;
  for (const p of pending) {
    const record = await syncedTable(db, p.kind).get(p.id);
    if (record) {
      const change: RemoteChange = { kind: p.kind, id: p.id, updatedAt: record.updatedAt, deleted: false, data: record };
      bytes += new TextEncoder().encode(JSON.stringify(change)).length;
      if (bytes > MAX_PUSH_BYTES && changes.length > 0) break;
      changes.push(change);
      continue;
    }
    const tombstone = await db.tombstones.get([p.kind, p.id]);
    if (tombstone) changes.push({ kind: p.kind, id: p.id, updatedAt: tombstone.updatedAt, deleted: true, data: null });
    else orphans.push([p.kind, p.id]); // neither exists: nothing to send
  }
  return { changes, orphans };
}

/** Pull step only. Exported for tests; the app calls syncOnce. */
export async function pullRemote(
  db: TimeTrackerDB,
  api: SyncApi,
  result: SyncResult = emptyResult(),
  onCleared?: () => void,
) {
  let since = (await getSyncState(db)).lastRev;
  for (;;) {
    const page = await api.pull(since, PULL_LIMIT);
    if (page.clearedRev !== undefined && (await applyClear(db, page.clearedRev))) {
      onCleared?.();
      since = 0; // everything stored since the clear, and the settings
      continue;
    }
    await db.transaction('rw', syncTables(db), async () => {
      for (const change of page.changes) if (await applyRemote(db, change)) result.applied++;
      // Saved with the changes, so a crash mid-pull resumes from the last applied page.
      await patchSyncState(db, { lastRev: page.rev });
    });
    result.pulled += page.changes.length;
    if (!page.hasMore || page.rev <= since) return;
    since = page.rev;
  }
}

/**
 * HLD 6.11 "Clearing all data". If the account was cleared since this device last pulled, drops
 * all of its data in one go, changes not yet pushed included, and returns true: the caller pulls
 * again from the start. Nothing is recorded as deleted, so there's nothing to push.
 */
async function applyClear(db: TimeTrackerDB, clearedRev: number): Promise<boolean> {
  return db.transaction('rw', syncTables(db), async () => {
    const state = await getSyncState(db);
    if (state.clearedRev === clearedRev) return false;
    await patchSyncState(db, { clearedRev });
    // With nothing pulled yet, what's here was added on this device since signing in, so it stays.
    const known = state.clearedRev ?? (state.lastRev === 0 ? clearedRev : 0);
    if (known === clearedRev) return false;

    const cleared = RECORD_KINDS.filter((k) => k !== KEPT_ON_CLEAR);
    for (const kind of cleared) await syncedTable(db, kind).clear();
    await db.pendingChanges.filter((c) => c.kind !== KEPT_ON_CLEAR).delete();
    await db.tombstones.filter((t) => t.kind !== KEPT_ON_CLEAR).delete();
    await db.activeTimer.clear();
    await db.timerCycle.clear();
    await patchSyncState(db, { lastRev: 0 });
    return true;
  });
}

/**
 * Applies one remote change if it's newer than everything known locally: the record, its
 * tombstone, and any pending local change. Must run inside a syncTables() transaction.
 * Writes directly (not through putTracked), so applying doesn't create new pending changes.
 */
export async function applyRemote(db: TimeTrackerDB, change: RemoteChange): Promise<boolean> {
  if (!RECORD_KINDS.includes(change.kind)) return false;
  const key: [RecordKind, string] = [change.kind, change.id];
  const table = syncedTable(db, change.kind);

  const [local, tombstone, pending] = await Promise.all([table.get(change.id), db.tombstones.get(key), db.pendingChanges.get(key)]);
  const localUpdatedAt = Math.max(local?.updatedAt ?? 0, tombstone?.updatedAt ?? 0, pending?.updatedAt ?? 0);
  if (change.updatedAt <= localUpdatedAt) return false;

  if (pending) await db.pendingChanges.delete(key); // older than the remote copy, so it loses

  if (change.deleted) {
    if (local) await table.delete(change.id);
    await db.tombstones.put({ kind: change.kind, id: change.id, updatedAt: change.updatedAt });
    if (change.kind === 'dayTask') {
      // A timer running on a task deleted elsewhere would ring for nothing.
      const timer = await db.activeTimer.get(SINGLETON_KEY);
      if (timer?.dayTaskId === change.id) await db.activeTimer.delete(SINGLETON_KEY);
    }
    return true;
  }

  if (!change.data || typeof change.data !== 'object') return false;
  // The record's id must match the id the change was stored under.
  if (change.data.id !== change.id) return false;
  await table.put({ ...change.data, updatedAt: change.updatedAt });
  if (tombstone) await db.tombstones.delete(key);
  return true;
}
