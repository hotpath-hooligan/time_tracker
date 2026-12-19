// FR-9.2: the week, month or year Statistics shows, and its parts. Weeks start on Monday.
import {
  addMonths,
  addWeeks,
  addYears,
  eachDayOfInterval,
  eachMonthOfInterval,
  endOfMonth,
  endOfWeek,
  endOfYear,
  format,
  parseISO,
  startOfMonth,
  startOfWeek,
  startOfYear,
} from 'date-fns';
import { toISODate } from './time';
import type { ISODate } from './types';

export const PERIOD_UNITS = ['week', 'month', 'year'] as const;
export type PeriodUnit = (typeof PERIOD_UNITS)[number];

/** Dates from `from` to `to`, inclusive. */
export interface DateRange {
  from: ISODate;
  to: ISODate;
}

export interface Period extends DateRange {
  unit: PeriodUnit;
}

const MONDAY = { weekStartsOn: 1 } as const;
const BOUNDS = {
  week: [(d: Date) => startOfWeek(d, MONDAY), (d: Date) => endOfWeek(d, MONDAY), addWeeks],
  month: [startOfMonth, endOfMonth, addMonths],
  year: [startOfYear, endOfYear, addYears],
} as const;

/** The week, month or year `date` is in. */
export function periodOf(unit: PeriodUnit, date: ISODate): Period {
  const [start, end] = BOUNDS[unit];
  const d = parseISO(date);
  return { unit, from: toISODate(start(d)), to: toISODate(end(d)) };
}

/** The period `by` after this one, or before it when negative. */
export function shiftPeriod({ unit, from }: Period, by: number): Period {
  return periodOf(unit, toISODate(BOUNDS[unit][2](parseISO(from), by)));
}

/** "This week", "Last week", "1–7 Dec", "December" or "2026", with the year when it isn't this one. */
export function periodName(period: Period, today: ISODate): string {
  const from = parseISO(period.from);
  const to = parseISO(period.to);
  if (period.unit === 'year') return format(from, 'yyyy');
  const year = period.to.slice(0, 4) === today.slice(0, 4) ? '' : ` ${format(to, 'yyyy')}`;
  if (period.unit === 'month') return format(from, 'MMMM') + year;
  const current = periodOf('week', today);
  if (period.from === current.from) return 'This week';
  if (period.from === shiftPeriod(current, -1).from) return 'Last week';
  const sameMonth = from.getMonth() === to.getMonth();
  return `${format(from, sameMonth ? 'd' : 'd MMM')}${sameMonth ? '–' : ' – '}${format(to, 'd MMM')}${year}`;
}

/** What a chart of the period has a column for: each day, or each month of a year. */
export function periodParts(period: Period): DateRange[] {
  const interval = { start: parseISO(period.from), end: parseISO(period.to) };
  if (period.unit === 'year') {
    return eachMonthOfInterval(interval).map((d) => ({ from: toISODate(d), to: toISODate(endOfMonth(d)) }));
  }
  return eachDayOfInterval(interval).map((d) => ({ from: toISODate(d), to: toISODate(d) }));
}
