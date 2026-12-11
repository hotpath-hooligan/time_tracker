import { useLiveQuery } from 'dexie-react-hooks';
import { useSyncExternalStore } from 'react';
import { currentDb } from '../db/current';
import type { SyncState } from '../domain/types';
import { getSyncState } from '../sync/engine';
import { getSyncStatus, onSyncStatus, type SyncStatus } from '../sync/service';

export interface SyncInfo {
  status: SyncStatus;
  /** `undefined` while loading. */
  state: SyncState | undefined;
  pending: number | undefined;
}

/** FR-11.7: what Settings shows about sync. Updates live. */
export function useSyncInfo(): SyncInfo {
  const status = useSyncExternalStore(onSyncStatus, getSyncStatus);
  const state = useLiveQuery(() => getSyncState(currentDb()), []);
  const pending = useLiveQuery(() => currentDb().pendingChanges.count(), []);
  return { status, state, pending };
}
