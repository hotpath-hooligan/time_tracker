import { format, parseISO } from 'date-fns';
import type { DateRange, PeriodUnit } from '../../domain/period';
import { formatDuration } from '../../domain/time';

/** How a chart names one of a period's parts: in full, and under its column, where a month labels one day in seven. */
export function partName(unit: PeriodUnit, { from }: DateRange): { name: string; tick: string } {
  const d = parseISO(from);
  if (unit === 'year') return { name: format(d, 'MMMM'), tick: format(d, 'MMMMM') };
  const name = format(d, 'EEE d MMM');
  return { name, tick: unit === 'week' ? format(d, 'EEE') : d.getDate() % 7 === 1 ? format(d, 'd') : '' };
}

/** "+20m", "−1h 5m", or "0m" for less than a minute either way. */
export function formatChange(min: number): string {
  const rounded = Math.round(min);
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${formatDuration(Math.abs(rounded))}`;
}
