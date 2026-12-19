import { isRecordKind, KEPT_ON_CLEAR, MAX_DATA_BYTES, MAX_ID_LENGTH, MAX_PULL, MAX_PUSH, type WireChange } from '../../shared/protocol';
import type { Env } from './env';
import { HttpError } from './http';

/** Future timestamps are clamped to now + this, so a wrong clock can't win forever (6.11). */
const MAX_CLOCK_SKEW_MS = 5 * 60_000;

/** Validates the push body against the limits in HLD 6.12. */
export function parseChanges(body: Record<string, unknown>): WireChange[] {
  const raw = body.changes;
  if (!Array.isArray(raw)) throw new HttpError(400, '`changes` must be an array');
  if (raw.length > MAX_PUSH) throw new HttpError(400, `At most ${MAX_PUSH} changes per push`);

  return raw.map((c, i): WireChange => {
    const bad = (why: string) => new HttpError(400, `changes[${i}]: ${why}`);
    if (typeof c !== 'object' || c === null) throw bad('must be an object');
    const { kind, id, updatedAt, deleted, data } = c as Record<string, unknown>;
    if (!isRecordKind(kind)) throw bad('unknown kind');
    if (typeof id !== 'string' || id.length === 0 || id.length > MAX_ID_LENGTH) throw bad('invalid id');
    if (typeof updatedAt !== 'number' || !Number.isSafeInteger(updatedAt) || updatedAt <= 0) throw bad('invalid updatedAt');
    if (typeof deleted !== 'boolean') throw bad('deleted must be a boolean');
    if (deleted) return { kind, id, updatedAt, deleted, data: null };
    if (typeof data !== 'object' || data === null || Array.isArray(data)) throw bad('data must be an object');
    return { kind, id, updatedAt, deleted, data: data as Record<string, unknown> };
  });
}

/** The last clear the device knows of. Apps from before clearing existed don't send it. */
export function parseClearedRev(body: Record<string, unknown>): number {
  const rev = body.clearedRev ?? 0;
  if (typeof rev !== 'number' || !Number.isSafeInteger(rev) || rev < 0) {
    throw new HttpError(400, '`clearedRev` must be a non-negative integer');
  }
  return rev;
}

/**
 * HLD 6.11 push. One D1 batch (a single transaction). For each change: bump the user's rev,
 * upsert the record with that rev only if its updatedAt is newer (RETURNING yields a row only
 * when applied), then read the stored copy. Rejected changes return that copy, so a device whose
 * clock went backwards still converges even though its next pull starts after that record's rev.
 *
 * A device that hasn't seen the latest clear gets a 409 and nothing is stored, or its old data
 * would come back. Every write checks this itself, so a clear can't slip in before the batch.
 */
export async function push(env: Env, userId: string, changes: WireChange[], clearedRev: number, now: number) {
  const maxAllowed = now + MAX_CLOCK_SKEW_MS;
  const statements: D1PreparedStatement[] = [];

  for (const c of changes) {
    const data = c.data === null ? null : JSON.stringify(c.data);
    if (data !== null && new TextEncoder().encode(data).length > MAX_DATA_BYTES) {
      throw new HttpError(413, `Record ${c.kind}/${c.id} is too large`);
    }
    statements.push(
      env.DB.prepare('UPDATE users SET rev = rev + 1 WHERE id = ? AND cleared_rev = ?').bind(userId, clearedRev),
    );
    statements.push(
      env.DB.prepare(
        `INSERT INTO records (user_id, kind, id, data, updated_at, deleted, rev)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, rev FROM users WHERE id = ?1 AND cleared_rev = ?7
         ON CONFLICT (user_id, kind, id) DO UPDATE SET
           data = excluded.data, updated_at = excluded.updated_at, deleted = excluded.deleted, rev = excluded.rev
         WHERE excluded.updated_at > records.updated_at
         RETURNING rev`,
      ).bind(userId, c.kind, c.id, data, Math.min(c.updatedAt, maxAllowed), c.deleted ? 1 : 0, clearedRev),
    );
    statements.push(
      env.DB.prepare(
        'SELECT kind, id, data, updated_at, deleted, rev FROM records WHERE user_id = ? AND kind = ? AND id = ?',
      ).bind(userId, c.kind, c.id),
    );
  }
  statements.push(env.DB.prepare('SELECT rev, cleared_rev FROM users WHERE id = ?').bind(userId));

  const results = await env.DB.batch(statements);
  const user = results.at(-1)!.results[0] as { rev: number; cleared_rev: number } | undefined;
  // An app that knows about clearing pulls next and never shows this. An older one shows it.
  if (user && user.cleared_rev !== clearedRev) throw new HttpError(409, 'Update the app to keep syncing.');
  const out = changes.map((c, i) => {
    const applied = (results[i * 3 + 1].results?.length ?? 0) > 0;
    const stored = results[i * 3 + 2].results[0] as RecordRow | undefined;
    return applied || !stored
      ? { kind: c.kind, id: c.id, applied }
      : { kind: c.kind, id: c.id, applied, current: toChange(stored) };
  });
  return { results: out, rev: user?.rev ?? 0 };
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

/** HLD 6.11 pull: records with rev > since, oldest first, and the last clear, read together. */
export async function pull(env: Env, userId: string, since: number, limit: number) {
  const [records, user] = await env.DB.batch([
    env.DB.prepare(
      `SELECT kind, id, data, updated_at, deleted, rev FROM records
       WHERE user_id = ? AND rev > ? ORDER BY rev LIMIT ?`,
    ).bind(userId, since, limit + 1),
    env.DB.prepare('SELECT cleared_rev FROM users WHERE id = ?').bind(userId),
  ]);
  const results = records.results as RecordRow[];

  const hasMore = results.length > limit;
  const page = hasMore ? results.slice(0, limit) : results;
  return {
    changes: page.map(toChange),
    rev: page.length ? page[page.length - 1].rev : since,
    hasMore,
    clearedRev: (user.results[0] as { cleared_rev: number } | undefined)?.cleared_rev ?? 0,
  };
}

export function parsePullQuery(url: URL): { since: number; limit: number } {
  const since = Number(url.searchParams.get('since') ?? '0');
  const limit = Number(url.searchParams.get('limit') ?? String(MAX_PULL));
  if (!Number.isSafeInteger(since) || since < 0) throw new HttpError(400, '`since` must be a non-negative integer');
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PULL) throw new HttpError(400, `\`limit\` must be 1 to ${MAX_PULL}`);
  return { since, limit };
}

/**
 * FR-10.9. Removes the records outright, with no tombstones: the new cleared_rev is what tells
 * every device to drop its copy (HLD 6.11).
 */
export async function clearData(env: Env, userId: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET rev = rev + 1, cleared_rev = rev + 1 WHERE id = ?').bind(userId),
    env.DB.prepare('DELETE FROM records WHERE user_id = ? AND kind <> ?').bind(userId, KEPT_ON_CLEAR),
  ]);
}

/** FR-10.7. Deletes explicitly rather than relying on ON DELETE CASCADE being enabled. */
export async function deleteAccount(env: Env, userId: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM records WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId),
  ]);
}
