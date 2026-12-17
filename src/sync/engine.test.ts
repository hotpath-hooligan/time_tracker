import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRepositories } from '../db/repositories';
import { TimeTrackerDB } from '../db/schema';
import { startFocus } from '../domain/timer';
import { DEFAULT_TIMER_SETTINGS } from '../domain/types';
import { getSyncState, pullRemote, pushPending, syncOnce } from './engine';
import type { PullResponse, PushResponse, RemoteChange, SyncApi } from './protocol';

/** In-memory server with the same rules as server/src/sync.ts: per-user rev, last write wins. */
class FakeServer implements SyncApi {
  rev = 0;
  records = new Map<string, Required<RemoteChange>>();
  pageSize = Infinity;
  onPush?: () => Promise<void>;

  async push(changes: RemoteChange[]): Promise<PushResponse> {
    await this.onPush?.();
    const results = changes.map((c) => {
      const key = `${c.kind}/${c.id}`;
      const stored = this.records.get(key);
      this.rev++;
      if (stored && c.updatedAt <= stored.updatedAt) {
        return { kind: c.kind, id: c.id, applied: false, current: structuredClone(stored) };
      }
      this.records.set(key, { ...structuredClone(c), data: c.deleted ? null : structuredClone(c.data), rev: this.rev });
      return { kind: c.kind, id: c.id, applied: true };
    });
    return { results, rev: this.rev };
  }

  async pull(since: number, limit: number): Promise<PullResponse> {
    const all = [...this.records.values()].filter((r) => r.rev > since).sort((a, b) => a.rev - b.rev);
    const n = Math.min(limit, this.pageSize);
    const page = all.slice(0, n);
    return { changes: structuredClone(page), rev: page.at(-1)?.rev ?? since, hasMore: all.length > n };
  }
}

function device() {
  const db = new TimeTrackerDB(`test-${crypto.randomUUID()}`);
  return { db, repos: createRepositories(db) };
}

let server: FakeServer;
let clock: number;
const at = (ms: number) => {
  clock = ms;
};

beforeEach(() => {
  server = new FakeServer();
  clock = 1_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
});
afterEach(() => vi.restoreAllMocks());

describe('sync engine', () => {
  it('copies a routine, applied days, and settings to a second device', async () => {
    const a = device();
    const b = device();
    const label = await a.repos.labels.create('learn_french', '#4f46e5');
    await a.repos.routine.saveTask({ labelId: label.id, startMin: 420, endMin: 480 });
    await a.repos.days.applyRoutine(['2026-12-11', '2026-12-12']);
    await a.repos.settings.setTimer({ ...DEFAULT_TIMER_SETTINGS, focusMin: 50 });

    const pushed = await syncOnce(a.db, server);
    expect(pushed.pushed).toBe(7); // label, routine task, 2 day plans, 2 day tasks, settings
    expect(await a.db.pendingChanges.count()).toBe(0);

    const pulled = await syncOnce(b.db, server);
    expect(pulled.applied).toBe(pushed.pushed);
    expect((await b.repos.labels.list()).map((l) => l.name)).toEqual(['learn_french']);
    expect(await b.repos.days.listTasks('2026-12-12')).toHaveLength(1);
    expect((await b.repos.settings.getTimer()).focusMin).toBe(50);
    expect(await b.db.pendingChanges.count()).toBe(0); // applying doesn't create new changes
    expect((await getSyncState(b.db)).lastRev).toBe(server.rev);
  });

  it('does not duplicate tasks when two offline devices apply the routine to the same day (FR-11.6)', async () => {
    const a = device();
    const b = device();
    const label = await a.repos.labels.create('fr', '#000000');
    await a.repos.routine.saveTask({ labelId: label.id, startMin: 420, endMin: 480 });
    await a.repos.routine.saveTask({ labelId: label.id, startMin: 540, endMin: 600 });
    await syncOnce(a.db, server);
    await syncOnce(b.db, server);

    // Both offline, both apply to the same day.
    at(2_000_000);
    await a.repos.days.applyRoutine(['2026-12-11']);
    at(2_000_500);
    await b.repos.days.applyRoutine(['2026-12-11']);

    await syncOnce(a.db, server);
    await syncOnce(b.db, server);
    await syncOnce(a.db, server);

    for (const d of [a, b]) expect(await d.repos.days.listTasks('2026-12-11')).toHaveLength(2);
  });

  it('keeps the later edit when two devices change the same record (last write wins)', async () => {
    const a = device();
    const b = device();
    const label = await a.repos.labels.create('fr', '#000000');
    const goal = await a.repos.goals.save({ labelId: label.id, targetMin: 600, startDate: '2026-12-01', endDate: '2026-12-31' });
    await syncOnce(a.db, server);
    await syncOnce(b.db, server);

    at(3_000_000);
    await a.repos.goals.save({ ...goal, targetMin: 900 });
    at(3_000_100);
    await b.repos.goals.save({ ...goal, targetMin: 1200 }); // later

    await syncOnce(b.db, server);
    await syncOnce(a.db, server); // A's older edit is rejected and replaced by B's
    for (const d of [a, b]) expect((await d.repos.goals.list())[0].targetMin).toBe(1200);
    expect(await a.db.pendingChanges.count()).toBe(0);
  });

  it('syncs deletes and does not let an older edit bring a record back', async () => {
    const a = device();
    const b = device();
    const label = await a.repos.labels.create('fr', '#000000');
    const goal = await a.repos.goals.save({ labelId: label.id, targetMin: 600, startDate: '2026-12-01', endDate: '2026-12-31' });
    await syncOnce(a.db, server);
    await syncOnce(b.db, server);

    at(3_000_000);
    await b.repos.goals.save({ ...goal, targetMin: 900 }); // older
    at(3_000_100);
    await a.repos.goals.delete(goal.id); // newer

    await syncOnce(a.db, server);
    await syncOnce(b.db, server);
    await syncOnce(a.db, server);
    for (const d of [a, b]) expect(await d.repos.goals.list()).toEqual([]);
  });

  it('keeps a newer local change that has not been pushed when pulling an older remote one', async () => {
    const a = device();
    const b = device();
    const label = await a.repos.labels.create('fr', '#000000');
    const goal = await a.repos.goals.save({ labelId: label.id, targetMin: 600, startDate: '2026-12-01', endDate: '2026-12-31' });
    await syncOnce(a.db, server);
    await syncOnce(b.db, server);

    at(3_000_000);
    await a.repos.goals.save({ ...goal, targetMin: 900 });
    await syncOnce(a.db, server);
    at(3_000_100);
    await b.repos.goals.save({ ...goal, targetMin: 1200 }); // newer, not yet pushed

    // Pull only, as if the push failed: B's newer pending edit survives.
    await pullRemote(b.db, server);
    expect((await b.repos.goals.list())[0].targetMin).toBe(1200);
    expect(await b.db.pendingChanges.count()).toBe(1);
  });

  it('keeps a pending change that was edited again while its push was in flight', async () => {
    const a = device();
    const label = await a.repos.labels.create('fr', '#000000');
    const rt = await a.repos.routine.saveTask({ labelId: label.id, startMin: 420, endMin: 480 });
    server.onPush = async () => {
      server.onPush = undefined;
      at(clock + 10);
      await a.repos.routine.saveTask({ ...rt, endMin: 490 }); // edit during the request
    };

    await syncOnce(a.db, server);
    // The second round pushed the newer edit, so nothing is left and the server has it.
    expect(await a.db.pendingChanges.count()).toBe(0);
    expect(server.records.get(`routineTask/${rt.id}`)?.data).toMatchObject({ endMin: 490 });
  });

  it('splits a push that would be over the request size limit, and sends all of it', async () => {
    const a = device();
    const b = device();
    const list = await a.repos.todos.createList('Notes');
    for (let i = 0; i < 40; i++) {
      const item = await a.repos.todos.addItem(list.id, `note ${i}`);
      await a.repos.todos.setDescription(item.id, `<p>${'x'.repeat(50_000)}</p>`); // 2 MB in all
    }
    const sizes: number[] = [];
    const push = server.push.bind(server);
    server.push = (changes) => {
      sizes.push(JSON.stringify({ changes }).length);
      return push(changes);
    };
    await syncOnce(a.db, server);
    expect(sizes.length).toBeGreaterThan(1);
    expect(Math.max(...sizes)).toBeLessThan(1_000_000); // MAX_BODY_BYTES in server/src/http.ts
    expect(await a.db.pendingChanges.count()).toBe(0);
    await syncOnce(b.db, server);
    expect(await b.repos.todos.listItems(list.id)).toHaveLength(40);
  });

  it('pulls in pages until there is nothing more', async () => {
    const a = device();
    const b = device();
    for (const name of ['a', 'b', 'c', 'd', 'e']) await a.repos.labels.create(name, '#000000');
    await syncOnce(a.db, server);
    server.pageSize = 2;
    const r = await syncOnce(b.db, server);
    expect(r.pulled).toBe(5);
    expect(await b.repos.labels.list()).toHaveLength(5);
  });

  it('applies the server copy right away when a push is rejected', async () => {
    const a = device();
    const b = device();
    const label = await a.repos.labels.create('fr', '#000000');
    const goal = await a.repos.goals.save({ labelId: label.id, targetMin: 600, startDate: '2026-12-01', endDate: '2026-12-31' });
    await syncOnce(a.db, server);
    await syncOnce(b.db, server);

    at(5_000_000);
    await a.repos.goals.save({ ...goal, targetMin: 900 });
    await syncOnce(a.db, server);
    at(4_000_000); // B's clock is behind
    await b.repos.goals.save({ ...goal, targetMin: 300 });

    await pushPending(b.db, server);
    expect((await b.repos.goals.list())[0].targetMin).toBe(900);
  });

  it('stops a local timer when its task is deleted on another device', async () => {
    const a = device();
    const b = device();
    const label = await a.repos.labels.create('fr', '#000000');
    const task = await a.repos.days.saveTask({ date: '2026-12-11', labelId: label.id, startMin: 0, endMin: 60 });
    await syncOnce(a.db, server);
    await syncOnce(b.db, server);
    await b.repos.activeTimer.commit(startFocus(task.id, DEFAULT_TIMER_SETTINGS, clock), []);

    at(clock + 1000);
    await a.repos.days.deleteTask(task.id);
    await syncOnce(a.db, server);
    await syncOnce(b.db, server);
    expect(await b.repos.activeTimer.get()).toBeNull();
    // The timer itself never syncs.
    expect([...server.records.keys()].some((k) => k.startsWith('activeTimer'))).toBe(false);
  });

  it('moves tracking from labels to tasks in data from a device that has not updated', async () => {
    const remote = (kind: RemoteChange['kind'], id: string, data: Record<string, unknown>) =>
      server.records.set(`${kind}/${id}`, { kind, id, updatedAt: 1, deleted: false, data, rev: ++server.rev });
    remote('label', 'lbl:lunch', { id: 'lbl:lunch', name: 'lunch', color: '#000', tracked: false });
    remote('routineTask', 'r1', { id: 'r1', routineId: 'default', labelId: 'lbl:lunch', startMin: 720, endMin: 780 });

    const b = device();
    await syncOnce(b.db, server);
    expect((await b.db.routineTasks.get('r1'))?.tracked).toBe(false);
    expect(await b.db.labels.get('lbl:lunch')).not.toHaveProperty('tracked');

    await syncOnce(b.db, server);
    expect(server.records.get('routineTask/r1')?.data).toMatchObject({ tracked: false });
    expect(server.records.get('label/lbl:lunch')?.data).not.toHaveProperty('tracked');
  });
});
