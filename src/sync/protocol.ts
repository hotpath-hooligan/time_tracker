// Responses from /sync/push and /sync/pull (HLD 6.11). The limits and record kinds are in
// shared/protocol.ts, which the server uses too.

import { MAX_BODY_BYTES, MAX_PULL, type RecordKind, type WireChange } from '../../shared/protocol';

export { MAX_PUSH } from '../../shared/protocol';
/** Leaves room under the server's body limit for the wrapper around the changes. */
export const MAX_PUSH_BYTES = MAX_BODY_BYTES - 100_000;
export const PULL_LIMIT = MAX_PULL;

export interface RemoteChange extends WireChange {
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
