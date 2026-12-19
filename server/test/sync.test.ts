import { beforeEach, describe, expect, it } from 'vitest';
import { advance, call, migrate, now, signIn } from './helpers';

beforeEach(migrate);

interface PushResult {
  results: { kind: string; id: string; applied: boolean; current?: Change }[];
  rev: number;
}
interface Change {
  kind: string;
  id: string;
  updatedAt: number;
  deleted: boolean;
  data: Record<string, unknown> | null;
  rev?: number;
}
interface PullResult {
  changes: Change[];
  rev: number;
  hasMore: boolean;
  clearedRev: number;
}

const label = (name: string, updatedAt: number): Change => ({
  kind: 'label',
  id: `lbl:${name}`,
  updatedAt,
  deleted: false,
  data: { id: `lbl:${name}`, name, color: '#000000', updatedAt },
});

async function push(token: string, changes: Change[], clearedRev?: number) {
  const res = await call('POST', '/sync/push', { token, body: { changes, clearedRev } });
  expect(res.status).toBe(200);
  return (await res.json()) as PushResult;
}

async function pull(token: string, since = 0, limit?: number) {
  const res = await call('GET', `/sync/pull?since=${since}${limit ? `&limit=${limit}` : ''}`, { token });
  expect(res.status).toBe(200);
  return (await res.json()) as PullResult;
}

describe('push and pull', () => {
  it('stores changes and returns them in rev order', async () => {
    const token = await signIn();
    const t = now();
    const r = await push(token, [label('french', t), label('work', t)]);
    expect(r.results.map((x) => x.applied)).toEqual([true, true]);
    expect(r.rev).toBe(2);

    const p = await pull(token);
    expect(p.changes.map((c) => [c.id, c.rev])).toEqual([
      ['lbl:french', 1],
      ['lbl:work', 2],
    ]);
    expect(p.changes[0].data).toEqual(label('french', t).data);
    expect(p).toMatchObject({ rev: 2, hasMore: false });
    expect((await pull(token, 2)).changes).toEqual([]);
  });

  it('keeps the newer write and returns the stored copy for a rejected one (last write wins)', async () => {
    const token = await signIn();
    const t = now();
    await push(token, [label('french', t)]);
    const newer = { ...label('french', t + 1000), data: { name: 'french', color: '#ff0000' } };
    expect((await push(token, [newer])).results[0].applied).toBe(true);

    const older = label('french', t + 500);
    const r = await push(token, [older]);
    expect(r.results[0].applied).toBe(false);
    expect(r.results[0].current).toMatchObject({ updatedAt: t + 1000, data: { color: '#ff0000' } });

    // An equal timestamp doesn't overwrite either, so replays are harmless.
    expect((await push(token, [newer])).results[0].applied).toBe(false);
  });

  it('syncs deletes as tombstones', async () => {
    const token = await signIn();
    const t = now();
    await push(token, [label('french', t)]);
    await push(token, [{ kind: 'label', id: 'lbl:french', updatedAt: t + 1, deleted: true, data: null }]);
    const p = await pull(token);
    expect(p.changes).toEqual([{ kind: 'label', id: 'lbl:french', updatedAt: t + 1, deleted: true, data: null, rev: 2 }]);
    // A stale edit can't bring a deleted record back.
    expect((await push(token, [label('french', t)])).results[0].applied).toBe(false);
  });

  it('clamps timestamps more than 5 minutes in the future', async () => {
    const token = await signIn();
    const farFuture = now() + 365 * 86_400_000;
    await push(token, [label('french', farFuture)]);
    const stored = (await pull(token)).changes[0];
    expect(stored.updatedAt).toBe(now() + 5 * 60_000);
    // A correct device editing 6 minutes later wins, instead of losing to the bad clock for a year.
    advance(6 * 60_000);
    expect((await push(token, [label('french', now())])).results[0].applied).toBe(true);
  });

  it('pages pulls with hasMore', async () => {
    const token = await signIn();
    const t = now();
    await push(token, Array.from({ length: 5 }, (_, i) => label(`l${i}`, t)));
    const p1 = await pull(token, 0, 2);
    expect(p1).toMatchObject({ rev: 2, hasMore: true });
    const p2 = await pull(token, p1.rev, 2);
    expect(p2).toMatchObject({ rev: 4, hasMore: true });
    const p3 = await pull(token, p2.rev, 2);
    expect(p3).toMatchObject({ rev: 5, hasMore: false });
    expect([...p1.changes, ...p2.changes, ...p3.changes].map((c) => c.id)).toEqual(['lbl:l0', 'lbl:l1', 'lbl:l2', 'lbl:l3', 'lbl:l4']);
  });

  it('stores todo lists and items (FR-12)', async () => {
    const token = await signIn();
    const t = now();
    const list: Change = { kind: 'todoList', id: 'l1', updatedAt: t, deleted: false, data: { id: 'l1', name: 'Groceries', createdAt: t } };
    const item: Change = {
      kind: 'todoItem',
      id: 'i1',
      updatedAt: t,
      deleted: false,
      data: { id: 'i1', listId: 'l1', text: 'milk', done: false, createdAt: t, doneAt: null },
    };
    await push(token, [list, item]);
    expect((await pull(token)).changes.map((c) => [c.kind, c.id])).toEqual([
      ['todoList', 'l1'],
      ['todoItem', 'i1'],
    ]);
  });

  it("keeps each user's data separate", async () => {
    const ana = await signIn('sub-ana', 'ana@example.com');
    const ben = await signIn('sub-ben', 'ben@example.com');
    await push(ana, [label('french', now())]);

    expect((await pull(ben)).changes).toEqual([]);
    // Ben writing the same kind/id creates his own record, not an overwrite of Ana's.
    await push(ben, [label('french', now() + 1)]);
    expect((await pull(ana)).changes).toHaveLength(1);
    expect((await pull(ana)).changes[0].updatedAt).toBe(now());
    expect((await pull(ben)).rev).toBe(1);
  });
});

describe('validation', () => {
  it.each([
    ['unknown kind', { ...label('x', 1), kind: 'users' }],
    ['empty id', { ...label('x', 1), id: '' }],
    ['long id', { ...label('x', 1), id: 'a'.repeat(201) }],
    ['bad updatedAt', { ...label('x', 1), updatedAt: 1.5 }],
    ['missing data', { ...label('x', 1), data: null }],
  ])('rejects %s', async (_, change) => {
    const token = await signIn();
    const res = await call('POST', '/sync/push', { token, body: { changes: [change] } });
    expect(res.status).toBe(400);
  });

  it('rejects more than 200 changes', async () => {
    const token = await signIn();
    const changes = Array.from({ length: 201 }, (_, i) => label(`l${i}`, 1));
    expect((await call('POST', '/sync/push', { token, body: { changes } })).status).toBe(400);
  });

  it('rejects a record over 64 KB', async () => {
    const token = await signIn();
    const big = { ...label('x', 1), data: { blob: 'x'.repeat(70_000) } };
    expect((await call('POST', '/sync/push', { token, body: { changes: [big] } })).status).toBe(413);
  });

  it('rejects bad pull parameters', async () => {
    const token = await signIn();
    expect((await call('GET', '/sync/pull?since=-1', { token })).status).toBe(400);
    expect((await call('GET', '/sync/pull?limit=501', { token })).status).toBe(400);
  });
});

describe('POST /sync/clear (FR-10.9)', () => {
  const clear = async (token: string) => expect((await call('POST', '/sync/clear', { token })).status).toBe(204);
  const settings = (updatedAt: number): Change => ({
    kind: 'settings',
    id: 'timer',
    updatedAt,
    deleted: false,
    data: { id: 'timer', focusMin: 50 },
  });

  it('removes every record without tombstones, and keeps the settings', async () => {
    const token = await signIn();
    const t = now();
    await push(token, [label('french', t), settings(t), label('work', t)]);
    expect((await pull(token)).clearedRev).toBe(0);

    await clear(token);

    const p = await pull(token);
    expect(p.changes.map((c) => c.kind)).toEqual(['settings']);
    expect(p.clearedRev).toBe(4);
    // A device that was up to date sees the clear too.
    expect(await pull(token, 3)).toMatchObject({ changes: [], rev: 3, clearedRev: 4 });
  });

  it('refuses a push from a device that has not seen the clear, and stores nothing', async () => {
    const token = await signIn();
    const t = now();
    await push(token, [label('french', t)]);
    await clear(token);

    // An app from before clearing existed sends no clearedRev.
    for (const clearedRev of [undefined, 0, 1]) {
      const body = { changes: [label('french', t + 1000), label('new', t + 1000)], clearedRev };
      expect((await call('POST', '/sync/push', { token, body })).status).toBe(409);
    }
    expect((await pull(token)).changes).toEqual([]);

    // Once it has, the same label can be used again, and rev carries on from the clear.
    const r = await push(token, [label('french', t)], 2);
    expect(r.results[0].applied).toBe(true);
    expect(r.rev).toBe(3);
    expect((await pull(token, 2)).changes.map((c) => c.id)).toEqual(['lbl:french']);
  });

  it("leaves other users' data alone, and needs a session", async () => {
    const ana = await signIn('sub-ana', 'ana@example.com');
    const ben = await signIn('sub-ben', 'ben@example.com');
    await push(ana, [label('french', now())]);
    await push(ben, [label('work', now())]);

    await clear(ana);

    expect(await pull(ben)).toMatchObject({ changes: [{ id: 'lbl:work' }], clearedRev: 0 });
    expect((await call('POST', '/sync/clear')).status).toBe(401);
  });

  it('rejects a bad clearedRev', async () => {
    const token = await signIn();
    for (const clearedRev of [-1, 1.5, '1']) {
      expect((await call('POST', '/sync/push', { token, body: { changes: [], clearedRev } })).status).toBe(400);
    }
  });
});

describe('DELETE /account', () => {
  it('deletes the user, their sessions, and their records', async () => {
    const ana = await signIn('sub-ana');
    const ben = await signIn('sub-ben', 'ben@example.com');
    await push(ana, [label('french', now())]);
    await push(ben, [label('work', now())]);

    expect((await call('DELETE', '/account', { token: ana })).status).toBe(204);
    expect((await call('GET', '/me', { token: ana })).status).toBe(401);
    expect((await pull(ben)).changes).toHaveLength(1);

    // Signing in again starts a fresh, empty account.
    const again = await signIn('sub-ana');
    expect((await pull(again)).changes).toEqual([]);
  });
});
