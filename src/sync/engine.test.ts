import 'fake-indexeddb/auto';
import { MAX_BODY_BYTES } from '../../shared/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRepositories } from '../db/repositories';
import { TimeTrackerDB } from '../db/schema';
import { startFocus } from '../domain/timer';
import { DEFAULT_TIMER_SETTINGS } from '../domain/types';
import { getSyncState, pullRemote, pushPending, syncOnce } from './engine';
import { ClearedError, KEPT_ON_CLEAR, type PullResponse, type PushResponse, type RemoteChange, type SyncApi } from './protocol';

/** In-memory server with the same rules as server/src/sync.ts: per-user rev, last write wins, clearing. */
class FakeServer implements SyncApi {
  rev = 0;
  clearedRev = 0;
  records = new Map<string, Required<RemoteChange>>();
  pageSize = Infinity;
  onPush?: () => Promise<void>;

  clear() {
    this.clearedRev = ++this.rev;
    for (const [key, r] of this.records) if (r.kind !== KEPT_ON_CLEAR) this.records.delete(key);
  }

  async push(changes: RemoteChange[], clearedRev = 0): Promise<PushResponse> {
    await this.onPush?.();
    if (clearedRev !== this.clearedRev) throw new ClearedError();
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
    const { clearedRev } = this;
    return { changes: structuredClone(page), rev: page.at(-1)?.rev ?? since, hasMore: all.length > n, clearedRev };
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
  it('copies labels, days, and settings to a second device', async () => {
    const a = device();
    const b = device();
    const label = await a.repos.labels.create('learn_french', '#4f46e5');
    for (const date of ['2026-12-11', '2026-12-12']) {
      await a.repos.days.saveTask({ date, labelId: label.id, startMin: 420, endMin: 480 });
    }
    await a.repos.settings.setTimer({ ...DEFAULT_TIMER_SETTINGS, focusMin: 50 });

    const pushed = await syncOnce(a.db, server);
    expect(pushed.pushed).toBe(4); // label, 2 day tasks, settings
    expect(await a.db.pendingChanges.count()).toBe(0);

    const pulled = await syncOnce(b.db, server);
    expect(pulled.applied).toBe(pushed.pushed);
    expect((await b.repos.labels.list()).map((l) => l.name)).toEqual(['learn_french']);
    expect(await b.repos.days.listTasks('2026-12-12')).toHaveLength(1);
    expect((await b.repos.settings.getTimer()).focusMin).toBe(50);
    expect(await b.db.pendingChanges.count()).toBe(0); // applying doesn't create new changes
    expect((await getSyncState(b.db)).lastRev).toBe(server.rev);
  });

  it('does not duplicate a label two offline devices create with the same name (FR-11.6)', async () => {
    const a = device();
    const b = device();
    at(2_000_000);
    await a.repos.labels.create('fr', '#000000');
    at(2_000_500);
    await b.repos.labels.create('FR', '#ffffff');

    await syncOnce(a.db, server);
    await syncOnce(b.db, server);
    await syncOnce(a.db, server);

    for (const d of [a, b]) expect((await d.repos.labels.list()).map((l) => l.name)).toEqual(['FR']);
  });

  it('keeps the later edit when two devices change the same record (last write wins)', async () => {
    const a = device();
    const b = device();
    const label = await a.repos.labels.create('fr', '#000000');
    const goal = await a.repos.goals.save({ labelId: label.id, startDate: '2026-12-01', endDate: '2026-12-31' });
    await syncOnce(a.db, server);
    await syncOnce(b.db, server);

    at(3_000_000);
    await a.repos.goals.save({ ...goal, endDate: '2027-01-09' });
    at(3_000_100);
    await b.repos.goals.save({ ...goal, endDate: '2027-01-12' }); // later

    await syncOnce(b.db, server);
    await syncOnce(a.db, server); // A's older edit is rejected and replaced by B's
    for (const d of [a, b]) expect((await d.repos.goals.list())[0].endDate).toBe('2027-01-12');
    expect(await a.db.pendingChanges.count()).toBe(0);
  });

  it('syncs deletes and does not let an older edit bring a record back', async () => {
    const a = device();
    const b = device();
    const label = await a.repos.labels.create('fr', '#000000');
    const goal = await a.repos.goals.save({ labelId: label.id, startDate: '2026-12-01', endDate: '2026-12-31' });
    await syncOnce(a.db, server);
    await syncOnce(b.db, server);

    at(3_000_000);
    await b.repos.goals.save({ ...goal, endDate: '2027-01-09' }); // older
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
    const goal = await a.repos.goals.save({ labelId: label.id, startDate: '2026-12-01', endDate: '2026-12-31' });
    await syncOnce(a.db, server);
    await syncOnce(b.db, server);

    at(3_000_000);
    await a.repos.goals.save({ ...goal, endDate: '2027-01-09' });
    await syncOnce(a.db, server);
    at(3_000_100);
    await b.repos.goals.save({ ...goal, endDate: '2027-01-12' }); // newer, not yet pushed

    // Pull only, as if the push failed: B's newer pending edit survives.
    await pullRemote(b.db, server);
    expect((await b.repos.goals.list())[0].endDate).toBe('2027-01-12');
    expect(await b.db.pendingChanges.count()).toBe(1);
  });

  it('keeps a pending change that was edited again while its push was in flight', async () => {
    const a = device();
    const label = await a.repos.labels.create('fr', '#000000');
    const task = await a.repos.days.saveTask({ date: '2026-12-11', labelId: label.id, startMin: 420, endMin: 480 });
    server.onPush = async () => {
      server.onPush = undefined;
      at(clock + 10);
      await a.repos.days.saveTask({ ...task, endMin: 490 }); // edit during the request
    };

    await syncOnce(a.db, server);
    // The second round pushed the newer edit, so nothing is left and the server has it.
    expect(await a.db.pendingChanges.count()).toBe(0);
    expect(server.records.get(`dayTask/${task.id}`)?.data).toMatchObject({ endMin: 490 });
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
    expect(Math.max(...sizes)).toBeLessThan(MAX_BODY_BYTES);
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
    const goal = await a.repos.goals.save({ labelId: label.id, startDate: '2026-12-01', endDate: '2026-12-31' });
    await syncOnce(a.db, server);
    await syncOnce(b.db, server);

    at(5_000_000);
    await a.repos.goals.save({ ...goal, endDate: '2027-01-09' });
    await syncOnce(a.db, server);
    at(4_000_000); // B's clock is behind
    await b.repos.goals.save({ ...goal, endDate: '2027-01-03' });

    await pushPending(b.db, server);
    expect((await b.repos.goals.list())[0].endDate).toBe('2027-01-09');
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
    remote('dayTask', 'd1', { id: 'd1', date: '2026-12-11', labelId: 'lbl:lunch', startMin: 720, endMin: 780 });

    const b = device();
    await syncOnce(b.db, server);
    expect((await b.db.dayTasks.get('d1'))?.tracked).toBe(false);
    expect(await b.db.labels.get('lbl:lunch')).not.toHaveProperty('tracked');

    await syncOnce(b.db, server);
    expect(server.records.get('dayTask/d1')?.data).toMatchObject({ tracked: false });
    expect(server.records.get('label/lbl:lunch')?.data).not.toHaveProperty('tracked');
  });
});

describe('clearing all data (FR-10.9)', () => {
  /** A device with a label, a task with a focus session, a goal, a checklist and its own timer lengths. */
  async function filledDevice() {
    const d = device();
    const label = await d.repos.labels.create('fr', '#000000');
    const task = await d.repos.days.saveTask({ date: '2026-12-11', labelId: label.id, startMin: 0, endMin: 60 });
    await d.repos.activeTimer.commit(null, [{ dayTaskId: task.id, startedAt: 1, endedAt: 60_001, focusSec: 60 }]);
    await d.repos.goals.save({ labelId: label.id, startDate: '2026-12-01', endDate: '2026-12-31' });
    const list = await d.repos.todos.createList('Groceries');
    await d.repos.todos.addItem(list.id, 'milk');
    await d.repos.settings.setTimer({ ...DEFAULT_TIMER_SETTINGS, focusMin: 50 });
    return { ...d, label, task };
  }
  const dataTables = (db: TimeTrackerDB) => [db.labels, db.dayTasks, db.focusSessions, db.goals, db.todoLists, db.todoItems];
  const counts = (db: TimeTrackerDB) => Promise.all(dataTables(db).map((t) => t.count()));
  const EMPTY = [0, 0, 0, 0, 0, 0];

  it('empties every device with no change records, and keeps the timer lengths', async () => {
    const a = await filledDevice();
    const b = device();
    await syncOnce(a.db, server);
    await syncOnce(b.db, server);
    expect(await counts(b.db)).toEqual([1, 1, 1, 1, 1, 1]);

    server.clear();
    const push = vi.spyOn(server, 'push');
    for (const d of [a, b]) {
      await syncOnce(d.db, server);
      expect(await counts(d.db)).toEqual(EMPTY);
      expect(await d.db.pendingChanges.count()).toBe(0);
      expect(await d.db.tombstones.count()).toBe(0);
      expect((await d.repos.settings.getTimer()).focusMin).toBe(50);
    }
    expect(push).not.toHaveBeenCalled();
    expect([...server.records.keys()]).toEqual(['settings/timer']);
  });

  it('does not bring data back from a device that was offline, but keeps its timer lengths', async () => {
    const a = await filledDevice();
    const b = device();
    await syncOnce(a.db, server);
    await syncOnce(b.db, server);
    at(clock + 1000);
    await b.repos.days.saveTask({ ...a.task, endMin: 90 });
    await b.repos.labels.create('work', '#000000');
    await b.repos.settings.setTimer({ ...DEFAULT_TIMER_SETTINGS, focusMin: 40 });

    server.clear();
    await syncOnce(b.db, server);

    expect(await counts(b.db)).toEqual(EMPTY);
    expect([...server.records.keys()]).toEqual(['settings/timer']);
    expect(server.records.get('settings/timer')?.data).toMatchObject({ focusMin: 40 });
    expect(await b.db.pendingChanges.count()).toBe(0);
  });

  it('syncs what is added after a clear, and can be cleared again', async () => {
    const a = await filledDevice();
    const b = device();
    await syncOnce(a.db, server);
    await syncOnce(b.db, server);
    for (let i = 0; i < 2; i++) {
      server.clear();
      await syncOnce(a.db, server);
      await a.repos.labels.create('fr', '#ffffff'); // the same id as before the clear
      await syncOnce(a.db, server);
      await syncOnce(b.db, server);
      expect((await b.repos.labels.list()).map((l) => l.color)).toEqual(['#ffffff']);
      expect(await b.db.dayTasks.count()).toBe(0);
    }
  });

  it('keeps what was added on a new device before its first sync', async () => {
    const a = await filledDevice();
    await syncOnce(a.db, server);
    server.clear();

    const b = device();
    await b.repos.labels.create('work', '#000000');
    const onCleared = vi.fn();
    await syncOnce(b.db, server, onCleared);

    expect(onCleared).not.toHaveBeenCalled();
    expect((await b.repos.labels.list()).map((l) => l.name)).toEqual(['work']);
    expect(server.records.has('label/lbl:work')).toBe(true);
  });

  it('clears a device that last synced before clearing existed', async () => {
    const a = await filledDevice();
    await syncOnce(a.db, server);
    await syncOnce(a.db, server); // such an app pushed first, so it has pulled its own changes
    await a.db.syncState.toCollection().modify((s) => void delete s.clearedRev);

    server.clear();
    await syncOnce(a.db, server);
    expect(await counts(a.db)).toEqual(EMPTY);
  });

  it('drops what it already pulled when the clear comes between two pages', async () => {
    const a = await filledDevice();
    await syncOnce(a.db, server);
    const b = device();
    server.pageSize = 2;
    const pull = server.pull.bind(server);
    let pages = 0;
    server.pull = async (since, limit) => {
      if (++pages === 2) server.clear();
      return pull(since, limit);
    };
    await syncOnce(b.db, server);
    expect(await counts(b.db)).toEqual(EMPTY);
    expect((await b.repos.settings.getTimer()).focusMin).toBe(50);
  });

  it('removes a running timer and says so, once', async () => {
    const a = await filledDevice();
    await syncOnce(a.db, server);
    await a.repos.activeTimer.commit(startFocus(a.task.id, DEFAULT_TIMER_SETTINGS, clock), []);

    server.clear();
    const onCleared = vi.fn();
    await syncOnce(a.db, server, onCleared);
    expect(await a.repos.activeTimer.get()).toBeNull();
    await syncOnce(a.db, server, onCleared);
    expect(onCleared).toHaveBeenCalledTimes(1);
  });

  it('works with a server that cannot clear yet', async () => {
    const a = await filledDevice();
    const pull = server.pull.bind(server);
    server.pull = async (since, limit) => ({ ...(await pull(since, limit)), clearedRev: undefined });
    await syncOnce(a.db, server);
    await syncOnce(a.db, server);
    expect(await counts(a.db)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(await a.db.pendingChanges.count()).toBe(0);
  });
});
