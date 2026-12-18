// FR-14: time in apps, from when their screens came to the front and left it (Android usage events).
import { focusSummary, shiftDate } from './focusHistory';
import { MIN_GAP_MIN } from './timeline';
import { rangesOverlap, type TimeRange } from './time';
import type { ISODate } from './types';

/** One of an app's screens (`activity`) came to the front or left it. */
export interface AppEvent {
  at: number; // epoch ms
  app: string; // package name
  kind: 'start' | 'stop';
  activity: string;
}

/** A time an app was on screen, epoch ms. */
export interface AppSession {
  app: string;
  start: number;
  end: number;
}

const MIN_MS = 60_000;
/** Gaps this short between an app's sessions are moves between its screens. */
const SAME_SESSION_MS = MIN_MS;
/** Sessions of one app this close together make one stretch of it. */
const STRETCH_GAP_MIN = 5;
/** A stretch shorter than this isn't suggested as a task. */
export const MIN_STRETCH_MIN = 15;
const ROUND_MIN = 5;

/**
 * When each app was on screen, from `from` to `to`: from one of its screens coming to the front
 * until none of them is. One app is in front at a time, so another app's screen coming to the
 * front ends it. Gaps under a minute, moving between an app's own screens, are joined.
 */
export function appSessions(events: readonly AppEvent[], from: number, to: number): AppSession[] {
  const sorted = events.filter((e) => e.at >= from && e.at <= to).sort((a, b) => a.at - b.at);
  const sessions: AppSession[] = [];
  let current: { app: string; start: number; open: Set<string> } | null = null;
  const close = (at: number) => {
    if (current && at > current.start) sessions.push({ app: current.app, start: current.start, end: at });
    current = null;
  };

  sorted.forEach((e, i) => {
    if (e.kind === 'start') {
      if (current && current.app !== e.app) close(e.at);
      current ??= { app: e.app, start: e.at, open: new Set() };
      current.open.add(e.activity);
    } else if (current?.app === e.app) {
      current.open.delete(e.activity);
      if (current.open.size === 0) close(e.at);
    } else if (i === 0) {
      // On screen since before `from`: the first thing seen is it leaving.
      sessions.push({ app: e.app, start: from, end: e.at });
    }
  });
  close(to);

  const joined: AppSession[] = [];
  for (const s of sessions) {
    const last = joined.at(-1);
    if (last?.app === s.app && s.start - last.end < SAME_SESSION_MS) last.end = Math.max(last.end, s.end);
    else joined.push({ ...s });
  }
  return joined;
}

/** Epoch ms of `min` minutes into `date`, local time. 1440 is the next midnight. */
export function atMinute(date: ISODate, min: number): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, 0, min).getTime();
}

/** Minutes each app was on screen from `from` to `to` (epoch ms). */
export function minutesByApp(sessions: readonly AppSession[], from: number, to: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of sessions) {
    const ms = Math.min(s.end, to) - Math.max(s.start, from);
    if (ms > 0) out.set(s.app, (out.get(s.app) ?? 0) + ms / MIN_MS);
  }
  return out;
}

/** Each app's minutes on each of `dates`. */
export function dailyAppMinutes(sessions: readonly AppSession[], dates: readonly ISODate[]): Map<ISODate, Map<string, number>> {
  return new Map(dates.map((d) => [d, minutesByApp(sessions, atMinute(d, 0), atMinute(d, 1440))]));
}

/** A stretch of time in one app, as times of day. */
export interface AppStretch extends TimeRange {
  app: string;
}

/**
 * FR-14.3: stretches of one app worth adding as a task, within `range` of `date`: the app's
 * sessions joined across gaps under 5 minutes, rounded to 5 minutes, kept within the range, and
 * at least 15 minutes long. Where two overlap, the longer is kept. In time order.
 */
export function appStretches(sessions: readonly AppSession[], date: ISODate, range: TimeRange): AppStretch[] {
  const from = atMinute(date, range.startMin);
  const to = atMinute(date, range.endMin);
  const byApp = new Map<string, [number, number][]>();
  for (const s of [...sessions].sort((a, b) => a.start - b.start)) {
    const start = Math.max(s.start, from);
    const end = Math.min(s.end, to);
    if (end <= start) continue;
    const spans = byApp.get(s.app) ?? [];
    const last = spans.at(-1);
    if (last && start - last[1] < STRETCH_GAP_MIN * MIN_MS) last[1] = Math.max(last[1], end);
    else spans.push([start, end]);
    byApp.set(s.app, spans);
  }

  // Minutes from the start of the day, counted from the range's start, rounded and kept within it.
  const minuteOf = (t: number) => {
    const min = range.startMin + Math.round((t - from) / MIN_MS / ROUND_MIN) * ROUND_MIN;
    return Math.min(range.endMin, Math.max(range.startMin, min));
  };
  const candidates: AppStretch[] = [];
  for (const [app, spans] of byApp) {
    for (const [s, e] of spans) {
      const stretch = { app, startMin: minuteOf(s), endMin: minuteOf(e) };
      if (stretch.endMin - stretch.startMin >= MIN_STRETCH_MIN) candidates.push(stretch);
    }
  }

  const len = (r: TimeRange) => r.endMin - r.startMin;
  const kept: AppStretch[] = [];
  for (const c of candidates.sort((a, b) => len(b) - len(a))) {
    if (!kept.some((k) => rangesOverlap(k, c))) kept.push(c);
  }
  return kept.sort((a, b) => a.startMin - b.startMin);
}

/** A stretch of unknown time, split around app stretches in it: what's left stays unknown. */
export type GapPiece = { kind: 'unknown'; range: TimeRange } | { kind: 'app'; stretch: AppStretch };

/** `range` with the `stretches` in it, in time order. Unknown pieces under 15 minutes are left out. */
export function gapPieces(range: TimeRange, stretches: readonly AppStretch[]): GapPiece[] {
  const pieces: GapPiece[] = [];
  let at = range.startMin;
  const unknown = (endMin: number) => {
    if (endMin - at >= MIN_GAP_MIN) pieces.push({ kind: 'unknown', range: { startMin: at, endMin } });
  };
  for (const s of [...stretches].sort((a, b) => a.startMin - b.startMin)) {
    unknown(s.startMin);
    pieces.push({ kind: 'app', stretch: s });
    at = Math.max(at, s.endMin);
  }
  unknown(range.endMin);
  return pieces;
}

/** FR-14.4, FR-15.4: days in Stats → Apps and Sites. Also enough for the 7-day average. */
export const USAGE_DAYS = 14;

/** The days in Stats → Apps and Sites, today last. */
export function usageDates(today: ISODate): ISODate[] {
  return Array.from({ length: USAGE_DAYS }, (_, i) => shiftDate(today, i - USAGE_DAYS + 1));
}

/** FR-14.4, FR-15.4: an app's or a site's line in Stats. */
export interface UsageRow {
  id: string;
  name: string;
  todayMin: number;
  /** Average a day over the 7 days before today. */
  average7Min: number;
  /** Minutes on each of `usageDates(today)`, today last. */
  last14: number[];
}

/**
 * FR-14.4, FR-15.4: lines for Stats from minutes per app or site on each day: the ones in `only`
 * (null: all) used a minute or more on one of the days, most used first, at most `max`.
 */
export function usageRows(
  byDate: ReadonlyMap<ISODate, Record<string, number>>,
  today: ISODate,
  names: Record<string, string>,
  only: readonly string[] | null,
  max: number,
): UsageRow[] {
  const dates = usageDates(today);
  const ids = new Set(dates.flatMap((d) => Object.keys(byDate.get(d) ?? {})));
  return [...ids]
    .filter((id) => only === null || only.includes(id))
    .map((id) => {
      const days = dates.map((date) => ({ date, focusSec: (byDate.get(date)?.[id] ?? 0) * 60 }));
      const summary = focusSummary(days, today);
      return {
        id,
        name: names[id] ?? id,
        todayMin: summary.todayMin,
        average7Min: summary.average7Min,
        last14: days.map((d) => d.focusSec / 60),
      };
    })
    .filter((r) => r.last14.some((m) => m >= 1))
    .sort((a, b) => b.average7Min - a.average7Min || b.todayMin - a.todayMin)
    .slice(0, max);
}
