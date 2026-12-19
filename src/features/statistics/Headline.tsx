import type { PeriodUnit } from '../../domain/period';
import type { Figures } from '../../domain/periodStats';
import { formatDuration } from '../../domain/time';
import { formatChange } from './format';

/** The total in large type, then the average a day and how it changed. */
export function Headline({ figures, unit, plannedMin }: { figures: Figures; unit: PeriodUnit; plannedMin?: number }) {
  const { totalMin, averageMin, changeMin } = figures;
  return (
    <div className="headline">
      <p>
        <strong>{formatDuration(totalMin)}</strong>
        {plannedMin !== undefined && plannedMin > 0 && ` of ${formatDuration(plannedMin)} planned`}
      </p>
      {averageMin !== null && (
        <p className="muted">
          {formatDuration(averageMin)} a day
          {changeMin !== null && ` · ${formatChange(changeMin)} vs the ${unit} before`}
        </p>
      )}
    </div>
  );
}
