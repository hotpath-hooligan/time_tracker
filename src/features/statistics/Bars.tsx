import { useState, type CSSProperties } from 'react';
import { formatDuration } from '../../domain/time';

export interface Bar {
  key: string | number;
  /** In full, for the line above the bars: "Tue 8 Dec". */
  name: string;
  /** Under the bar. Empty for none. */
  tick: string;
  minutes: number;
  current?: boolean;
}

interface Props {
  bars: Bar[];
  color: string;
  /** The line above the bars until one is pointed at or tapped. */
  summary: string;
}

/** Minutes between the axis's marks: the first that needs no more than 4 of them. */
const STEPS = [5, 15, 30, 60, 120, 180, 240, 360, 600, 1200, 1800, 3000, 6000, 12_000];

/** FR-9.9: minutes as bars. Pointing at one, or tapping it, shows its name and time above. */
export function Bars({ bars, color, summary }: Props) {
  const [picked, setPicked] = useState<Bar['key'] | null>(null);
  const bar = bars.find((b) => b.key === picked);

  const max = Math.max(1, ...bars.map((b) => b.minutes));
  const step = STEPS.find((s) => max / s <= 4) ?? max;
  const top = Math.ceil(max / step) * step;
  const marks = Array.from({ length: top / step + 1 }, (_, i) => i * step);

  return (
    <div className="bars" style={{ '--c': color } as CSSProperties}>
      <p className="bars-readout" aria-hidden>
        {bar ? (
          <>
            {bar.name} <strong>{formatDuration(bar.minutes)}</strong>
          </>
        ) : (
          summary
        )}
      </p>
      <div className="plot">
        <div className="plot-axis" aria-hidden>
          {marks.map((min) => (
            <span key={min} style={{ top: `${100 - (min / top) * 100}%` }}>
              {min === 0 ? '0' : min < 60 ? `${min}m` : `${min / 60}h`}
            </span>
          ))}
        </div>
        {/* A tap ends with the pointer leaving, so only a mouse moving off lets go of the bar. */}
        <ul className="plot-columns" onPointerLeave={(e) => e.pointerType === 'mouse' && setPicked(null)}>
          {bars.map((b) => (
            <li
              key={b.key}
              className={`plot-column${b.current ? ' current' : ''}${b.key === picked ? ' picked' : ''}`}
              onPointerEnter={() => setPicked(b.key)}
            >
              <span className="sr-only">
                {b.name} {formatDuration(b.minutes)}
              </span>
              <span className="bar-slot" aria-hidden>
                {b.minutes > 0 && <span className="bar" style={{ height: `${(b.minutes / top) * 100}%` }} />}
              </span>
              <span className="plot-tick" aria-hidden>
                {b.tick}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
