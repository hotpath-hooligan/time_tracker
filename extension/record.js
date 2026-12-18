// The extension's logic, apart from the chrome.* calls in background.js, so it can be tested.

/** @typedef {{ site: string, start: number, end: number }} Span A time a site was in front of the user, epoch ms. */
/** @typedef {{ at: number, kind: 'lock' | 'unlock' }} LockEvent When the computer was locked and unlocked. */
/** @typedef {{ site: string, start: number, seen: number }} Open The span still going. `seen`: when it last was. */
/** @typedef {{ spans: Span[], locks: LockEvent[] }} Day What was recorded on one day, by when each thing began. */
/** @typedef {{ site: string, at: number }} Visit A page opened, from the browser's history. */

/** No input for this long is idle, unless the tab is playing sound. */
export const IDLE_SEC = 120;
/** How often the open span is marked as still going. */
export const BEAT_MIN = 1;
/** An open span not marked for this long ended when it last was: the browser was closed or the computer slept. */
export const STALE_MS = 3 * 60_000;
/** Spans of one site this close together are joined, as when focus leaves the browser for a moment. */
export const JOIN_MS = 15_000;
/** Shorter spans are dropped, such as tabs passed on the way to another. */
export const MIN_SPAN_MS = 1_000;
/** Days older than this are deleted. */
export const DAYS_KEPT = 120;

const DAY_MS = 24 * 60 * 60_000;

/**
 * The site of a page: its host name without "www.". Null for pages that aren't on the web, such as
 * the new tab page or settings.
 * @param {string | undefined} url
 * @returns {string | null}
 */
export function siteOf(url) {
  if (!url) return null;
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol !== 'http:' && protocol !== 'https:') return null;
    return hostname.replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

/**
 * Moves the open span on to `site` at `now`; null: nothing is in front of the user. A span that ends
 * now ends at `endAt`, which is earlier when idle is noticed after the fact.
 * @param {Open | null} open
 * @param {string | null} site
 * @param {number} now
 * @param {number} [endAt]
 * @returns {{ open: Open | null, ended: Span[] }}
 */
export function step(open, site, now, endAt = now) {
  /** @type {Span[]} */
  const ended = [];
  if (open && now - open.seen > STALE_MS) {
    ended.push({ site: open.site, start: open.start, end: open.seen });
    open = null;
  }
  if (open && open.site === site) return { open: { ...open, seen: now }, ended };
  if (open) ended.push({ site: open.site, start: open.start, end: Math.max(open.start, Math.min(endAt, now)) });
  return {
    open: site ? { site, start: now, seen: now } : null,
    ended: ended.filter((s) => s.end - s.start >= MIN_SPAN_MS),
  };
}

/**
 * The storage key of the day `at` is on, local time.
 * @param {number} at
 */
export function dayKey(at) {
  const d = new Date(at);
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `day:${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * The keys of the days with anything from `from` to `to` in them: from the day before `from`,
 * since spans are kept on the day they began.
 * @param {number} from
 * @param {number} to
 */
export function dayKeys(from, to) {
  const keys = [];
  const d = new Date(from - DAY_MS);
  d.setHours(12, 0, 0, 0); // noon, clear of clock changes
  const last = dayKey(to);
  for (;;) {
    const key = dayKey(d.getTime());
    keys.push(key);
    if (key >= last) return keys;
    d.setDate(d.getDate() + 1);
  }
}

/** @returns {Day} */
export function emptyDay() {
  return { spans: [], locks: [] };
}

/**
 * Adds `span` to `day`, joined to the last span if it's the same site and close after it.
 * @param {Day} day
 * @param {Span} span
 */
export function addSpan(day, span) {
  const last = day.spans.at(-1);
  if (last && last.site === span.site && span.start - last.end <= JOIN_MS) last.end = Math.max(last.end, span.end);
  else day.spans.push({ ...span });
}

/**
 * Spans from `from` to `to` cut to fit it, the open one included, in time order.
 * @param {Day[]} days
 * @param {Open | null} open
 * @param {number} from
 * @param {number} to
 * @param {number} now
 * @returns {Span[]}
 */
export function spansIn(days, open, from, to, now) {
  const all = days.flatMap((d) => d.spans);
  if (open) all.push({ site: open.site, start: open.start, end: now - open.seen > STALE_MS ? open.seen : now });
  return all
    .map((s) => ({ site: s.site, start: Math.max(s.start, from), end: Math.min(s.end, to) }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start);
}

/**
 * Locks and unlocks from `from` to `to`, in time order.
 * @param {Day[]} days
 * @param {number} from
 * @param {number} to
 * @returns {LockEvent[]}
 */
export function locksIn(days, from, to) {
  return days
    .flatMap((d) => d.locks)
    .filter((e) => e.at >= from && e.at <= to)
    .sort((a, b) => a.at - b.at);
}

/**
 * Whether a visit from the browser's history is a page the user opened on this computer: not a
 * reload, a frame inside a page, or a visit synced from another device.
 * @param {chrome.history.VisitItem} visit
 */
export function isOpened(visit) {
  return visit.isLocal !== false && !['reload', 'auto_subframe', 'manual_subframe'].includes(visit.transition);
}

/**
 * Whether a storage key is a day older than DAYS_KEPT.
 * @param {string} key
 * @param {number} now
 */
export function isOldDay(key, now) {
  return key.startsWith('day:') && key < dayKey(now - DAYS_KEPT * DAY_MS);
}
