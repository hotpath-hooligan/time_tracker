import { PERIOD_UNITS, periodName } from '../../domain/period';
import type { ISODate } from '../../domain/types';
import { ChevronLeftIcon, ChevronRightIcon } from '../../ui/icons';
import type { PeriodChoice } from './usePeriod';

const UNIT_NAMES = { week: 'Week', month: 'Month', year: 'Year' } as const;

interface Props {
  choice: PeriodChoice;
  today: ISODate;
  /** The first day with anything on it: there's nothing to go back to before it. */
  since?: ISODate;
  /** The period's name is the screen's title, or a heading on a screen with a title of its own. */
  heading: 'h1' | 'h2';
}

/** FR-9.2: picks the week, month or year everything on the screen is for. */
export function PeriodBar({ choice: { period, setUnit, move }, today, since, heading: Heading }: Props) {
  return (
    <div className="period-bar">
      <header className="screen-header">
        <Heading aria-live="polite">{periodName(period, today)}</Heading>
        <div className="header-actions">
          <button
            className="icon-button ghost"
            onClick={() => move(-1)}
            disabled={since === undefined || period.from <= since}
            aria-label={`Previous ${period.unit}`}
            title={`Previous ${period.unit}`}
          >
            <ChevronLeftIcon />
          </button>
          <button
            className="icon-button ghost"
            onClick={() => move(1)}
            disabled={period.to >= today}
            aria-label={`Next ${period.unit}`}
            title={`Next ${period.unit}`}
          >
            <ChevronRightIcon />
          </button>
        </div>
      </header>
      <div className="segmented" role="group" aria-label="Period">
        {PERIOD_UNITS.map((unit) => (
          <button key={unit} type="button" aria-pressed={unit === period.unit} onClick={() => setUnit(unit)}>
            {UNIT_NAMES[unit]}
          </button>
        ))}
      </div>
    </div>
  );
}
