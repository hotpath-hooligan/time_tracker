import type { CSSProperties } from 'react';
import { busiestHours } from '../../domain/focusHistory';
import { periodParts, type Period } from '../../domain/period';
import type { FocusStats } from '../../domain/periodStats';
import { formatDuration, formatHHmm } from '../../domain/time';
import { OTHER_COLOR } from '../../domain/timeSpent';
import type { ISODate } from '../../domain/types';
import type { Labels } from '../../ui/common';
import { Bars, type Bar } from './Bars';
import { partName } from './format';
import { Headline } from './Headline';

/** The bars of a period's parts, with the longest one named above them. */
export function PartBars({ period, parts, color, today }: { period: Period; parts: number[]; color: string; today: ISODate }) {
  const bars = periodParts(period).map(
    (part, i): Bar => ({
      key: part.from,
      ...partName(period.unit, part),
      minutes: parts[i],
      current: today >= part.from && today <= part.to,
    }),
  );
  const most = bars.reduce((best, b) => (b.minutes > best.minutes ? b : best));
  return (
    <Bars
      key={period.from + period.unit}
      bars={bars}
      color={color}
      summary={`Most ${period.unit === 'year' ? 'in' : 'on'} ${most.name}, ${formatDuration(most.minutes)}`}
    />
  );
}

interface Props {
  period: Period;
  focus: FocusStats;
  color: string;
  today: ISODate;
  /** Lists focus by label. Off on a label's own page. */
  labels?: Labels;
}

/** FR-9.9: focus against what was planned, over the period, by label, and by time of day. */
export function FocusSection({ period, focus, color, today, labels }: Props) {
  const busiest = busiestHours(focus.hours);
  return (
    <>
      <h2>Focus</h2>
      <div className="panel stats-panel">
        <Headline figures={focus} unit={period.unit} plannedMin={focus.plannedMin} />
        {focus.totalMin > 0 && <PartBars period={period} parts={focus.parts} color={color} today={today} />}
        {labels && <FocusByLabel focus={focus} labels={labels} />}
      </div>

      {busiest && (
        <>
          <h2>Time of day</h2>
          <div className="panel stats-panel">
            <Bars
              key={period.from + period.unit}
              color={color}
              summary={`Most ${formatHHmm(busiest.from * 60)}–${formatHHmm(busiest.to * 60)}`}
              bars={focus.hours.map((minutes, h) => ({
                key: h,
                name: `${formatHHmm(h * 60)}–${formatHHmm((h + 1) * 60)}`,
                tick: h % 6 === 0 ? String(h).padStart(2, '0') : '',
                minutes,
              }))}
            />
          </div>
        </>
      )}
    </>
  );
}

function FocusByLabel({ focus, labels }: { focus: FocusStats; labels: Labels }) {
  // Every bar is on one scale, so labels compare: focused over a track as long as what was planned.
  const scale = Math.max(1, ...focus.labels.map((t) => Math.max(t.focusMin, t.scheduledMin)));
  const width = (min: number) => `${(min / scale) * 100}%`;
  return (
    <ul className="focus-labels">
      {focus.labels.map((t) => {
        const label = labels.byId.get(t.labelId);
        return (
          <li key={t.labelId} style={{ '--c': label?.color ?? OTHER_COLOR } as CSSProperties}>
            <span>{label?.name ?? 'Unknown label'}</span>
            <span className="focus-of">
              <strong>{formatDuration(t.focusMin)}</strong> of {formatDuration(t.scheduledMin)}
            </span>
            <span className="bullet" aria-hidden>
              <span className="bullet-scheduled" style={{ width: width(t.scheduledMin) }} />
              <span className="bullet-focused" style={{ width: width(t.focusMin) }} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}
