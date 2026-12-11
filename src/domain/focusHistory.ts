import { addDays, parseISO, startOfWeek } from 'date-fns';
import { toISODate } from './time';
import type { FocusSession, ISODate } from './types';

// FR-9.8 to FR-9.10: focus time per day, and the today / week / average figures built from it.
// Weeks start on Monday.

type Session = Pick<FocusSession, 'date' | 'focusSec'>;

export interface DayFocus {
  date: ISODate;
  focusMin: number;
}

export const shiftDate = (date: ISODate, days: number): ISODate => toISODate(addDays(parseISO(date), days));

const weekStart = (date: ISODate): ISODate => toISODate(startOfWeek(parseISO(date), { weekStartsOn: 1 }));

/** Focus minutes for each day from `from` to `to`, inclusive. Days with no focus are 0. */
export function dailyFocus(sessions: readonly Session[], from: ISODate, to: ISODate): DayFocus[] {
  const byDate = new Map<ISODate, number>();
  for (const s of sessions) byDate.set(s.date, (byDate.get(s.date) ?? 0) + s.focusSec / 60);
  const days: DayFocus[] = [];
  for (let d = from; d <= to; d = shiftDate(d, 1)) days.push({ date: d, focusMin: byDate.get(d) ?? 0 });
  return days;
}

/**
 * The average of each day and the `window - 1` days before it. The first `window - 1` days have
 * no full window and get null, so fetch that many extra days before the range you show.
 */
export function trailingAverage(days: readonly DayFocus[], window = 7): (number | null)[] {
  let sum = 0;
  return days.map((d, i) => {
    sum += d.focusMin;
    if (i >= window) sum -= days[i - window].focusMin;
    return i >= window - 1 ? sum / window : null;
  });
}

export interface FocusSummary {
  todayMin: number;
  yesterdayMin: number;
  /** Monday to today. */
  thisWeekMin: number;
  /** The whole of last week, Monday to Sunday. */
  lastWeekMin: number;
  /** Average a day over the 7 days before today, so it doesn't drop each morning. */
  average7Min: number;
}

/** The first date `focusSummary` needs sessions from. */
export function summaryStart(today: ISODate): ISODate {
  const lastWeek = shiftDate(weekStart(today), -7);
  const week = shiftDate(today, -7);
  return lastWeek < week ? lastWeek : week;
}

/** Pass sessions from `summaryStart(today)` to today. */
export function focusSummary(sessions: readonly Session[], today: ISODate): FocusSummary {
  const thisMonday = weekStart(today);
  const lastMonday = shiftDate(thisMonday, -7);
  const yesterday = shiftDate(today, -1);
  const weekAgo = shiftDate(today, -7);

  const sum = (from: ISODate, to: ISODate) =>
    sessions.reduce((total, s) => (s.date >= from && s.date <= to ? total + s.focusSec / 60 : total), 0);

  return {
    todayMin: sum(today, today),
    yesterdayMin: sum(yesterday, yesterday),
    thisWeekMin: sum(thisMonday, today),
    lastWeekMin: sum(lastMonday, shiftDate(thisMonday, -1)),
    average7Min: sum(weekAgo, yesterday) / 7,
  };
}
