// Records which site is in front of the user, and when the computer is locked, for the Time Tracker
// app to read through content.js. Nothing is sent anywhere else.
//
// Chrome stops this worker when it's quiet, so nothing is kept in memory: every event runs
// `check()`, which looks at the browser as it is now and moves the open span on.
import {
  BEAT_MIN,
  IDLE_SEC,
  addSpan,
  dayKey,
  dayKeys,
  emptyDay,
  isOldDay,
  isOpened,
  locksIn,
  siteOf,
  spansIn,
  step,
} from './record.js';

/** @typedef {import('./record.js').Day} Day */
/** @typedef {import('./record.js').Open} Open */
/** @typedef {import('./record.js').Span} Span */
/** @typedef {import('./record.js').LockEvent} LockEvent */

chrome.idle.setDetectionInterval(IDLE_SEC);

/** Changes to storage run one at a time, in order. */
let queue = Promise.resolve();
/**
 * @template T
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
function serial(fn) {
  const run = queue.then(fn);
  queue = run.then(
    () => {},
    (err) => console.error(err),
  );
  return run;
}

/** The site in front of the user, or null: no browser window focused, idle, or locked. */
async function inFront() {
  const state = await chrome.idle.queryState(IDLE_SEC);
  if (state === 'locked') return null;
  /** @type {chrome.windows.Window | null} */
  let win = null;
  try {
    win = await chrome.windows.getLastFocused({ populate: true, windowTypes: ['normal', 'popup', 'app'] });
  } catch {
    return null; // no windows
  }
  if (!win.focused) return null;
  const tab = win.tabs?.find((t) => t.active);
  if (!tab || (state === 'idle' && !tab.audible)) return null;
  return siteOf(tab.url);
}

/**
 * @param {string[]} keys
 * @returns {Promise<Record<string, Day>>}
 */
async function readDays(keys) {
  const stored = await chrome.storage.local.get(keys);
  return Object.fromEntries(keys.map((k) => [k, /** @type {Day | undefined} */ (stored[k]) ?? emptyDay()]));
}

/** @returns {Promise<Open | null>} */
async function readOpen() {
  const { open } = await chrome.storage.local.get('open');
  return /** @type {Open | null | undefined} */ (open) ?? null;
}

/**
 * Moves the open span on to what's in front of the user now. `endAt`: when it ended, if it did.
 * @param {number} [endAt]
 */
function check(endAt) {
  return serial(async () => {
    const now = Date.now();
    const site = await inFront();
    const { open, ended } = step(await readOpen(), site, now, endAt ?? now);
    if (ended.length > 0) {
      const days = await readDays([...new Set(ended.map((s) => dayKey(s.start)))]);
      for (const s of ended) addSpan(days[dayKey(s.start)], s);
      await chrome.storage.local.set(days);
    }
    await chrome.storage.local.set({ open });
  });
}

/** @param {`${chrome.idle.IdleState}`} state */
function onIdleState(state) {
  void serial(async () => {
    const { idleState } = await chrome.storage.local.get('idleState');
    /** @type {LockEvent['kind'] | null} */
    let kind = null;
    if (state === 'locked' && idleState !== 'locked') kind = 'lock';
    if (state !== 'locked' && idleState === 'locked') kind = 'unlock';
    if (kind) {
      const at = Date.now();
      const key = dayKey(at);
      const days = await readDays([key]);
      days[key].locks.push({ at, kind });
      await chrome.storage.local.set(days);
    }
    await chrome.storage.local.set({ idleState: state });
  });
  // Idle begins when input stopped, IDLE_SEC before Chrome says so.
  void check(state === 'idle' ? Date.now() - IDLE_SEC * 1000 : undefined);
}

/** Sets the heartbeat, deletes old days, and notes when recording began. */
function start() {
  void chrome.alarms.create('beat', { periodInMinutes: BEAT_MIN });
  void serial(async () => {
    const all = await chrome.storage.local.get(null);
    const now = Date.now();
    const old = Object.keys(all).filter((k) => isOldDay(k, now));
    if (old.length > 0) await chrome.storage.local.remove(old);
    if (!all.since) await chrome.storage.local.set({ since: now });
  });
  void check();
}

chrome.runtime.onInstalled.addListener(start);
chrome.runtime.onStartup.addListener(start);
chrome.alarms.onAlarm.addListener(() => void check());
chrome.idle.onStateChanged.addListener(onIdleState);
chrome.windows.onFocusChanged.addListener(() => void check());
chrome.windows.onRemoved.addListener(() => void check());
chrome.tabs.onActivated.addListener(() => void check());
chrome.tabs.onUpdated.addListener((_id, change, tab) => {
  if (tab.active && (change.url !== undefined || change.audible !== undefined)) void check();
});

// The app's questions, passed on by content.js. See src/platform/browserUse.ts.

/**
 * @param {unknown} params
 * @returns {{ from: number, to: number }}
 */
function range(params) {
  const { from, to } = /** @type {{ from?: unknown, to?: unknown }} */ (params ?? {});
  if (typeof from !== 'number' || typeof to !== 'number' || !(to > from)) throw new Error('Bad range');
  if (to - from > 400 * 24 * 60 * 60_000) throw new Error('Range too long');
  return { from, to };
}

/**
 * @param {string} method
 * @param {unknown} params
 */
async function answer(method, params) {
  switch (method) {
    case 'hello': {
      const { since } = await chrome.storage.local.get('since');
      return { version: chrome.runtime.getManifest().version, since: since ?? Date.now() };
    }
    case 'usage': {
      const { from, to } = range(params);
      return serial(async () => {
        const days = Object.values(await readDays(dayKeys(from, to)));
        const { since } = await chrome.storage.local.get('since');
        return {
          spans: spansIn(days, await readOpen(), from, to, Date.now()),
          locks: locksIn(days, from, to),
          since: since ?? Date.now(),
        };
      });
    }
    case 'visits': {
      const { from, to } = range(params);
      const pages = await chrome.history.search({ text: '', startTime: from, endTime: to, maxResults: 100_000 });
      const visits = await Promise.all(
        pages.map(async (page) => {
          const site = siteOf(page.url);
          if (!site || !page.url) return [];
          return (await chrome.history.getVisits({ url: page.url }))
            .filter((v) => isOpened(v) && v.visitTime !== undefined && v.visitTime >= from && v.visitTime <= to)
            .map((v) => ({ site, at: Math.round(/** @type {number} */ (v.visitTime)) }));
        }),
      );
      return { visits: visits.flat().sort((a, b) => a.at - b.at) };
    }
    default:
      throw new Error(`Unknown method: ${method}`);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !sender.tab) return false; // only content.js
  const { method, params } = /** @type {{ method: string, params: unknown }} */ (msg);
  answer(method, params).then(
    (result) => respond({ result }),
    (err) => respond({ error: err instanceof Error ? err.message : String(err) }),
  );
  return true; // responds later
});
