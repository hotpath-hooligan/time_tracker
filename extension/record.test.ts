import { describe, expect, it } from 'vitest';
import {
  IDLE_SEC,
  STALE_MS,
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

const MIN = 60_000;
const at = (h: number, m = 0, day = 18) => new Date(2026, 11, day, h, m).getTime();

describe('siteOf', () => {
  it('is the host name without www', () => {
    expect(siteOf('https://www.youtube.com/watch?v=1')).toBe('youtube.com');
    expect(siteOf('https://mail.google.com/mail/u/0/')).toBe('mail.google.com');
    expect(siteOf('http://localhost:5173/#/today')).toBe('localhost');
  });

  it('is null for pages not on the web', () => {
    expect(siteOf('chrome://newtab/')).toBeNull();
    expect(siteOf('chrome-extension://abc/page.html')).toBeNull();
    expect(siteOf('file:///home/me/a.pdf')).toBeNull();
    expect(siteOf('not a url')).toBeNull();
    expect(siteOf(undefined)).toBeNull();
  });
});

describe('step', () => {
  it('opens a span on a site', () => {
    expect(step(null, 'a.com', at(9))).toEqual({ open: { site: 'a.com', start: at(9), seen: at(9) }, ended: [] });
  });

  it('keeps the span going on the same site', () => {
    const open = { site: 'a.com', start: at(9), seen: at(9) };
    expect(step(open, 'a.com', at(9, 1))).toEqual({ open: { ...open, seen: at(9, 1) }, ended: [] });
  });

  it('ends the span when another site comes to the front', () => {
    const open = { site: 'a.com', start: at(9), seen: at(9, 4) };
    expect(step(open, 'b.com', at(9, 5))).toEqual({
      open: { site: 'b.com', start: at(9, 5), seen: at(9, 5) },
      ended: [{ site: 'a.com', start: at(9), end: at(9, 5) }],
    });
  });

  it('ends the span when idle began, not when it was noticed', () => {
    const open = { site: 'a.com', start: at(9), seen: at(9, 10) };
    const now = at(9, 12);
    expect(step(open, null, now, now - IDLE_SEC * 1000)).toEqual({
      open: null,
      ended: [{ site: 'a.com', start: at(9), end: at(9, 10) }],
    });
  });

  it('never ends a span before it began', () => {
    const open = { site: 'a.com', start: at(9, 11) + 30_000, seen: at(9, 11) + 30_000 };
    expect(step(open, null, at(9, 12), at(9, 10)).ended).toEqual([]);
  });

  it('ends a span not seen for a while when it was last seen, and starts again', () => {
    const open = { site: 'a.com', start: at(9), seen: at(9, 30) };
    const now = at(9, 30) + STALE_MS + MIN;
    expect(step(open, 'a.com', now)).toEqual({
      open: { site: 'a.com', start: now, seen: now },
      ended: [{ site: 'a.com', start: at(9), end: at(9, 30) }],
    });
  });

  it('drops spans under a second', () => {
    const open = { site: 'a.com', start: at(9), seen: at(9) };
    expect(step(open, 'b.com', at(9) + 500).ended).toEqual([]);
  });
});

describe('addSpan', () => {
  it('joins spans of one site a moment apart', () => {
    const day = emptyDay();
    addSpan(day, { site: 'a.com', start: at(9), end: at(9, 5) });
    addSpan(day, { site: 'a.com', start: at(9, 5) + 5_000, end: at(9, 20) });
    addSpan(day, { site: 'b.com', start: at(9, 20), end: at(9, 25) });
    addSpan(day, { site: 'a.com', start: at(9, 25), end: at(9, 30) });
    expect(day.spans).toEqual([
      { site: 'a.com', start: at(9), end: at(9, 20) },
      { site: 'b.com', start: at(9, 20), end: at(9, 25) },
      { site: 'a.com', start: at(9, 25), end: at(9, 30) },
    ]);
  });

  it('keeps spans of one site minutes apart separate', () => {
    const day = emptyDay();
    addSpan(day, { site: 'a.com', start: at(9), end: at(9, 5) });
    addSpan(day, { site: 'a.com', start: at(9, 10), end: at(9, 20) });
    expect(day.spans).toHaveLength(2);
  });
});

describe('days', () => {
  it('keys days by local date', () => {
    expect(dayKey(at(0, 0))).toBe('day:2026-12-18');
    expect(dayKey(at(23, 59))).toBe('day:2026-12-18');
  });

  it('reads from the day before, for spans that began then', () => {
    expect(dayKeys(at(0, 0, 18), at(0, 0, 19))).toEqual(['day:2026-12-17', 'day:2026-12-18', 'day:2026-12-19']);
    expect(dayKeys(at(9, 0, 30), at(9, 0, 31))).toEqual(['day:2026-12-29', 'day:2026-12-30', 'day:2026-12-31']);
  });

  it('finds days to delete', () => {
    const now = at(12);
    expect(isOldDay('day:2026-12-01', now)).toBe(false);
    expect(isOldDay('day:2026-08-01', now)).toBe(true);
    expect(isOldDay('since', now)).toBe(false);
  });
});

describe('spansIn', () => {
  const day = { spans: [{ site: 'a.com', start: at(23, 30, 17), end: at(0, 30) }, { site: 'b.com', start: at(9), end: at(10) }], locks: [] };

  it('cuts spans to the range, in time order', () => {
    expect(spansIn([day], null, at(0), at(9, 30), at(12))).toEqual([
      { site: 'a.com', start: at(0), end: at(0, 30) },
      { site: 'b.com', start: at(9), end: at(9, 30) },
    ]);
  });

  it('includes the open span up to now', () => {
    const open = { site: 'c.com', start: at(11), seen: at(11, 59) };
    expect(spansIn([day], open, at(10, 30), at(24), at(12)).at(-1)).toEqual({ site: 'c.com', start: at(11), end: at(12) });
  });

  it('ends an open span not seen for a while when it was last seen', () => {
    const open = { site: 'c.com', start: at(11), seen: at(11, 10) };
    expect(spansIn([day], open, at(10, 30), at(24), at(12)).at(-1)).toEqual({ site: 'c.com', start: at(11), end: at(11, 10) });
  });
});

describe('locksIn', () => {
  it('keeps locks in the range, in time order', () => {
    const days = [
      { spans: [], locks: [{ at: at(23, 0, 17), kind: 'lock' as const }] },
      { spans: [], locks: [{ at: at(7), kind: 'unlock' as const }, { at: at(1), kind: 'lock' as const }] },
    ];
    expect(locksIn(days, at(0), at(24))).toEqual([
      { at: at(1), kind: 'lock' },
      { at: at(7), kind: 'unlock' },
    ]);
  });
});

describe('isOpened', () => {
  const visit = { id: '1', visitId: '2', referringVisitId: '0', visitTime: at(9), isLocal: true };

  it('keeps pages the user opened here', () => {
    expect(isOpened({ ...visit, transition: 'link' })).toBe(true);
    expect(isOpened({ ...visit, transition: 'typed' })).toBe(true);
  });

  it('leaves out reloads, frames, and other devices', () => {
    expect(isOpened({ ...visit, transition: 'reload' })).toBe(false);
    expect(isOpened({ ...visit, transition: 'auto_subframe' })).toBe(false);
    expect(isOpened({ ...visit, transition: 'link', isLocal: false })).toBe(false);
  });
});
