// FR-9.2, FR-9.8, FR-9.9: where a period's time went, and its focus against what was planned.
import { differenceInCalendarDays, parseISO } from 'date-fns';
import { focusByHour, shiftDate } from './focusHistory';
import { totalsByLabel, type LabelTotal } from './labelTotals';
import { periodParts, shiftPeriod, type DateRange, type Period } from './period';
import { MINUTES_PER_DAY, type TimeRange } from './time';
import { dayElapsedMin } from './timeline';
import { timeSpent, wasDone, type SpentDay } from './timeSpent';
import { isSystemLabel } from './systemLabels';
import { isTracked, type DayTask, type FocusSession, type ISODate } from './types';

export interface PeriodInput {
  period: Period;
  today: ISODate;
  nowMin: number;
  /** The first day with anything on it. Days before it say nothing, so they don't count as unknown. */
  since: ISODate;
  /** From the start of the period before this one, to today or the end of this one. */
  tasks: readonly DayTask[];
  sessions: readonly FocusSession[];
  timedTaskId?: string;
}

export interface Figures {
  totalMin: number;
  /** A day, over the days that are over: today would pull it down. null when none are. */
  averageMin: number | null;
  /**
   * How far the average is from the period before's. A period still going compares with the same days
   * of the one before. null when that one wasn't recorded in full.
   */
  changeMin: number | null;
}

export interface LabelFigures extends Figures {
  labelId: string;
  /** Minutes in each part of the period (periodParts). */
  parts: number[];
}

/** One column of the map of the period: a day, or for a year, a month's average day. */
export interface MapColumn extends DateRange {
  /** How much of it has passed, of 1440 minutes. 0 for one still to come, or from before `since`. */
  elapsedMin: number;
  /** A day's blocks are at their time of day. A month's are stacked, as long as their average a day. */
  blocks: (TimeRange & { labelId: string })[];
}

export interface FocusStats extends Figures {
  /** What tracked tasks had planned, up to now. */
  plannedMin: number;
  /** Most focused first. */
  labels: LabelTotal[];
  /** Focus minutes in each part of the period (periodParts). */
  parts: number[];
  /** Focus minutes in each hour of the day. */
  hours: number[];
}

export interface PeriodStats {
  /** Longest first. */
  labels: LabelFigures[];
  unknown: Figures;
  columns: MapColumn[];
  /** null when nothing tracked was planned or done. */
  focus: FocusStats | null;
}

type Minutes = Map<ISODate, number>;

const inRange = (date: ISODate, r: DateRange) => date >= r.from && date <= r.to;
const daysIn = (r: DateRange) => differenceInCalendarDays(parseISO(r.to), parseISO(r.from)) + 1;
const later = (a: ISODate, b: ISODate) => (a > b ? a : b);
const earlier = (a: ISODate, b: ISODate) => (a < b ? a : b);

/** The days that are over in the period, and the days of the one before to compare them with. */
export function comparedDays(
  period: Period,
  since: ISODate,
  today: ISODate,
): { over: DateRange | null; before: DateRange | null } {
  const over = { from: later(period.from, since), to: earlier(period.to, shiftDate(today, -1)) };
  if (over.from > over.to) return { over: null, before: null };
  const previous = shiftPeriod(period, -1);
  if (since > previous.from) return { over, before: null };
  const sameDay = shiftDate(previous.from, daysIn({ from: period.from, to: over.to }) - 1);
  return { over, before: { from: previous.from, to: over.to === period.to ? previous.to : earlier(sameDay, previous.to) } };
}

export function periodStats({ period, today, nowMin, since, tasks, sessions, timedTaskId }: PeriodInput): PeriodStats {
  const { over, before } = comparedDays(period, since, today);
  const figures = (minutes: Minutes | undefined): Figures => {
    const sum = (r: DateRange) => [...(minutes ?? [])].reduce((total, [date, min]) => (inRange(date, r) ? total + min : total), 0);
    const averageMin = over && sum(over) / daysIn(over);
    return {
      totalMin: sum(period),
      averageMin,
      changeMin: averageMin !== null && before ? averageMin - sum(before) / daysIn(before) : null,
    };
  };

  const focusSec: Record<string, number> = {};
  for (const s of sessions) focusSec[s.dayTaskId] = (focusSec[s.dayTaskId] ?? 0) + s.focusSec;
  const doneOn = new Map<ISODate, DayTask[]>();
  for (const t of tasks) {
    if (!wasDone(t, focusSec, timedTaskId)) continue;
    const day = doneOn.get(t.date);
    if (day) day.push(t);
    else doneOn.set(t.date, [t]);
  }

  // Each day's split (FR-9.11), by label.
  const days = new Map<ISODate, SpentDay>();
  const byLabel = new Map<string, Minutes>();
  const unknown: Minutes = new Map();
  const last = earlier(period.to, today);
  for (let date = later(before?.from ?? period.from, since); date <= last; date = shiftDate(date, 1)) {
    const day = { date, elapsedMin: dayElapsedMin(date, today, nowMin), tasks: doneOn.get(date) ?? [] };
    days.set(date, day);
    const spent = timeSpent([day]);
    unknown.set(date, spent.unknownMin);
    for (const [labelId, min] of spent.labels) {
      let minutes = byLabel.get(labelId);
      if (!minutes) byLabel.set(labelId, (minutes = new Map()));
      minutes.set(date, min);
    }
  }

  const parts = periodParts(period);
  const perPart = (minutes: Minutes) =>
    parts.map((part) => [...minutes].reduce((sum, [date, min]) => (inRange(date, part) ? sum + min : sum), 0));

  const labels = [...byLabel]
    .map(([labelId, minutes]) => ({ labelId, ...figures(minutes), parts: perPart(minutes) }))
    .filter((l) => l.totalMin >= 1)
    .sort((a, b) => b.totalMin - a.totalMin);

  const columns = parts.map((part): MapColumn => {
    const inPart = [...days.values()].filter((d) => inRange(d.date, part));
    if (period.unit === 'year') return { ...part, ...averageDay(inPart, labels) };
    const day = inPart.at(0);
    const elapsedMin = day?.elapsedMin ?? 0;
    return { ...part, elapsedMin, blocks: (day?.tasks ?? []).map((t) => upTo(t, elapsedMin)).filter(hasLength) };
  });

  return { labels, unknown: figures(unknown), columns, focus: focusStats() };

  function focusStats(): FocusStats | null {
    // A label could have focus from before it was a system one (FR-2.6).
    const counted = sessions.filter((s) => !isSystemLabel(s.labelId));
    const focused = counted.filter((s) => inRange(s.date, period));
    const planned = tasks
      .filter((t) => isTracked(t) && inRange(t.date, period))
      .map((t) => upTo(t, dayElapsedMin(t.date, today, nowMin)))
      .filter(hasLength);
    if (focused.length === 0 && planned.length === 0) return null;

    const perDay: Minutes = new Map();
    for (const s of counted) perDay.set(s.date, (perDay.get(s.date) ?? 0) + s.focusSec / 60);
    return {
      ...figures(perDay),
      plannedMin: planned.reduce((sum, t) => sum + t.endMin - t.startMin, 0),
      labels: totalsByLabel(planned, focused),
      parts: perPart(perDay),
      hours: focusByHour(focused),
    };
  }
}

/** The part of a block that has happened. */
const upTo = ({ labelId, startMin, endMin }: TimeRange & { labelId: string }, elapsedMin: number) => ({
  labelId,
  startMin,
  endMin: Math.min(endMin, elapsedMin),
});
const hasLength = (r: TimeRange) => r.endMin > r.startMin;

/** The average of `days`: each label's share of them, stacked in the order of `labels`. */
function averageDay(days: SpentDay[], labels: readonly LabelFigures[]): Pick<MapColumn, 'elapsedMin' | 'blocks'> {
  const spent = timeSpent(days);
  if (spent.totalMin === 0) return { elapsedMin: 0, blocks: [] };
  let at = 0;
  const blocks = labels.flatMap(({ labelId }) => {
    const length = ((spent.labels.get(labelId) ?? 0) / spent.totalMin) * MINUTES_PER_DAY;
    return length === 0 ? [] : [{ labelId, startMin: at, endMin: (at += length) }];
  });
  return { elapsedMin: MINUTES_PER_DAY, blocks };
}
