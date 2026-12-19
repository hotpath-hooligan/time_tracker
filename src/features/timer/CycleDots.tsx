import { sessionsDone } from '../../domain/timer';
import type { ActiveTimer } from '../../domain/types';

/** FR-5.14: a dot for each focus session up to the long break, filled in as they're done. */
export function CycleDots({ timer, perCycle }: { timer: ActiveTimer; perCycle: number }) {
  const done = sessionsDone(timer, perCycle);
  const focusing = timer.phase === 'focus';
  const name = focusing ? `Session ${done + 1} of ${perCycle}` : `${done} of ${perCycle} sessions done`;
  return (
    <span className="cycle" role="img" aria-label={name}>
      {Array.from({ length: perCycle }, (_, i) => (
        <span key={i} className={i < done ? (i === done - 1 ? 'done last' : 'done') : focusing && i === done ? 'now' : undefined} />
      ))}
    </span>
  );
}
