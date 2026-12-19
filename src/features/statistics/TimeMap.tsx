import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { periodOf, type Period } from '../../domain/period';
import type { MapColumn } from '../../domain/periodStats';
import { formatDuration, formatHHmm, MINUTES_PER_DAY } from '../../domain/time';
import { OTHER_COLOR } from '../../domain/timeSpent';
import type { ISODate } from '../../domain/types';
import type { Labels } from '../../ui/common';
import { partName } from './format';
import { periodParams } from './usePeriod';

const HOURS = [0, 6, 12, 18, 24];
const percent = (min: number) => `${(min / MINUTES_PER_DAY) * 100}%`;

interface Props {
  period: Period;
  columns: MapColumn[];
  labels: Labels;
  today: ISODate;
}

/**
 * FR-9.8: a column for each day, midnight at the top, with what was done at its time of day in its
 * label's color. The rest of the time that has passed is plain: unknown. A year has a column for
 * each month instead, its average day. A column opens its day, or its month.
 */
export function TimeMap({ period, columns, labels, today }: Props) {
  const byYear = period.unit === 'year';
  return (
    <div className="plot time-map">
      <div className="plot-axis" aria-hidden>
        {HOURS.map((h) => (
          <span key={h} style={{ top: percent(h * 60) }}>
            {byYear ? `${h}h` : String(h).padStart(2, '0')}
          </span>
        ))}
      </div>
      <div className="plot-columns">
        {columns.map((c) => {
          const { name, tick } = partName(period.unit, c);
          const content = (
            <>
              <span className="map-day">
                <span className="map-elapsed" style={{ height: percent(c.elapsedMin) }} />
                {c.blocks.map((b) => {
                  const label = labels.byId.get(b.labelId);
                  const length = formatDuration(b.endMin - b.startMin);
                  return (
                    <span
                      key={`${b.labelId}:${b.startMin}`}
                      className="map-block"
                      title={`${label?.name ?? 'Unknown label'} ${byYear ? `${length} a day` : `${formatHHmm(b.startMin)}–${formatHHmm(b.endMin)}`}`}
                      style={
                        {
                          '--c': label?.color ?? OTHER_COLOR,
                          top: percent(b.startMin),
                          height: percent(b.endMin - b.startMin),
                        } as CSSProperties
                      }
                    />
                  );
                })}
              </span>
              <span className="plot-tick">{tick}</span>
            </>
          );
          const className = `plot-column${today >= c.from && today <= c.to ? ' current' : ''}`;
          if (c.elapsedMin === 0) {
            return (
              <span key={c.from} className={className} aria-hidden>
                {content}
              </span>
            );
          }
          const to = byYear
            ? { search: new URLSearchParams(periodParams(periodOf('month', c.from), today)).toString() }
            : `/today${c.from === today ? '' : `?date=${c.from}`}`;
          return (
            <Link key={c.from} className={className} to={to} aria-label={name}>
              {content}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
