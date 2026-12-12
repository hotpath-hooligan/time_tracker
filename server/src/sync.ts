import type { Env } from './env';
import { HttpError } from './http';

// Must match RecordKind in the app (src/domain/types.ts).
export const RECORD_KINDS = new Set([
  'label',
  'routine',
  'routineTask',
  'dayPlan',
  'dayTask',
  'focusSession',
  'goal',
  'settings',
  'todoList',
  'todoItem',
]);

export const MAX_PUSH = 200;
export const MAX_PULL = 500;
export const DEFAULT_PULL = 500;
export const MAX_ID_LENGTH = 200;
export const MAX_DATA_BYTES = 64 * 1024;
/** Future timestamps are clamped to now + this, so a wrong clock can't win forever (6.11). */
export const MAX_CLOCK_SKEW_MS = 5 * 60_000;

export interface Change {
  kind: string;
  id: string;
  updatedAt: number;
  deleted: boolean;
  data: Record<string, unknown> | null;
}

/** Validates the push body against the limits in HLD 6.12. */
export function parseChanges(body: Record<string, unknown>): Change[] {
  const raw = body.changes;
  if (!Array.isArray(raw)) throw new HttpError(400, '`changes` must be an array');
  if (raw.length > MAX_PUSH) throw new HttpError(400, `At most ${MAX_PUSH} changes per push`);

  return raw.map((c, i): Change => {
    const bad = (why: string) => new HttpError(400, `changes[${i}]: ${why}`);
    if (typeof c !== 'object' || c === null) throw bad('must be an object');
    const { kind, id, updatedAt, deleted, data } = c as Record<string, unknown>;
    if (typeof kind !== 'string' || !RECORD_KINDS.has(kind)) throw bad('unknown kind');
    if (typeof id !== 'string' || id.length === 0 || id.length > MAX_ID_LENGTH) throw bad('invalid id');
    if (typeof updatedAt !== 'number' || !Number.isSafeInteger(updatedAt) || updatedAt <= 0) throw bad('invalid updatedAt');
    if (typeof deleted !== 'boolean') throw bad('deleted must be a boolean');
    if (deleted) return { kind, id, updatedAt, deleted, data: null };
    if (typeof data !== 'object' || data === null || Array.isArray(data)) throw bad('data must be an object');
    return { kind, id, updatedAt, deleted, data: data as Record<string, unknown> };
  });
}

/**
 * HLD 6.11 push. One D1 batch (a single transaction). For each change: bump the user's rev,
 * upsert the record with that rev only if its updatedAt is newer (RETURNING yields a row only
 * when applied), then read the stored copy. Rejected changes return that copy, so a device whose
 * clock went backwards still converges even though its next pull starts after that record's rev.
 */
export async function push(env: Env, userId: string, changes: Change[], now: number) {
  const maxAllowed = now + MAX_CLOCK_SKEW_MS;
  const statements: D1PreparedStatement[] = [];

  for (const c of changes) {
    const data = c.data === null ? null : JSON.stringify(c.data);
    if (data !== null && new TextEncoder().encode(data).length > MAX_DATA_BYTES) {
      throw new HttpError(413, `Record ${c.kind}/${c.id} is too large`);
    }
    statements.push(env.DB.prepare('UPDATE users SET rev = rev + 1 WHERE id = ?').bind(userId));
    statements.push(
      env.DB.prepare(
        `INSERT INTO records (user_id, kind, id, data, updated_at, deleted, rev)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, (SELECT rev FROM users WHERE id = ?1))
         ON CONFLICT (user_id, kind, id) DO UPDATE SET
           data = excluded.data, updated_at = excluded.updated_at, deleted = excluded.deleted, rev = excluded.rev
         WHERE excluded.updated_at > records.updated_at
         RETURNING rev`,
      ).bind(userId, c.kind, c.id, data, Math.min(c.updatedAt, maxAllowed), c.deleted ? 1 : 0),
    );
    statements.push(
      env.DB.prepare(
        'SELECT kind, id, data, updated_at, deleted, rev FROM records WHERE user_id = ? AND kind = ? AND id = ?',
      ).bind(userId, c.kind, c.id),
    );
  }
  statements.push(env.DB.prepare('SELECT rev FROM users WHERE id = ?').bind(userId));

  const results = await env.DB.batch(statements);
  const out = changes.map((c, i) => {
    const applied = (results[i * 3 + 1].results?.length ?? 0) > 0;
    const stored = results[i * 3 + 2].results[0] as RecordRow | undefined;
    return applied || !stored
      ? { kind: c.kind, id: c.id, applied }
      : { kind: c.kind, id: c.id, applied, current: toChange(stored) };
  });
  const rev = (results.at(-1)!.results[0] as { rev: number } | undefined)?.rev ?? 0;
  return { results: out, rev };
}

function toChange(r: RecordRow) {
  return {
    kind: r.kind,
    id: r.id,
    updatedAt: r.updated_at,
    deleted: r.deleted === 1,
    data: r.data === null ? null : (JSON.parse(r.data) as Record<string, unknown>),
    rev: r.rev,
  };
}

interface RecordRow {
  kind: string;
  id: string;
  data: string | null;
  updated_at: number;
  deleted: number;
  rev: number;
}

/** HLD 6.11 pull: records with rev > since, oldest first. */
export async function pull(env: Env, userId: string, since: number, limit: number) {
  const { results } = await env.DB.prepare(
    `SELECT kind, id, data, updated_at, deleted, rev FROM records
     WHERE user_id = ? AND rev > ? ORDER BY rev LIMIT ?`,
  )
    .bind(userId, since, limit + 1)
    .all<RecordRow>();

  const hasMore = results.length > limit;
  const page = hasMore ? results.slice(0, limit) : results;
  return {
    changes: page.map(toChange),
    rev: page.length ? page[page.length - 1].rev : since,
    hasMore,
  };
}

export function parsePullQuery(url: URL): { since: number; limit: number } {
  const since = Number(url.searchParams.get('since') ?? '0');
  const limit = Number(url.searchParams.get('limit') ?? String(DEFAULT_PULL));
  if (!Number.isSafeInteger(since) || since < 0) throw new HttpError(400, '`since` must be a non-negative integer');
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PULL) throw new HttpError(400, `\`limit\` must be 1 to ${MAX_PULL}`);
  return { since, limit };
}

/** FR-10.7. Deletes explicitly rather than relying on ON DELETE CASCADE being enabled. */
export async function deleteAccount(env: Env, userId: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM records WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId),
  ]);
}
