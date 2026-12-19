// The sync protocol (HLD 6.11, 6.12), shared by the app (src/) and the server (server/src/).
// Plain TypeScript with no imports, so both builds can include it.

/** Every kind of synced record. Adding one here makes the server accept it. */
export const RECORD_KINDS = ['label', 'dayTask', 'focusSession', 'goal', 'settings', 'todoList', 'todoItem'] as const;

export type RecordKind = (typeof RECORD_KINDS)[number];

export const isRecordKind = (kind: unknown): kind is RecordKind =>
  typeof kind === 'string' && (RECORD_KINDS as readonly string[]).includes(kind);

/** The one kind that clearing all data leaves alone: preferences, not data (FR-10.9). */
export const KEPT_ON_CLEAR: RecordKind = 'settings';

/** Most changes in one push. */
export const MAX_PUSH = 200;
/** Most changes in one pull page. */
export const MAX_PULL = 500;
/** Largest request body the server accepts. */
export const MAX_BODY_BYTES = 1_000_000;
/** Largest a record's `data` may be, as JSON. */
export const MAX_DATA_BYTES = 64 * 1024;
/** Longest a record id may be. */
export const MAX_ID_LENGTH = 200;

/** One record as sent and received. `data` is null for a delete. */
export interface WireChange {
  kind: RecordKind;
  id: string;
  updatedAt: number;
  deleted: boolean;
  data: Record<string, unknown> | null;
}
