import { isValid, parseISO } from 'date-fns';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PERIOD_UNITS, periodOf, shiftPeriod, type Period, type PeriodUnit } from '../../domain/period';
import type { ISODate } from '../../domain/types';

export interface PeriodChoice {
  period: Period;
  setUnit: (unit: PeriodUnit) => void;
  /** Goes to the period before (-1) or after (1). */
  move: (by: -1 | 1) => void;
  /** The choice as "?by=month&date=2026-11-01", to keep it on the way to a label's page and back. */
  search: string;
}

/** FR-9.2: the week, month or year shown, kept in the address: the current week unless it says otherwise. */
export function usePeriod(today: ISODate): PeriodChoice {
  const [params, setParams] = useSearchParams();
  const unit = PERIOD_UNITS.find((u) => u === params.get('by')) ?? 'week';
  const asked = params.get('date');
  const date = asked && asked < today && isValid(parseISO(asked)) ? asked : today;
  const period = useMemo(() => periodOf(unit, date), [unit, date]);

  const show = (next: Period) => setParams(periodParams(next, today), { replace: true });
  const query = new URLSearchParams(periodParams(period, today)).toString();
  return {
    period,
    setUnit: (next) => show(periodOf(next, date)),
    move: (by) => show(shiftPeriod(period, by)),
    search: query && `?${query}`,
  };
}

/** The current week is the default, so it needs no parameters. */
export function periodParams({ unit, from, to }: Period, today: ISODate): Record<string, string> {
  return { ...(unit !== 'week' && { by: unit }), ...(to < today && { date: from }) };
}
