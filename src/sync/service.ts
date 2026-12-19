import { App as CapacitorApp } from '@capacitor/app';
import { liveQuery, type Subscription } from 'dexie';
import { timer as focusTimer } from '../app/timerService';
import type { TimeTrackerDB } from '../db/schema';
import { isNative } from '../platform';
import { AuthExpiredError, NetworkError, syncApi } from './api';
import { recordSyncError, syncOnce } from './engine';

// FR-11.3: sync at start, on returning to the foreground, when the network comes back, a few
// seconds after a local change, and every 5 minutes. Failures back off from 30 s up to 5 min.

const AFTER_CHANGE_MS = 3_000;
const PERIODIC_MS = 5 * 60_000;
const BACKOFF_START_MS = 30_000;
const BACKOFF_MAX_MS = 5 * 60_000;

export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error' | 'signedOut';

interface Options {
  db: TimeTrackerDB;
  token: string;
  /** Called once when the server rejects the token (FR-10.4). Sync stops until restarted. */
  onAuthExpired: () => void;
}

let stopCurrent: (() => void) | null = null;
let syncNowCurrent: (() => Promise<void>) | null = null;
let status: SyncStatus = 'signedOut';
const listeners = new Set<(s: SyncStatus) => void>();

function setStatus(s: SyncStatus) {
  status = s;
  listeners.forEach((l) => l(s));
}

export const getSyncStatus = () => status;
export function onSyncStatus(listener: (s: SyncStatus) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** FR-11.7 "Sync now". Resolves when the run finishes. Does nothing if sync isn't running. */
export const syncNow = () => syncNowCurrent?.() ?? Promise.resolve();

export function startSync({ db, token, onAuthExpired }: Options): () => void {
  stopSync();
  const api = syncApi(token);
  let stopped = false;
  let running: Promise<void> | null = null;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let backoff = BACKOFF_START_MS;

  const schedule = (ms: number) => {
    if (stopped) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void run(), ms);
  };

  /** One run at a time. A request while running queues exactly one more run. */
  function run(): Promise<void> {
    if (stopped) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      setStatus('syncing');
      try {
        // Clearing removes the timer, so this cancels the alerts it had set.
        await syncOnce(db, api, () => void focusTimer.reconcile());
        backoff = BACKOFF_START_MS;
        setStatus('idle');
        schedule(PERIODIC_MS);
      } catch (err) {
        if (err instanceof AuthExpiredError) {
          stopped = true;
          setStatus('signedOut');
          await recordSyncError(db, 'Signed out. Sign in again to sync.');
          onAuthExpired();
          return;
        }
        const offline = err instanceof NetworkError || (typeof navigator !== 'undefined' && !navigator.onLine);
        await recordSyncError(db, offline ? 'Offline. Changes will sync when you reconnect.' : messageOf(err));
        setStatus(offline ? 'offline' : 'error');
        schedule(backoff);
        backoff = Math.min(backoff * 2, BACKOFF_MAX_MS);
      } finally {
        running = null;
      }
      if (again && !stopped) {
        again = false;
        await run();
      }
    })();
    return running;
  }

  // Local changes: the pending count goes up. Debounced so a burst of edits is one push.
  let lastPending = -1;
  const pendingSub: Subscription = liveQuery(() => db.pendingChanges.count()).subscribe({
    next: (count) => {
      if (count > 0 && count !== lastPending) schedule(AFTER_CHANGE_MS);
      lastPending = count;
    },
    error: (err) => console.error('Pending change watch failed', err),
  });

  const onOnline = () => void run();
  const onVisible = () => {
    if (document.visibilityState === 'visible') void run();
  };
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisible);
  const resumeListener = isNative ? CapacitorApp.addListener('resume', () => void run()) : null;

  syncNowCurrent = () => {
    if (stopped) return Promise.resolve();
    if (timer) clearTimeout(timer);
    return run();
  };

  void run();

  const stop = () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    pendingSub.unsubscribe();
    window.removeEventListener('online', onOnline);
    document.removeEventListener('visibilitychange', onVisible);
    void resumeListener?.then((l) => l.remove());
    if (stopCurrent === stop) {
      stopCurrent = null;
      syncNowCurrent = null;
      setStatus('signedOut');
    }
  };
  stopCurrent = stop;
  return stop;
}

export function stopSync() {
  stopCurrent?.();
}

function messageOf(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Sync failed';
}
