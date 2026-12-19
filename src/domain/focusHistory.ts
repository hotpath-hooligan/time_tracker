import { addDays, parseISO } from 'date-fns';
import { toISODate } from './time';
import type { FocusSession, ISODate } from './types';

export const shiftDate = (date: ISODate, days: number): ISODate => toISODate(addDays(parseISO(date), days));

/**
 * FR-9.9: focus minutes in each hour of the day, 0 to 23. A session's focus is spread evenly from
 * its start to its end. Time added by hand has no time of day, so it's left out.
 */
export function focusByHour(sessions: readonly Pick<FocusSession, 'startedAt' | 'endedAt' | 'focusSec' | 'manual'>[]): number[] {
  const hours = Array<number>(24).fill(0);
  for (const s of sessions) {
    if (s.manual || s.endedAt <= s.startedAt) continue;
    const perMs = s.focusSec / 60 / (s.endedAt - s.startedAt);
    for (let at = s.startedAt; at < s.endedAt; ) {
      const d = new Date(at);
      const hour = d.getHours();
      const next = Math.min(d.setMinutes(60, 0, 0), s.endedAt);
      hours[hour] += (next - at) * perMs;
      at = next;
    }
  }
  return hours;
}

/** The busiest stretch of up to 3 hours, as hours of the day: { from: 9, to: 12 }. null with no focus. */
export function busiestHours(byHour: readonly number[]): { from: number; to: number } | null {
  const sum = (from: number) => byHour[from] + byHour[from + 1] + byHour[from + 2];
  let from = 0;
  for (let h = 1; h + 3 <= byHour.length; h++) if (sum(h) > sum(from)) from = h;
  if (sum(from) === 0) return null;
  let to = from + 3;
  while (byHour[from] === 0) from++;
  while (byHour[to - 1] === 0) to--;
  return { from, to };
}
