// Wire format for /sync/push and /sync/pull (HLD 6.11). Must match server/src/sync.ts.

import type { RecordKind } from '../domain/types';

export const MAX_PUSH = 200;
/** The server refuses request bodies over 1 MB (HLD 6.12). This leaves room for the wrapper around the changes. */
export const MAX_PUSH_BYTES = 900_000;
export const PULL_LIMIT = 500;

export interface RemoteChange {
  kind: RecordKind;
  id: string;
  updatedAt: number;
  deleted: boolean;
  data: Record<string, unknown> | null;
  rev?: number;
}

export interface PushResponse {
  results: { kind: RecordKind; id: string; applied: boolean; current?: RemoteChange }[];
  rev: number;
}

export interface PullResponse {
  changes: RemoteChange[];
  rev: number;
  hasMore: boolean;
}

/** The two calls the sync engine needs. The real client is in api.ts; tests use a fake server. */
export interface SyncApi {
  push(changes: RemoteChange[]): Promise<PushResponse>;
  pull(since: number, limit: number): Promise<PullResponse>;
}
