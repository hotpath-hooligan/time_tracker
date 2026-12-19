import { useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import type { Figures, PeriodStats } from '../../domain/periodStats';
import { formatDuration } from '../../domain/time';
import { OTHER_COLOR } from '../../domain/timeSpent';
import type { Labels } from '../../ui/common';
import { formatChange } from './format';
import { labelPath } from './paths';

/** Labels listed before Show all. */
const SHORT_LIST = 8;

/** Minutes say little next to hundreds of hours, and leave no room for the label on a narrow phone. */
const formatTotal = (min: number) => (min >= 6000 ? `${Math.round(min / 60)}h` : formatDuration(min));

/** FR-9.8: every label's time, a day and against the period before. Also the key to the map's colors. */
export function TimeTable({ stats, labels, search }: { stats: PeriodStats; labels: Labels; search: string }) {
  const [all, setAll] = useState(false);
  const rows = all ? stats.labels : stats.labels.slice(0, SHORT_LIST);
  // Nothing to say on a period's first day, or in the first period there is.
  const averages = stats.unknown.averageMin !== null;
  const changes = stats.unknown.changeMin !== null;

  const cells = ({ totalMin, averageMin, changeMin }: Figures) => (
    <>
      <td>{formatTotal(totalMin)}</td>
      {averages && <td>{formatDuration(averageMin ?? 0)}</td>}
      {changes && <td>{formatChange(changeMin ?? 0)}</td>}
    </>
  );

  return (
    <>
      <table className="totals">
        <thead>
          <tr>
            <th>Label</th>
            <th>Total</th>
            {averages && <th>A day</th>}
            {changes && <th>Change</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const label = labels.byId.get(r.labelId);
            return (
              <tr key={r.labelId}>
                <td>
                  <Link to={labelPath(r.labelId) + search}>
                    <span className="spent-swatch" style={{ '--c': label?.color ?? OTHER_COLOR } as CSSProperties} />
                    <span className="spent-name">{label?.name ?? 'Unknown label'}</span>
                  </Link>
                </td>
                {cells(r)}
              </tr>
            );
          })}
          {stats.unknown.totalMin >= 1 && (
            <tr className="unknown">
              <td>
                <span className="totals-name">
                  <span className="spent-swatch" />
                  <span className="spent-name">Unknown</span>
                </span>
              </td>
              {cells(stats.unknown)}
            </tr>
          )}
        </tbody>
      </table>
      {rows.length < stats.labels.length && (
        <button type="button" className="ghost show-all" onClick={() => setAll(true)}>
          Show all
        </button>
      )}
    </>
  );
}
